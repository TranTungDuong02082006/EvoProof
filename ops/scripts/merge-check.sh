#!/usr/bin/env bash
# Report merge conflicts between the role branches and main without touching the
# working tree (uses `git merge-tree --write-tree`, git >= 2.38). bash 3.2 compatible.
#
#   ops/scripts/merge-check.sh             # report every pair, always exit 0
#   ops/scripts/merge-check.sh --strict    # exit 1 if the CURRENT branch conflicts with any role branch or main
#
# Role branches come from mvp-task-contracts.md §1.
set -uo pipefail

STRICT=0; [ "${1:-}" = "--strict" ] && STRICT=1
ROLES="frontend database deploy-server ai-backend"
REMOTE="${REMOTE:-origin}"

git fetch -q "$REMOTE" 2>/dev/null || echo "warn: fetch from $REMOTE failed; using local refs"

current="$(git rev-parse --abbrev-ref HEAD)"
refs="$REMOTE/main"
for r in $ROLES; do
  if git rev-parse -q --verify "$REMOTE/$r" >/dev/null; then refs="$refs $REMOTE/$r"
  else echo "skip: $REMOTE/$r does not exist yet"; fi
done
# Include local, unpushed work on the current branch.
refs="$refs HEAD"

conflicts_between() { # prints conflicted paths, one per line
  out="$(git merge-tree --write-tree --name-only --no-messages "$1" "$2" 2>/dev/null)"
  status=$?
  [ $status -eq 0 ] && return 0
  [ $status -ne 1 ] && { echo "<merge-tree error>"; return 0; }
  echo "$out" | sed -n '2,$p' | sed '/^$/q' | sed '/^$/d'
}

own_conflicts=0
echo "Merge check · current branch: $current"
set -- $refs
while [ $# -gt 0 ]; do
  a=$1; shift
  for b in "$@"; do
    [ "$(git rev-parse "$a")" = "$(git rev-parse "$b")" ] && continue
    files="$(conflicts_between "$a" "$b")"
    label_a=${a/HEAD/$current (local)}; label_b=${b/HEAD/$current (local)}
    if [ -n "$files" ]; then
      echo
      echo "CONFLICT  $label_a  <->  $label_b"
      echo "$files" | sed 's/^/            /'
      case "$a $b" in *HEAD*) own_conflicts=1;; esac
    else
      echo "clean     $label_a  <->  $label_b"
    fi
  done
done

if [ $STRICT -eq 1 ] && [ $own_conflicts -eq 1 ]; then
  echo; echo "strict: $current conflicts with another branch"; exit 1
fi
exit 0
