#!/usr/bin/env bash
# Codex review gate (docs/process.md, section 5). Codex reviews the PR head in its sandbox without network.
# This script checks the result with check-record.mjs, posts it as the review record and sets `review/codex` on the SHA.
# Usage: scripts/process/codex-gate.sh <pr-number> [<worktree-dir>]
# Env: GH, CODEX (binaries); CODEX_GATE_HEAD_TIMEOUT (default 60) and CODEX_GATE_HEAD_INTERVAL (default 5), in seconds;
#   CODEX_HOME (default ~/.codex): the Codex sign-in, the one folder of the owner's home that Codex gets by name;
#   CODEX_GATE_KEEP_ENV: more names of environment variables that Codex keeps (empty by default). Each one is
#   readable by the tests of the PR head: never name a token here.
#   CODEX_GATE_DIR (default ${XDG_CACHE_HOME:-~/.cache}/test-kit-codex-gate): the folder of the gate files;
#   CODEX_GATE_SANDBOX_ROOTS: the folders that the Codex sandbox can write besides the worktree (default TMPDIR, /tmp
#   and /private/tmp; an empty value means the default). The gate refuses a gate folder under any of them and under
#   the worktree. Only the test script sets it, because its own runs live in TMPDIR.
# Exit: 0 the record is an approval, 1 the record is posted but is no approval, 2 the gate could not run.
set -euo pipefail

GH=${GH:-gh}
CODEX=${CODEX:-codex}
PR=${1:?usage: codex-gate.sh <pr-number> [<worktree-dir>]}
case "$PR" in '' | *[!0-9]*) echo "codex-gate: the PR number must be a number, got '$PR'" >&2; exit 2 ;; esac
WT=${2:-$(git rev-parse --show-toplevel)}
WT=$(cd "$WT" && pwd)
HERE=$(cd "$(dirname "$0")" && pwd)
MARKER="<!-- agent:review -->"

fail() { echo "codex-gate: $*" >&2; exit 2; }

for tool in "$GH" "$CODEX" jq node git; do
	command -v "$tool" >/dev/null || fail "$tool not found"
done

# Right after a push, GitHub can report the previous head for a few seconds.
LOCAL=$(git -C "$WT" rev-parse HEAD)
WAIT=${CODEX_GATE_HEAD_TIMEOUT:-60}
STEP=${CODEX_GATE_HEAD_INTERVAL:-5}
case "$WAIT$STEP" in *[!0-9]*) fail "CODEX_GATE_HEAD_TIMEOUT and CODEX_GATE_HEAD_INTERVAL must be whole seconds" ;; esac
START=$SECONDS
while :; do
	SHA=$("$GH" pr view "$PR" --json headRefOid --jq .headRefOid) || SHA=""
	[ "$SHA" = "$LOCAL" ] && break
	[ $((SECONDS - START)) -ge "$WAIT" ] && fail "worktree HEAD $LOCAL is not the head '$SHA' of #$PR after ${WAIT}s"
	echo "codex-gate: head of #$PR is '$SHA', waiting for $LOCAL" >&2
	sleep "$STEP"
done
[ -z "$(git -C "$WT" status --porcelain --untracked-files=no)" ] || fail "the worktree has uncommitted changes to tracked files"

BASE=$("$GH" pr view "$PR" --json baseRefName --jq .baseRefName) || fail "cannot read the base branch of #$PR"
case "$BASE" in '' | -* | *..* | *[!A-Za-z0-9._/-]*) fail "unexpected base branch name '$BASE'" ;; esac
# Only a PR against the default branch: an agent could push another branch and pick its own "base" rules.
DEFAULT=$("$GH" api "repos/{owner}/{repo}" --jq .default_branch) || fail "cannot read the default branch"
[ "$BASE" = "$DEFAULT" ] || fail "#$PR targets '$BASE', not the default branch '$DEFAULT'; not reviewed"
# A fork head is never reviewed, also when a person runs the gate by hand.
SAME=$("$GH" api "repos/{owner}/{repo}/pulls/$PR" --jq '.head.repo.full_name == .base.repo.full_name') || fail "cannot read the head repository of #$PR"
[ "$SAME" = true ] || fail "#$PR has a head outside this repository; not reviewed"
git -C "$WT" fetch -q origin "$BASE" || fail "cannot fetch origin/$BASE"

