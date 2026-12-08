#!/bin/bash
# One screenshot round in a Claude Code cloud session: build the base, shoot,
# build the branch, shoot, compare. Never sent upstream.
#
#   bash smoke-round.sh <branch> [options] <route ...>
#
#   <branch>         a ref, for example origin/fix/foo or fix/foo
#   --base <ref>     compare with this instead of where the branch left
#                    upstream/main (git merge-base). The merge base shows only the
#                    branch's own change, also when it is behind main.
#   --lang <codes>   one or more languages, comma-separated (default en). Each
#                    language is a pair of sets; the user is set back to en after.
#   --name <name>    prefix for the sets (default: the branch name, shortened)
#
# Routes may use the variables from `eval "$(bash smoke-cloud.sh ids)"`, quoted
# so the shell expands them first. Themes, targets and scale come from the usual
# SMOKE_* variables (SMOKE_THEMES=light is the default here).
#
# Needs smoke-cloud.sh and smoke-shots.js in the same folder as this script,
# Playwright (preinstalled in a cloud session) and a stack seeded once with
# `smoke-cloud.sh upstream/main --seed`. Run it from the clone (for git); the
# sets land in ./smoke under the folder of smoke-shots.js.
#
# Prints the summary of each language: lines with ENDRET, then the console.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
BRANCH=${1:?usage: smoke-round.sh <branch> [--base <ref>] [--lang en,nb] [--name x] <route ...>}
shift
BASE= LANGS=en NAME=
while [ $# -gt 0 ]; do
  case "$1" in
    --base) BASE=$2; shift 2 ;;
    --lang) LANGS=$2; shift 2 ;;
    --name) NAME=$2; shift 2 ;;
    *) break ;;
  esac
done
[ $# -gt 0 ] || { echo "Give at least one route"; exit 1; }
export SMOKE_THEMES=${SMOKE_THEMES:-light}

git fetch -q upstream main 2>/dev/null || true
git fetch -q origin "${BRANCH#origin/}" 2>/dev/null || true
REF=$BRANCH
git rev-parse -q --verify "$REF^{commit}" >/dev/null || REF="origin/$BRANCH"
[ -n "$BASE" ] || BASE=$(git merge-base upstream/main "$REF")
NAME=${NAME:-$(basename "${BRANCH#origin/}")}
echo "Branch $REF ($(git rev-parse --short "$REF")), base $(git rev-parse --short "$BASE"), $(git rev-list --count "$REF..upstream/main") commits behind main"

shoot_all() { # <before|after> <route ...>
  local SET=$1; shift
  for L in ${LANGS//,/ }; do
    bash "$HERE/smoke-cloud.sh" lang "$L" >/dev/null
    (cd "$HERE" && rm -rf "smoke/$NAME-$L-$SET" && timeout 600 node smoke-shots.js shoot "$NAME-$L-$SET" "$@" | grep -E "feil|rror" || true)
  done
}

bash "$HERE/smoke-cloud.sh" "$BASE" | tail -1
shoot_all before "$@"
bash "$HERE/smoke-cloud.sh" "$REF" | tail -1
shoot_all after "$@"
bash "$HERE/smoke-cloud.sh" lang en >/dev/null

cd "$HERE"
for L in ${LANGS//,/ }; do
  node smoke-shots.js compare "$NAME-$L-before" "$NAME-$L-after" >/dev/null
  rm -rf "smoke/diff-$NAME-$L" && mv smoke/diff "smoke/diff-$NAME-$L"
  echo "## $L: $HERE/smoke/diff-$NAME-$L"
  F="smoke/diff-$NAME-$L/summary.txt"
  grep 'ENDRET\|finnes bare' "$F" || echo "(ingen endringer)"
  # Console: only real errors (no headers, no clean files, no known noise).
  ERR=$(sed -n '/^--- /,$p' "$F" | grep -v '^--- \|^(ingen feil)$\|kjent støy\|^$' || true)
  if [ -n "$ERR" ]; then echo "Konsollen:"; echo "$ERR"; else echo "Konsollen: ingen feil utenom kjent støy"; fi
done
