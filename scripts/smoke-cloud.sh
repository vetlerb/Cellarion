#!/bin/bash
# Smoke test in a Claude Code cloud session (not needed in a codespace).
# Builds the app from a git ref in Docker, the same way as `docker compose up --build`,
# but works around what differs in the cloud container. Never sent upstream.
#
#   bash smoke-cloud.sh <ref>          build and start <ref> (for example upstream/main)
#   bash smoke-cloud.sh <ref> --seed   the same, then demo data, smoke data, higher
#                                      rate limits and accepted privacy policy (once
#                                      per database; the data stays in the volume)
#
# Then, from the folder smoke-shots.js lies in:
#   SMOKE_THEMES=light node smoke-shots.js shoot before <routes>   (main)
#   bash smoke-cloud.sh origin/<branch>
#   SMOKE_THEMES=light node smoke-shots.js shoot after <routes>
#   node smoke-shots.js compare before after
#
# What it works around:
# - The Docker daemon is not running in a new session. It is started detached
#   (setsid), so it is not stopped when the shell that started it ends.
# - npm inside the builds does not trust the session proxy's certificate. The CA
#   is copied into a throwaway worktree and added to both Dockerfiles there. The
#   change is never committed, and it is the same for main and the branch, so it
#   does not show up in the comparison.
# - A fresh database shows the privacy policy dialog over every page. --seed marks
#   the current version as accepted for every user.
# rembg (background removal) and Umami are not started.
set -euo pipefail

REF=${1:?usage: smoke-cloud.sh <ref> [--seed]}
SEED=${2:-}
REPO=$(git rev-parse --show-toplevel)
WT=${SMOKE_WORKTREE:-$HOME/smoke-build}
CA=/root/.ccr/ca-bundle.crt
LOG=${TMPDIR:-/tmp}/smoke-cloud-build.log

if ! docker info >/dev/null 2>&1; then
  setsid nohup dockerd > "${TMPDIR:-/tmp}/dockerd.log" 2>&1 < /dev/null &
  for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 1; done
  docker info >/dev/null 2>&1 || { echo "dockerd did not start, see ${TMPDIR:-/tmp}/dockerd.log"; exit 1; }
fi
docker network inspect web >/dev/null 2>&1 || docker network create web >/dev/null

git -C "$REPO" fetch -q origin 2>/dev/null || true
git -C "$REPO" fetch -q upstream main 2>/dev/null || true
if [ -d "$WT" ]; then
  git -C "$WT" checkout -q -- backend/Dockerfile frontend/Dockerfile
  git -C "$WT" checkout -q --detach "$REF"
else
  git -C "$REPO" worktree add -q --detach "$WT" "$REF"
fi
cd "$WT"
[ -f .env ] || printf 'JWT_SECRET=%s\nMEILI_MASTER_KEY=%s\n' "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env

if [ -f "$CA" ]; then
  for d in backend frontend; do
    cp "$CA" "$d/ccr-ca.crt"
    awk '{print} /^FROM node/{print "COPY ccr-ca.crt /tmp/ccr-ca.crt"; print "ENV NODE_EXTRA_CA_CERTS=/tmp/ccr-ca.crt npm_config_cafile=/tmp/ccr-ca.crt"}' \
      "$d/Dockerfile" > "$d/Dockerfile.tmp" && mv "$d/Dockerfile.tmp" "$d/Dockerfile"
  done
fi

echo "Building $(git log -1 --format='%h %s')"
if ! docker compose -p cellarion up -d --build mongo meilisearch backend frontend > "$LOG" 2>&1; then
  grep -nE "npm error|ERROR|failed to solve" "$LOG" | head -5
  echo "Build failed, see $LOG"; exit 1
fi
for _ in $(seq 1 60); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' cellarion-backend 2>/dev/null)" = healthy ] && break; sleep 2
done

if [ "$SEED" = "--seed" ]; then
  docker exec cellarion-backend node src/seed-demo.js | tail -1
  git -C "$REPO" show origin/test/smoke-data:backend/src/seed-smoketest.js > "${TMPDIR:-/tmp}/seed-smoketest.js"
  docker cp "${TMPDIR:-/tmp}/seed-smoketest.js" cellarion-backend:/app/src/seed-smoketest.js
  docker exec cellarion-backend node src/seed-smoketest.js | tail -1
  VERSION=$(sed -n "s/.*CURRENT_PRIVACY_POLICY_VERSION = '\([^']*\)'.*/\1/p" backend/src/config/legal.js)
  docker exec cellarion-mongo mongosh winecellar --quiet --eval "
    db.siteconfigs.updateOne({key:'rateLimits'},{\$set:{'value.api.max':5000,'value.write.max':1000,'value.auth.max':100,updatedAt:new Date()}},{upsert:true});
    db.users.updateMany({},{\$set:{'gdprConsent.privacyPolicy':{accepted:true,acceptedAt:new Date(),version:'$VERSION'},'gdprConsent.dataProcessing':{accepted:true,acceptedAt:new Date()}}});"
  docker compose -p cellarion restart backend >/dev/null 2>&1
  for _ in $(seq 1 60); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' cellarion-backend 2>/dev/null)" = healthy ] && break; sleep 2
  done
fi
echo "Running at http://localhost"
