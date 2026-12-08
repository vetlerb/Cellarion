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

# Helpers that only read or change the running database (no build):
#   bash smoke-cloud.sh ids         print ids for routes as shell variables:
#                                   eval "$(bash smoke-cloud.sh ids)"
#   bash smoke-cloud.sh lang <code> set the demo user's language (en, nb, sv,
#                                   de, fr); it applies at the next login, so the
#                                   next smoke-shots run is in that language
# The daemon stops by itself in a cloud session after a while (about a quarter
# of an hour). Every command starts it again when it is down; the containers
# come back with it (restart policy) and the database is in its volume.
ensure_docker() {
  if ! docker info >/dev/null 2>&1; then
    setsid nohup dockerd > "${TMPDIR:-/tmp}/dockerd.log" 2>&1 < /dev/null &
    for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 1; done
    docker info >/dev/null 2>&1 || { echo "dockerd did not start, see ${TMPDIR:-/tmp}/dockerd.log"; exit 1; }
  fi
}
wait_mongo() {
  for _ in $(seq 1 60); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' cellarion-mongo 2>/dev/null)" = healthy ] && return; sleep 2
  done
  echo "cellarion-mongo is not running: build once with smoke-cloud.sh <ref> --seed"; exit 1
}

case "${1:-}" in
  ids)
    ensure_docker; wait_mongo
    docker exec cellarion-mongo mongosh winecellar --quiet --eval '
      const u = db.users.findOne({ email: "user@cellarion.app" });
      const c = db.cellars.findOne({ user: u._id, name: "Demo Cellar" });
      const c2 = db.cellars.findOne({ user: u._id, name: "Second Cellar" });
      const b = db.bottles.findOne({ user: u._id, cellar: c._id, status: "active" });
      const gone = db.bottles.findOne({ user: u._id, cellar: c._id, status: { $ne: "active" } });
      const cur = db.winedefinitions.findOne({ "aiProfile.source": "curator" });
      const curB = cur && db.bottles.findOne({ user: u._id, wineDefinition: cur._id, status: "active" });
      const d = db.discussions.findOne({}, { sort: { createdAt: -1 } });
      const l = db.winelists.findOne({ cellar: c._id });
      const out = {
        USER: u._id, CELLAR: c._id, CELLAR2: c2 && c2._id, BOTTLE: b && b._id,
        GONE: gone && gone._id, CUR_WINE: cur && cur._id, CUR_SLUG: cur && cur.slug,
        CUR_BOTTLE: curB && curB._id, CUR_VINTAGE: curB && curB.vintage,
        DISC: d && (d.slug || d._id), LIST: l && l._id,
      };
      for (const [k, v] of Object.entries(out)) if (v) print(`${k}=${v}`);'
    echo "# /cellars/\$CELLAR/bottles/\$GONE is a drunk bottle; /cellars/\$CELLAR/vintages/\$CUR_WINE/\$CUR_VINTAGE has a curator profile" >&2
    exit 0 ;;
  lang)
    L=${2:?usage: smoke-cloud.sh lang <code>}
    ensure_docker; wait_mongo
    docker exec cellarion-mongo mongosh winecellar --quiet --eval \
      "db.users.updateOne({email:'user@cellarion.app'},{\$set:{'preferences.language':'$L'}}).matchedCount" >/dev/null
    echo "Demo user language: $L"
    exit 0 ;;
esac

REF=${1:?usage: smoke-cloud.sh <ref> [--seed] | ids | lang <code>}
SEED=${2:-}
REPO=$(git rev-parse --show-toplevel)
WT=${SMOKE_WORKTREE:-$HOME/smoke-build}
CA=/root/.ccr/ca-bundle.crt
LOG=${TMPDIR:-/tmp}/smoke-cloud-build.log

ensure_docker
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
