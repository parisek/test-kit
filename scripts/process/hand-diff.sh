#!/usr/bin/env bash
# The diff of a review as files, so the reviewer does not spend steps on it. Called by codex-gate.sh.
# Usage: scripts/process/hand-diff.sh <worktree> <from> <to> <patch file> <list file>
# The patch holds the whole diff up to LIMIT bytes. A larger one holds only the files with a diff of at most FILE_LIMIT
# bytes, until LIMIT is full. The list names each changed file, and each file that is not in the patch ("left out").
set -euo pipefail

[ $# -eq 5 ] || { echo "usage: hand-diff.sh <worktree> <from> <to> <patch file> <list file>" >&2; exit 64; }
WT=$1 FROM=$2 TO=$3 PATCH=$4 LIST=$5
LIMIT=200000
FILE_LIMIT=40000
# No configuration and no attribute of the change runs a program here.
patch() { git -C "$WT" --literal-pathspecs diff --no-color --no-ext-diff --no-textconv "$@"; }
size() { wc -c < "$1" | tr -d ' '; }

git -C "$WT" diff --name-status -M "$FROM" "$TO" > "$LIST"
patch -M "$FROM" "$TO" > "$PATCH"
[ "$(size "$PATCH")" -gt "$LIMIT" ] || exit 0

: > "$PATCH"
git -C "$WT" diff --name-only --no-renames -z "$FROM" "$TO" > "$LIST.names"
while IFS= read -r -d '' path; do
	patch --no-renames "$FROM" "$TO" -- "$path" > "$PATCH.one"
	bytes=$(size "$PATCH.one")
	if [ "$bytes" -le "$FILE_LIMIT" ] && [ $(($(size "$PATCH") + bytes)) -le "$LIMIT" ]; then cat "$PATCH.one" >> "$PATCH"
	else printf 'left out (%s bytes): %q\n' "$bytes" "$path" >> "$LIST"; fi
done < "$LIST.names"
rm -f "$LIST.names" "$PATCH.one"
