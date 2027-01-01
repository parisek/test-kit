#!/usr/bin/env bash
# Print the CI result of one commit: `<conclusion> <check name>` for the newest run of each check in each workflow.
# codex-queue.sh, codex-gate.sh and review-plan.mjs use it: a review starts only on green CI (docs/process.md, section 4).
# Usage: scripts/process/ci-state.sh <sha> [<ruleset file>]
#   <ruleset file>: a ruleset as in docs/process/ruleset-main.json. Each check that it requires must have a run on the commit.
# Env: GH (the gh binary).
# A check that was skipped or is neutral ran nothing. It is fine for a check that the ruleset does not require. A required one
# must have the result success ("did-not-run" otherwise), and at least one check must have run.
# The one exception is pr-fields-check: it reads only the body, and its workflow skips it for Dependabot.
# Exit: 0 green, 1 red, still running, missing or not run, 2 the result cannot be read, 64 usage.
set -euo pipefail

GH=${GH:-gh}
SHA=${1:-}
RULESET=${2:-}
case "$SHA" in '' | *[!0-9a-f]*) echo "usage: ci-state.sh <sha> [<ruleset file>]" >&2; exit 64 ;; esac

runs=$("$GH" api "repos/{owner}/{repo}/commits/$SHA/check-runs?per_page=100" --paginate \
	--jq '.check_runs[] | "\(.id)\t\(.name)\t\(.check_suite.id // 0)\t\(.conclusion // "pending")"') || exit 2
# The workflow of each check suite: one workflow run is one check suite.
suites=$("$GH" api "repos/{owner}/{repo}/actions/runs?head_sha=$SHA&per_page=100" --paginate \
	--jq '.workflow_runs[] | "\(.check_suite_id)\t\(.workflow_id)"') || exit 2
# The newest run of each check name in each workflow counts. A label event starts a new workflow run, and an older
# failed run of the same check stays on the SHA (#495). A second workflow that adds a passing job with the name of a
# failing required check cannot hide it: both workflows must pass (#551). A check suite outside Actions is its own group.
# The first line of the suite list is a sentinel, so an empty list still ends the first file of awk.
latest=$(printf '%s\n' "$runs" | grep . \
	| awk -F '\t' -v OFS='\t' 'NR == FNR { wf[$1] = $2; next } { print $1, $2, (($3 in wf) ? "w" wf[$3] : "s" $3), $4 }' \
		<(printf -- '-\t-\n%s\n' "$suites") - \
	| sort -t "$(printf '\t')" -k2,2 -k3,3 -k1,1nr \
	| awk -F '\t' '!seen[$2 FS $3]++ { print $4 "\t" $2 }' || true)
required=""
if [ -n "$RULESET" ]; then
	required=$(jq -r '.rules[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context' "$RULESET") || exit 2
	[ -n "$required" ] || { echo "ci-state: $RULESET names no required check" >&2; exit 2; }
fi
missing=""
while IFS= read -r name; do
	[ -n "$name" ] || continue
	printf '%s\n' "$latest" | cut -f2 | grep -cxF -- "$name" >/dev/null || missing="$missing$(printf 'missing\t%s' "$name")"$'\n'
done <<< "$required"
latest=$(printf '%s\n' "$latest" | REQUIRED="$required" awk -F '\t' -v OFS='\t' '
	BEGIN { n = split(ENVIRON["REQUIRED"], names, "\n"); for (i = 1; i <= n; i++) need[names[i]] = 1 }
	$1 == "success" { ran = 1 }
	($1 == "skipped" || $1 == "neutral") && ($2 in need) && !($1 == "skipped" && $2 == "pr-fields-check") { $1 = "did-not-run" }
	{ print }
	END { if (!ran) print "missing", "a check that ran" }')
result=$(printf '%s\n%s' "$latest" "$missing" | grep . || true)
# The name of a check is text of the pull request, and it goes into the prompt of a reviewer.
printf '%s\n' "$result" | tr '\t' ' ' | tr -cd 'A-Za-z0-9 ,._/()\n-' | cut -c1-120
# Counted, not `grep -q`: that one stops early, and with pipefail a long list then looked green.
[ "$(printf '%s\n' "$result" | cut -f1 | grep -cvE '^(success|skipped|neutral)$')" -eq 0 ]
