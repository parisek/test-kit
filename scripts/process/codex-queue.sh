#!/usr/bin/env bash
# Run the Codex gate on each open PR labelled `gate/codex-pending`, and on each `gate/codex-approved` PR whose head
# lost its approval. It runs on the owner's machine (by hand, cron, launchd or a Remote Control session) or in a cloud
# session that is signed in to Codex (docs/codex-gate.md, "Run it in a cloud session").
# One run reviews every layer of a stack: a PR whose base is the head branch of another open PR counts too.
# A PR is reviewed only when the newest run of each check on its head is green. A gate that cannot run keeps the label for the next run.
# Usage: scripts/process/codex-queue.sh [--dry-run]
# Env: GH, CODEX_GATE, CODEX_CARRY, GATE_LABEL (binaries and scripts); CODEX_QUEUE_SETUP, CODEX_QUEUE_SETUP_UNTRUSTED
#      (else `setup`, `setup_untrusted` of .agent/project.conf).
# Exit: 0 queue processed (or empty), 1 a gate could not run or the checkout is not at the default branch, 64 usage.
set -euo pipefail

GH=${GH:-gh}
HERE=$(cd "$(dirname "$0")" && pwd)
GATE=${CODEX_GATE:-$HERE/codex-gate.sh}
CARRY=${CODEX_CARRY:-$HERE/carry-record.mjs}
GATE_LABEL=${GATE_LABEL:-$HERE/gate-label.sh}
SETUP=${CODEX_QUEUE_SETUP:-}

DRY=0
for arg in "$@"; do
	case "$arg" in
		--dry-run) DRY=1 ;;
		*) echo "codex-queue: unknown option: $arg" >&2; exit 64 ;;
	esac
done

MAIN=$(git worktree list --porcelain | awk '/^worktree /{ if (!m) m = substr($0, 10) } END { print m }')
cd "$MAIN"

# The setup that this script trusts comes from this checkout, and the gate runs only the scripts of the default branch.
# A cloud session often works on the branch of a pull request, so it could bring the setup and the scripts of that branch.
DEFAULT=$("$GH" api "repos/{owner}/{repo}" --jq .default_branch) || { echo "codex-queue: cannot read the default branch" >&2; exit 1; }
git fetch -q origin "+refs/heads/$DEFAULT:refs/remotes/origin/$DEFAULT" || { echo "codex-queue: cannot fetch origin/$DEFAULT" >&2; exit 1; }
if [ "$(git rev-parse HEAD)" != "$(git rev-parse "refs/remotes/origin/$DEFAULT")" ]; then
	echo "codex-queue: $MAIN is not at the newest commit of $DEFAULT; nothing reviewed. Run: git checkout --detach refs/remotes/origin/$DEFAULT" >&2
	exit 1
fi

LOCK="$(git rev-parse --git-common-dir)/codex-queue.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
	echo "codex-queue: another run is active ($LOCK)"
	exit 0
fi
trap 'rmdir "$LOCK"' EXIT