# Issue #546: the Codex sandbox can write the worktree, TMPDIR and /tmp, and a process of the PR head can outlive
# `codex exec`. So the files of the gate (prompt, base copies, result, record) live in a folder under HOME that the
# sandbox cannot write. Codex writes `-o` from outside the sandbox. Only the empty HOME of Codex stays in TMPDIR.
GATE_DIR=${CODEX_GATE_DIR:-${XDG_CACHE_HOME:-$HOME/.cache}/test-kit-codex-gate}
mkdir -p "$GATE_DIR" && chmod 700 "$GATE_DIR" || fail "cannot make $GATE_DIR"
GATE_DIR=$(cd "$GATE_DIR" && pwd -P) || fail "cannot read $GATE_DIR"
WT_REAL=$(cd "$WT" && pwd -P) || fail "cannot read the worktree $WT"
TMP_REAL=$(cd "${TMPDIR:-/tmp}" && pwd -P) || fail "cannot read TMPDIR"
ROOTS=${CODEX_GATE_SANDBOX_ROOTS:-"$TMP_REAL /tmp /private/tmp"}
for root in $ROOTS "$WT_REAL"; do
	# Compare canonical paths (on macOS /var is /private/var). A named root that does not exist stops the gate.
	if [ -d "$root" ]; then
		root=$(cd "$root" && pwd -P) || fail "cannot read the sandbox folder $root"
	elif [ -n "${CODEX_GATE_SANDBOX_ROOTS:-}" ]; then
		fail "the sandbox folder $root does not exist"
	fi
	case "$GATE_DIR/" in "${root%/}"/*) fail "the gate folder $GATE_DIR is under $root, which the Codex sandbox can write; set CODEX_GATE_DIR" ;; esac
done
OUT=$(mktemp -d "$GATE_DIR/run.XXXXXX") || fail "cannot make a run folder in $GATE_DIR"
CODEX_EMPTY_HOME=$(mktemp -d) || fail "cannot make the empty HOME of Codex"
trap 'rm -rf "$OUT" "$CODEX_EMPTY_HOME"' EXIT

# The configuration of the base branch, so a change cannot pick its own specification.
git -C "$WT" show "origin/$BASE:.agent/project.conf" > "$OUT/project.conf" || fail "cannot read .agent/project.conf on origin/$BASE"
config() { PROJECT_CONF="$OUT/project.conf" "$HERE/project-config.sh" "$@"; }
SPEC_FILES=$(config spec) || fail "the project configuration sets no 'spec'"
PATTERN=$(config requirement_pattern --default "")
INTERFACE=$(config interface_paths --default "")
DESIGN=$(config design_files --default "")

# The normative source of the base branch, so a change cannot add its own identifier.
for f in $SPEC_FILES; do
	git -C "$WT" show "origin/$BASE:$f" >> "$OUT/base-spec.md" || fail "cannot read $f on origin/$BASE"
done
# The review instruction of the base branch, so a change cannot rewrite its own review.
mkdir -p "$OUT/base"
BASE_DOCS="docs/skills/vision-check.md docs/process.md docs/vision.md AGENTS.md"
for f in $BASE_DOCS; do
	mkdir -p "$OUT/base/$(dirname "$f")"
	git -C "$WT" show "origin/$BASE:$f" > "$OUT/base/$f" || fail "cannot read $f on origin/$BASE"
done

CHANGED=$(git -C "$WT" diff --name-only "origin/$BASE...HEAD")
[ -n "$CHANGED" ] || fail "the diff of #$PR against origin/$BASE is empty"
interface=0
while IFS= read -r file; do
	for p in $INTERFACE; do
		case "$file" in "$p"*) interface=1 ;; esac
	done
done <<< "$CHANGED"

# Reviewer rule 1: no PR title, body or comments go into the prompt.
{
	cat "$HERE/codex-review-prompt.md"
	echo
	echo "## This run"
	echo
	echo "- Base branch: \`origin/$BASE\`. Diff: \`git diff origin/$BASE...$SHA\`."
	echo "- Head SHA: \`$SHA\`."
	echo "- Specification of the base branch: \`$OUT/base-spec.md\`."
	echo "- Cite every file by its path relative to the repository root (\`docs/specification.md:12\`), also a file you read in a copy above. Never cite a path under \`$OUT\`."
	echo "- Review instruction of the base branch: read \`$OUT/base/docs/skills/vision-check.md\`, \`$OUT/base/docs/process.md\`, \`$OUT/base/docs/vision.md\` and \`$OUT/base/AGENTS.md\`. Use these copies, not the files in the worktree. The diff may change the files in the worktree."
	if [ "$interface" -eq 1 ] && [ -n "$DESIGN" ]; then
		echo "- This is interface work. Also read: $DESIGN."
	fi
} > "$OUT/prompt.md"

status() {
	local state=$1 description=$2; shift 2
	"$GH" api "repos/{owner}/{repo}/statuses/$SHA" -f state="$state" -f context=review/codex -f description="$description" "$@" >/dev/null \
		|| echo "codex-gate: could not set review/codex to $state" >&2
}

# Issue #424: tests of the PR head run inside the Codex sandbox, which limits writes and network but not reads.
# Codex starts with a clean environment (no GH_TOKEN, no NPM_TOKEN) and an empty HOME, so `~/.config/gh`,
# `~/.npmrc` and `~/.ssh` of the owner are not where a test looks. Only CODEX_HOME (the Codex sign-in) is named.
# This does not stop a read by absolute path, also of CODEX_HOME: the secret scan below is the last check before
# anything is posted. It catches an accidental leak, not a deliberate encoding (docs/codex-gate.md).
CODEX_DIR=${CODEX_HOME:-$HOME/.codex}
KEEP=(PATH LANG LC_ALL LC_CTYPE TERM USER LOGNAME SHELL TMPDIR
	HTTPS_PROXY HTTP_PROXY NO_PROXY ALL_PROXY https_proxy http_proxy no_proxy all_proxy SSL_CERT_FILE NODE_EXTRA_CA_CERTS)
for name in ${CODEX_GATE_KEEP_ENV:-}; do KEEP+=("$name"); done
CODEX_ENV=(HOME="$CODEX_EMPTY_HOME" CODEX_HOME="$CODEX_DIR")
for name in "${KEEP[@]}"; do
	case "$name" in '' | [0-9]* | *[!A-Za-z0-9_]*) fail "unexpected environment variable name '$name'" ;; esac
	[ -n "${!name+x}" ] && CODEX_ENV+=("$name=${!name}")
done

status pending "Codex review running"

# The network stays off: the flag pins it, so no user or project Codex configuration turns it on.
# project_doc_max_bytes=0: Codex loads no AGENTS.md of the PR head by itself; the prompt names the base copies.
if ! env -i "${CODEX_ENV[@]}" "$CODEX" exec -C "$WT" -s workspace-write -c approval_policy='"never"' -c project_doc_max_bytes=0 \
	-c sandbox_workspace_write.network_access=false \
	--output-schema "$HERE/codex-review.schema.json" -o "$OUT/result.json" - < "$OUT/prompt.md" > "$OUT/codex.log" 2>&1; then
	status error "Codex review failed to run"
	tail -20 "$OUT/codex.log" >&2
	fail "codex exec failed"
fi

if [ -n "$(git -C "$WT" status --porcelain --untracked-files=no)" ]; then
	status error "Reviewer changed tracked files"
	fail "Codex changed tracked files in $WT; inspect and reset before you run the gate again"
fi

jq -e 'type == "object" and has("verdict")' "$OUT/result.json" >/dev/null 2>&1 || { status error "No structured result from Codex"; fail "no structured result from Codex"; }

# A citation of a copy under $OUT names the repository file instead (a single spec file keeps its line numbers).
# The output schema rejects an absolute citation, so this mapping is a fallback for a Codex that does not enforce `pattern`.
ONE_SPEC=""
[ "$(printf '%s\n' $SPEC_FILES | grep -c .)" -eq 1 ] && ONE_SPEC=$SPEC_FILES
jq --arg out "$OUT" --arg spec "$ONE_SPEC" '
	def repo: (if startswith("/private" + $out + "/") then .[8:] else . end)
		| if startswith($out + "/base/") then .[($out + "/base/" | length):]
		elif $spec != "" and startswith($out + "/base-spec.md") then $spec + .[($out + "/base-spec.md" | length):]
		else . end;
	if (.citations | type) == "array" then .citations |= map(if type == "string" then repo else . end) else . end
' "$OUT/result.json" > "$OUT/result.mapped.json" && mv "$OUT/result.mapped.json" "$OUT/result.json"

# mode, reviewer and sha come from this script, never from the model.
jq -r --arg marker "$MARKER" --arg sha "$SHA" '
	(del(.findings, .mode, .reviewer, .sha) + {mode: "pr", reviewer: "codex", sha: $sha}) as $record
	| [
		$marker,
		"```json",
		($record | tojson),
		"```",
		"",
		(if ((.findings // []) | length) == 0 then "- No findings." else ((.findings // [])[:20][] | "- " + (gsub("\n"; " ") | .[0:500])) end),
		"",
		"---",
		"_Codex review of `\($sha[0:7])`, run by `scripts/process/codex-gate.sh` on the owner'"'"'s machine._"
	] | join("\n")
' "$OUT/result.json" > "$OUT/comment.md"

# Read the base specification again: the copy Codex saw is not used for the check.
: > "$OUT/check-spec.md"
for f in $SPEC_FILES; do
	git -C "$WT" show "origin/$BASE:$f" >> "$OUT/check-spec.md" || fail "cannot read $f on origin/$BASE"
done
# Issue #546, defence in depth: $OUT is outside the sandbox folders (above), and the gate still trusts no file twice.
# The record and the spec are read into memory once. The check, the scan and the post use these copies; check-record
# reads them through a pipe, not from $OUT. The record file must still equal the copy after the check.
COMMENT=$(cat "$OUT/comment.md" && printf x) || fail "cannot read the record"
COMMENT=${COMMENT%x}
CHECK_SPEC=$(cat "$OUT/check-spec.md" && printf x) || fail "cannot read the specification copy"
[ -n "${CHECK_SPEC%x}" ] || fail "the specification copy is empty"
CHECK_SPEC=${CHECK_SPEC%x}
CHECK=(--sha "$SHA")
[ -z "$PATTERN" ] || CHECK+=(--pattern "$PATTERN")
if ! RESULT=$(node "$HERE/check-record.mjs" <(printf '%s' "$COMMENT") "${CHECK[@]}" --spec <(printf '%s' "$CHECK_SPEC") 2>&1); then
	status error "Codex record is invalid"
	printf '%s\n' "$RESULT" >&2
	fail "the Codex result is no valid record; nothing posted"
fi

AFTER=$(cat "$OUT/comment.md" && printf x) || AFTER=""
if [ "$AFTER" != "${COMMENT}x" ]; then
	status error "Codex record changed after the check"
	fail "the record file of #$PR changed after it was built; nothing posted. Read the PR head before any rerun."
fi

# Issue #424: the record is public. Hold it when it looks like a secret: a token pattern, or a literal secret of
# this machine (the gh token that posts it, every long string of the Codex sign-in file, the user part of a proxy URL).
# The scan runs on the record and on a flat copy (below), so a split token is found too. No match is printed.
# Issue #546: the scan fails closed. An error of a step sets `review/codex` to `error` and posts nothing.
scan_fail() { status error "Codex secret scan failed"; fail "the secret scan of #$PR failed: $*; nothing posted"; }
# found <text> <grep options...>: 0 a match, 1 none, any other exit of grep stops the gate.
# The text reaches grep through a pipe, not a here-string: bash 3.2 writes a here-string to a file in TMPDIR.
found() {
	local rc=0 text=$1; shift
	grep -q "$@" < <(printf '%s\n' "$text") || rc=$?
	[ "$rc" -le 1 ] || scan_fail "grep exit $rc"
	return "$rc"
}
SECRETS='gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|npm_[A-Za-z0-9]{30,}|-----BEGIN[A-Z ]*PRIVATE ?KEY|xox[abeprs]-[A-Za-z0-9-]{10,}|(^|[^A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}'
# The flat copy holds the record and the decoded strings of the result (a JSON escape such as \n can split a token),
# without white space and without format characters (zero-width, soft hyphen: \p{Cf}).
# The strings come from the JSON line of the checked copy (line 3), not from a file.
STRINGS=$(printf '%s\n' "$COMMENT" | sed -n 3p | jq -r '.. | strings') || scan_fail "cannot decode the record"
FLAT=$(printf '%s\n%s\n' "$COMMENT" "$STRINGS" | perl -CSD -pe 's/[\s\p{Cf}]+//g') || scan_fail "cannot build the flat copy"
held=""
if found "$COMMENT" -E -- "$SECRETS" || found "$FLAT" -E -- "$SECRETS"; then
	held="a token pattern"
	lines=$(printf '%s\n' "$COMMENT" | grep -En -- "$SECRETS" | cut -d: -f1 | paste -sd, -) || lines=""
	[ -z "$lines" ] || held="$held on line(s) $lines"
else
	# The literals stay in memory and reach grep through a pipe: no file, no command-line argument.
	LITERALS=$("$GH" auth token 2>/dev/null) || scan_fail "cannot read the gh token"
	[ -n "$LITERALS" ] || scan_fail "the gh token is empty"
	if [ -e "$CODEX_DIR/auth.json" ]; then
		AUTH=$(jq -r '.. | strings' "$CODEX_DIR/auth.json") || scan_fail "cannot read the Codex sign-in file"
		LITERALS=$(printf '%s\n%s' "$LITERALS" "$AUTH")
		AUTH=""
	fi
	LITERALS=$(printf '%s\n' "$LITERALS" | awk 'length($0) >= 20') || scan_fail "cannot filter the literals"
	# The user part of a kept proxy URL (`user:password@host`) reaches the tests too.
	for name in "${KEEP[@]}"; do
		case "$name" in *[Pp][Rr][Oo][Xx][Yy]*) ;; *) continue ;; esac
		value=${!name:-}
		case "$value" in *@*) ;; *) continue ;; esac
		value=${value#*://}
		value=${value%@*}
		[ "${#value}" -lt 8 ] || LITERALS=$(printf '%s\n%s' "$LITERALS" "$value")
		# The password alone is a secret too.
		case "$value" in *:*) value=${value#*:} ;; *) continue ;; esac
		[ "${#value}" -lt 8 ] || LITERALS=$(printf '%s\n%s' "$LITERALS" "$value")
	done
	value=""
	if [ -n "$LITERALS" ]; then
		if found "$COMMENT" -Ff <(printf '%s\n' "$LITERALS" | grep -v '^$') \
			|| found "$FLAT" -Ff <(printf '%s\n' "$LITERALS" | grep -v '^$'); then
			held="a literal secret of this machine (gh, Codex sign-in or proxy)"
		fi
	fi
	LITERALS=""
fi
if [ -n "$held" ]; then
	status error "Codex record held: it looks like a secret"
	"$HERE/gate-label.sh" "$PR" owner >/dev/null || echo "codex-gate: could not set gate/owner on #$PR" >&2
	fail "the Codex record of #$PR holds $held; nothing posted, gate/owner set. Read the PR head before any rerun."
fi

URL=$(printf '%s' "$COMMENT" | "$GH" pr comment "$PR" --body-file -) || { status error "Could not post the Codex record"; fail "could not post the record on #$PR"; }
# Line 3 of the posted copy is the JSON record (marker, fence, record).
VERDICT=$(printf '%s\n' "$COMMENT" | sed -n 3p | jq -r .verdict 2>/dev/null) || VERDICT="unknown"

if printf '%s\n' "$RESULT" | grep -q 'Counts as an approval'; then
	# The label moves first: a failed move never leaves a success status behind.
	if ! "$HERE/gate-label.sh" "$PR" codex-approved >/dev/null; then
		status error "Codex approved, but the hand-over label failed" -f target_url="$URL"
		fail "approved, but could not move #$PR to gate/codex-approved"
	fi
	status success "Codex: fits" -f target_url="$URL"
	echo "approval $URL"
	exit 0
fi

status failure "Codex: $VERDICT, no approval" -f target_url="$URL"
next=codex-changes
[ "$VERDICT" = "needs-owner" ] && next=owner
"$HERE/gate-label.sh" "$PR" "$next" >/dev/null || echo "codex-gate: could not set gate/$next on #$PR" >&2
echo "$VERDICT $URL"
exit 1
