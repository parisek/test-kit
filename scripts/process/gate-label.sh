#!/usr/bin/env bash
# Set the hand-over state of a PR: exactly one `gate/*` label. The label is never the proof:
# see docs/codex-gate.md, section "Labels". In a cloud session `gate/codex-pending` can be the only sign of a review that
# runs or did not finish. Do not remove it then.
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
for s in $STATES; do
	[ "$s" = "$STATE" ] && continue
	case "$FROM" in *" $s "*) ;; *) continue ;; esac
	# 404 when the label is not on the PR. That is the normal case.
	"$GH" api -X DELETE "repos/{owner}/{repo}/issues/$PR/labels/gate%2F$s" >/dev/null 2>&1 || true
done
want=""
[ "$STATE" = none ] || want="gate/$STATE"
got=$("$GH" api "repos/{owner}/{repo}/issues/$PR/labels?per_page=100" --jq '.[].name' | { grep '^gate/' || true; } | sort | paste -sd ' ' -) \
	|| { echo "gate-label: could not read the labels of #$PR back" >&2; exit 1; }
if [ "$FROM" != " $STATES " ]; then
	# Leave out what somebody else set.
	kept=""
	for label in $got; do
		case "$FROM$STATE " in *" ${label#gate/} "*) kept="$kept${kept:+ }$label" ;; esac
	done
	got=$kept
fi
if [ "$got" != "$want" ]; then
	echo "gate-label: #$PR has gate labels '$got', expected '$want'" >&2
	exit 1
fi
echo "gate-label: #$PR -> $STATE"