labelled() {
	"$GH" api "repos/{owner}/{repo}/issues?labels=gate/$1&state=open&per_page=100" --paginate \
		--jq '.[] | select(.pull_request) | .number'
}
head_sha() { "$GH" api "repos/{owner}/{repo}/pulls/$1" --jq .head.sha; }
# "true" when the head branch lives in this repository. A fork head is never set up or reviewed here.
same_repo() { "$GH" api "repos/{owner}/{repo}/pulls/$1" --jq '.head.repo.full_name == .base.repo.full_name'; }
# The status context of the gate for a PR: a layer of a stack has its own (codex-gate.sh).
codex_context() {
	"$GH" api "repos/{owner}/{repo}/pulls/$1" \
		--jq 'if .base.ref == .base.repo.default_branch then "review/codex" else "review/codex-stack" end'
}
# codex_state <sha> <context>: the newest state of the context on the SHA. Empty when it has none.
codex_state() {
	"$GH" api "repos/{owner}/{repo}/commits/$1/statuses?per_page=100" --paginate \
		--jq ".[] | select(.context == \"$2\") | .state" | sed -n 1p
}
# reviewed_in_cloud <pr> <sha>: 0 when the newest Codex record is for this SHA and comes from a cloud session, which sets
# no status. 1 when not, 2 on an API error. The caller knows the verdict from the label of the gate.
reviewed_in_cloud() {
	local newest
	newest=$("$GH" api "repos/{owner}/{repo}/issues/$1/comments?per_page=100" --paginate \
		--jq '.[] | select((.author_association == "OWNER" or .author_association == "COLLABORATOR") and (.body | startswith("<!-- agent:review -->") and contains("\"reviewer\":\"codex\"")))
			| (.body | contains("\"sha\":\"'"$2"'\"") and contains("run by `scripts/process/codex-gate.sh` in a cloud session (base "))') || return 2
	[ "$(printf '%s\n' "$newest" | tail -1)" = true ]
}
# 0 when the SHA has at least one check run and the newest run of each check name in each workflow is green, 1 when
# not, 2 on an API error.
ci_green() {
	local runs suites latest total bad
	runs=$("$GH" api "repos/{owner}/{repo}/commits/$1/check-runs?per_page=100" --paginate \
		--jq '.check_runs[] | "\(.id)\t\(.name)\t\(.check_suite.id // 0)\t\(.conclusion // "pending")"') || return 2
	# The workflow of each check suite: one workflow run is one check suite.
	suites=$("$GH" api "repos/{owner}/{repo}/actions/runs?head_sha=$1&per_page=100" --paginate \
		--jq '.workflow_runs[] | "\(.check_suite_id)\t\(.workflow_id)"') || return 2
	# The newest run of each check name in each workflow counts. A label event starts a new workflow run, and an older
	# failed run of the same check stays on the SHA (#495). A second workflow that adds a passing job with the name of a
	# failing required check cannot hide it: both workflows must pass (#551). A check suite outside Actions is its own group.
	# The first line of the suite list is a sentinel, so an empty list still ends the first file of awk.
	latest=$(printf '%s\n' "$runs" | grep . \
		| awk -F '\t' -v OFS='\t' 'NR == FNR { wf[$1] = $2; next } { print $1, $2, (($3 in wf) ? "w" wf[$3] : "s" $3), $4 }' \
			<(printf -- '-\t-\n%s\n' "$suites") - \
		| sort -t "$(printf '\t')" -k2,2 -k3,3 -k1,1nr \
		| awk -F '\t' '!seen[$2 FS $3]++ { print $4 }' || true)
	total=$(printf '%s\n' "$latest" | grep -c . || true)
	bad=$(printf '%s\n' "$latest" | grep -v -E '^(success|skipped|neutral)$' | grep -c . || true)
	[ "$total" -gt 0 ] && [ "$bad" -eq 0 ]
}

# 1 when a label waits for a person and nobody asked for a review, or when the labels cannot be read. It prints the reason.
not_held() {
	local labels hold
	labels=$("$GH" api "repos/{owner}/{repo}/issues/$1/labels?per_page=100" --jq '.[].name') || { echo "codex-queue: cannot read the labels of #$1; not reviewed" >&2; failed=1; return 1; }
	hold=$(printf '%s\n' "$labels" | grep -xE 'gate/(codex-changes|owner)' | paste -sd ' ' - || true)
	[ -n "$hold" ] || return 0
	if grep -qx gate/codex-pending <<<"$labels"; then return 0; fi
	echo "codex-queue: #$1: the label $hold waits for a person or a fix; not reviewed"
	return 1
}

failed=0
PENDING=$(labelled codex-pending) || { echo "codex-queue: cannot list gate/codex-pending" >&2; exit 1; }
APPROVED=$(labelled codex-approved) || { echo "codex-queue: cannot list gate/codex-approved" >&2; exit 1; }

# A push after an approval voids it (docs/process.md, section 4). Such a PR is gated again, unless carry-record.mjs proves
# that the record still counts. It also adds the status that a cloud agent could not write. A dry run writes nothing to GitHub.
# A PR with both labels stays in the list: somebody asked for a review. The carry stops for that label too, so Codex also
# reviews a PR that got it after this list.
ASKED=" $(printf '%s' "$PENDING" | tr '\n' ' ') "
for pr in $APPROVED; do
	case "$ASKED" in *" $pr "*) continue ;; esac
	sha=$(head_sha "$pr") || { echo "codex-queue: cannot read the head of #$pr" >&2; failed=1; continue; }
	context=$(codex_context "$pr") || { echo "codex-queue: cannot read the base of #$pr" >&2; failed=1; continue; }
	state=$(codex_state "$sha" "$context") || { echo "codex-queue: cannot read $context of #$pr" >&2; failed=1; continue; }
	case "$state" in success|pending) continue ;; esac
	post=--post; [ "$DRY" -eq 0 ] || post=
	if [ "$context" = review/codex ]; then
		rc=0; GH="$GH" "$CARRY" "$pr" $post || rc=$?
		case "$rc" in
			0) echo "codex-queue: #$pr at ${sha:0:7}: the Codex record still counts, no new review"; continue ;;
			3) echo "codex-queue: #$pr at ${sha:0:7}: the Codex record needs the owner, no new review"; continue ;;
		esac
	else
		# An older status of the owner's machine can still stand there: a cloud session cannot replace it.
		rc=0; reviewed_in_cloud "$pr" "$sha" || rc=$?
		case "$rc" in
			0) echo "codex-queue: #$pr at ${sha:0:7}: a cloud session approved this layer, no new review"; continue ;;
			2) echo "codex-queue: cannot read the comments of #$pr" >&2; failed=1; continue ;;
		esac
	fi
	PENDING=$(printf '%s\n%s\n' "$PENDING" "$pr")
