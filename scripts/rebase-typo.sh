#!/usr/bin/env bash
# Rebase one branch on upstream main. The text-role PRs all edit
# frontend/src/styles/typography.pending.json, so each merge leaves the others
# with a conflict there. This resolves it the same way every time: take main's
# list and apply only this branch's own changes to it (entries removed, counts
# lowered). Any other conflict stops the script with the rebase aborted.
#
# Usage: scripts/rebase-typo.sh <branch> [<branch> ...]
# Then push each branch it names with: git push --force-with-lease origin <branch>
set -euo pipefail

# Run from a copy: checking out another branch removes this file.
if [ -z "${REBASE_TYPO_COPY:-}" ]; then
  tmp=$(mktemp)
  cp "$0" "$tmp"
  REBASE_TYPO_COPY=1 exec bash "$tmp" "$@"
fi

UPSTREAM=${UPSTREAM:-upstream}
F=frontend/src/styles/typography.pending.json
ROOT=$(git rev-parse --show-toplevel)
cd "$ROOT"

if [ ! -x frontend/node_modules/.bin/vitest ]; then
  echo "frontend/node_modules is missing. Run: (cd frontend && npm ci --legacy-peer-deps)" >&2
  exit 1
fi

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "The working tree has changes. Commit or stash them first." >&2
  exit 1
fi

# Writes main's list with the commit's own changes applied.
merge_pending() {
  node - "$F" <<'JS'
const fs = require('fs');
const { execSync } = require('child_process');
const file = process.argv[2];
const show = (rev) => {
  try { return JSON.parse(execSync(`git show ${rev}:${file}`, { encoding: 'utf8' })); }
  catch { return {}; }
};
const ours = show('HEAD');
const before = show('REBASE_HEAD^');
const after = show('REBASE_HEAD');
for (const k of Object.keys(before)) {
  if (!(k in after)) delete ours[k];
  else if (after[k] !== before[k]) ours[k] = after[k];
}
for (const k of Object.keys(after)) if (!(k in before)) ours[k] = after[k];
const sorted = Object.fromEntries(Object.keys(ours).sort().map((k) => [k, ours[k]]));
fs.writeFileSync(file, JSON.stringify(sorted, null, 2) + '\n');
JS
}

rebase_one() {
  local b=$1
  echo "$b: rebasing ..."
  git fetch -q origin "$b"
  if git show-ref -q --verify "refs/heads/$b"; then
    if [ "$(git rev-parse "$b")" != "$(git rev-parse "origin/$b")" ]; then
      echo "$b: the local branch differs from origin/$b. Left as it is." >&2
      return 1
    fi
    git checkout -q "$b"
  else
    git checkout -q -b "$b" "origin/$b"
  fi

  if git rebase -q "$UPSTREAM/main" >/dev/null 2>&1; then :; else
    while [ -d "$(git rev-parse --git-path rebase-merge)" ] || [ -d "$(git rev-parse --git-path rebase-apply)" ]; do
      conflicts=$(git diff --name-only --diff-filter=U)
      if [ "$conflicts" != "$F" ]; then
        echo "$b: conflict outside the pending list:" >&2
        echo "$conflicts" >&2
        git rebase --abort
        return 1
      fi
      merge_pending
      git add "$F"
      if GIT_EDITOR=true git rebase --continue >/dev/null 2>&1; then break; fi
    done
  fi

  echo "$b: running the typography guard test ..."
  (cd frontend && npx --no-install vitest run src/styles/typography.guard.test.js >/dev/null 2>&1) || {
    echo "$b: rebased, but the typography guard test fails. Run it in frontend/ to see why." >&2
    return 1
  }
  echo "$b: rebased on $UPSTREAM/main ($(git rev-list --count "$UPSTREAM/main"..HEAD) commits), guard test passes."
  echo "  git push --force-with-lease origin $b"
}

[ $# -ge 1 ] || { echo "Usage: scripts/rebase-typo.sh <branch> [<branch> ...]" >&2; exit 1; }
git fetch -q "$UPSTREAM" main
start=$(git symbolic-ref -q --short HEAD || git rev-parse HEAD)
status=0
for b in "$@"; do rebase_one "$b" || status=1; done
git checkout -q "$start"
exit $status
