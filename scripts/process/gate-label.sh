#!/usr/bin/env bash
# Set the hand-over state of a PR: exactly one `gate/*` label. The label is never the proof:
# see docs/codex-gate.md, section "Labels". In a cloud session `gate/codex-pending` can be the only sign of a review that
# runs or did not finish. Do not remove it then. For the same reason codex-approved removes it last.
# States: codex-pending, codex-changes, codex-approved, owner, none (remove every gate/* label).
# Usage: scripts/process/gate-label.sh <pr-number> <state> [--from [<state> ...]]
# With --from it removes only the labels of these states: the ones that the caller read before its work. A label that
# somebody set meanwhile stays, and the PR can then carry two.
# Exit: 0 the PR carries exactly the requested label (with --from: also a label that is not in the list), 1 it does not,
# 64 usage. GH overrides gh.
set -euo pipefail

GH=${GH:-gh}
STATES="codex-pending codex-changes codex-approved owner"
PR=${1:-}
STATE=${2:-}
case "$PR" in '' | *[!0-9]*) echo "usage: gate-label.sh <pr-number> <$(echo "$STATES" | tr ' ' '|')|none>" >&2; exit 64 ;; esac
case " $STATES none " in *" $STATE "*) ;; *) echo "gate-label: unknown state '$STATE'" >&2; exit 64 ;; esac
FROM=" $STATES "
if [ $# -gt 2 ]; then
	[ "$3" = --from ] || { echo "gate-label: unknown option '$3'" >&2; exit 64; }
	shift 3
	FROM=" ${*:-} "
fi

# Add the new label first: if the add fails, the PR keeps its earlier state.
if [ "$STATE" != none ]; then
	"$GH" api "repos/{owner}/{repo}/issues/$PR/labels" -f "labels[]=gate/$STATE" >/dev/null \
		|| { echo "gate-label: could not add gate/$STATE to #$PR; labels unchanged" >&2; exit 1; }
fi
# goes <state>: this call removes the label of that state.
goes() { [ "$1" != "$STATE" ] && [[ "$FROM" == *" $1 "* ]]; }
remove() { "$GH" api -X DELETE "repos/{owner}/{repo}/issues/$PR/labels/gate%2F$1" >/dev/null 2>&1; }
for s in $STATES; do
	[ "$STATE $s" != "codex-approved codex-pending" ] || continue
	# 404 when the label is not on the PR. That is the normal case.
	if goes "$s"; then remove "$s" || true; fi
done
# left: the gate labels on the PR, sorted, on one line. With --from it leaves out what somebody else set.
left() {
	local label all kept=""
	all=$("$GH" api "repos/{owner}/{repo}/issues/$PR/labels?per_page=100" --jq '.[].name' | { grep '^gate/' || true; } | sort) \
		|| { echo "gate-label: could not read the labels of #$PR back" >&2; return 1; }
	for label in $all; do
		if [ "$FROM" = " $STATES " ] || [[ "$FROM$STATE " == *" ${label#gate/} "* ]]; then kept="$kept${kept:+ }$label"; fi
	done
	echo "$kept"
}
want=""
[ "$STATE" = none ] || want="gate/$STATE"
got=$(left) || exit 1
# For an approval gate/codex-pending goes last, after the read shows the rest in place. So when GitHub refuses a call before
# that, the label stays, and carry-record.mjs stops at it. After the removal nothing is left that can fail. The other states
# stop an approval themselves. There a label that stays would only start a new review.
if [ "$STATE" = codex-approved ] && goes codex-pending && [ "$got" = "gate/codex-approved gate/codex-pending" ]; then
	if remove codex-pending; then got=$want; else got=$(left) || exit 1; fi
fi
if [ "$got" != "$want" ]; then
	echo "gate-label: #$PR has gate labels '$got', expected '$want'" >&2
	exit 1
fi
echo "gate-label: #$PR -> $STATE"