done
PENDING=$(printf '%s\n' "$PENDING" | grep . | sort -n -u || true)
if [ -z "$PENDING" ]; then
	echo "codex-queue: nothing to review"
	exit "$failed"
fi

# All PRs share one worktree, detached at each head. It is cleaned before each PR.
WT="$MAIN/.claude/worktrees/codex-queue"
for pr in $PENDING; do
	sha=$(head_sha "$pr") || { echo "codex-queue: cannot read the head of #$pr" >&2; failed=1; continue; }
	if [ "$(same_repo "$pr" || echo error)" != true ]; then
		echo "codex-queue: #$pr has a head outside this repository (or it cannot be read); not reviewed here" >&2; failed=1; continue
	fi
	not_held "$pr" || continue
	rc=0; ci_green "$sha" || rc=$?
	if [ "$rc" -eq 2 ]; then
		echo "codex-queue: cannot read the check runs of #$pr" >&2; failed=1; continue
	elif [ "$rc" -ne 0 ]; then
		echo "codex-queue: #$pr head ${sha:0:7}: CI is not green yet; label kept"; continue
	fi
	if [ "$DRY" -eq 1 ]; then
		echo "codex-queue: would review #$pr at ${sha:0:7}"; continue
	fi
	echo "codex-queue: #$pr at ${sha:0:7}"
	git fetch -q origin "$sha" 2>/dev/null || git fetch -q origin "pull/$pr/head" || true
	if ! git cat-file -e "$sha^{commit}" 2>/dev/null; then
		echo "codex-queue: cannot fetch head $sha of #$pr; label kept" >&2; failed=1; continue
	fi
	if [ -d "$WT" ]; then
		# Remove what an earlier PR left (an .npmrc, an AGENTS.override.md), so it cannot reach this review.
		if ! { git -C "$WT" clean -ffdxq && git -C "$WT" checkout -q --detach "$sha"; }; then
			echo "codex-queue: cannot check out #$pr in $WT (reset it by hand); label kept" >&2; failed=1; continue
		fi
	else
		mkdir -p "$(dirname "$WT")"
		git worktree add -q --detach "$WT" "$sha"
	fi
	[ -n "$SETUP" ] || SETUP=$("$HERE/project-config.sh" setup --default true)
	# A head that changes a setup input (package files, .npmrc) is not trusted: its .npmrc could send a token
	# of the owner's shell to another registry. The trusted setup runs at this checkout's HEAD first; then
	# setup_untrusted runs at the PR head (default: nothing). Same split as portadesign-mcp (#943).
	run_setup=$SETUP
	trusted=$(git rev-parse HEAD)
	inputs=$("$HERE/project-config.sh" setup_inputs --default "")
	if [ -n "$inputs" ] && ! git -C "$WT" diff --quiet "$trusted" "$sha" -- $inputs; then
		untrusted=${CODEX_QUEUE_SETUP_UNTRUSTED:-$("$HERE/project-config.sh" setup_untrusted --default true)}
		echo "codex-queue: #$pr changes a setup input; trusted setup at ${trusted:0:7}, then untrusted setup"
		run_setup="git checkout -q --detach $trusted && { $SETUP; } && git checkout -q --detach $sha && { $untrusted; }"
	fi
	if ! (cd "$WT" && eval "$run_setup"); then
		echo "codex-queue: setup failed for #$pr; label kept" >&2; failed=1; continue
	fi
	# A gate/codex-approved PR whose head lost its approval moves to pending while it is reviewed.
	# The setup takes time, so the labels are read again. From here on the review and its result replace every other gate label.
	not_held "$pr" || continue
	"$GATE_LABEL" "$pr" codex-pending >/dev/null || true
	rc=0; "$GATE" "$pr" "$WT" || rc=$?
	case "$rc" in
		0) echo "codex-queue: #$pr approved" ;;
		1) echo "codex-queue: #$pr reviewed, no approval" ;;
		*) echo "codex-queue: the gate could not run on #$pr (exit $rc); label kept" >&2; failed=1 ;;
	esac
done
exit "$failed"
