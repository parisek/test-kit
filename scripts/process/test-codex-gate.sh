#!/usr/bin/env bash
# Tests of codex-gate.sh, gate-label.sh and codex-queue.sh with fake gh and codex binaries. Run by test.sh.
# Needs bash, git, node and jq. No network, no Codex account.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
# Two steps: with a failed mktemp, `cd ""` stays here, and the trap would delete this folder.
T=$(mktemp -d)
T=$(cd "$T" && pwd -P)
trap 'rm -rf "$T"' EXIT
# The gate refuses a folder of its own under TMPDIR or /tmp, and $T is there. So the gate runs of this script name
# their own sandbox folder ($T/tmp). One refusal test below uses the default list.
mkdir -p "$T/tmp"
export CODEX_GATE_DIR="$T/gate" CODEX_GATE_SANDBOX_ROOTS="$T/tmp"
fail=0
pass() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fail=1; }

# A base branch with the configuration and a specification, and a PR head on top of it.
git init -q --bare "$T/origin.git"
git init -q -b main "$T/wt"
g() { git -C "$T/wt" -c user.name=t -c user.email=t@example.com "$@"; }
mkdir -p "$T/wt/.agent" "$T/wt/docs" "$T/wt/src"
printf 'spec = docs/specification.md\nsetup = true\nruleset = docs/ruleset.json\n' > "$T/wt/.agent/project.conf"
echo '{"rules":[{"type":"required_status_checks","parameters":{"required_status_checks":[{"context":"Node 22"}]}}]}' > "$T/wt/docs/ruleset.json"
printf '# Spec\n\n- R1.1 A rule.\n' > "$T/wt/docs/specification.md"
mkdir -p "$T/wt/docs/skills"
for f in docs/skills/vision-check.md docs/process.md docs/vision.md AGENTS.md; do echo "base $f" > "$T/wt/$f"; done
mkdir "$T/wt/scripts" && cp -R "$HERE" "$T/wt/scripts/process"
g add -A && g commit -q -m base
# The gate runs from a checkout of main, because it refuses other scripts than those of main.
g worktree add -q --detach "$T/tool" main
GATE="$T/tool/scripts/process/codex-gate.sh"
g remote add origin "$T/origin.git"
g -c push.negotiate=false push -q origin main 2>/dev/null
g checkout -q -b feature
echo 'x' > "$T/wt/src/a.js"
echo 'head rewrites the review' > "$T/wt/docs/skills/vision-check.md"
g add -A && g commit -q -m change
HEAD_SHA=$(g rev-parse HEAD)
export HEAD_SHA

mkdir -p "$T/bin"
cat > "$T/bin/gh" <<'FAKE'
#!/usr/bin/env bash
case "$1 $2" in
	"auth token")
		[ "${GH_TOKEN_FAIL:-0}" = 1 ] && exit 1
		[ "${GH_TOKEN_EMPTY:-0}" = 1 ] && exit 0
		# GH_TAMPER=1: changes the record file after the check, before the post.
		[ "${GH_TAMPER:-0}" = 1 ] && echo 'tampered after the check' >> "$(cat "$GH_T/outdir")/comment.md"
		echo "${GH_FAKE_TOKEN:-fakeDefaultTokenWithoutPrefix0000}" ;;
	"api "*)
		case "$*" in
			*"/issues/7/comments --method POST --input -"*)
				# comment: GitHub refuses the comment. comment-labels: also each label after it.
				case "${GH_BREAK:-}" in comment*) [ "$GH_BREAK" = comment ] || : > "$GH_T/no-labels"; echo 'gh: Server Error (HTTP 502)' >&2; exit 1 ;; esac
				# after-record: GitHub takes the record and one change of the labels. Then it refuses each read of the labels,
				# each comment and each new label.
				if [ "${GH_BREAK:-}" = after-record ]; then [ ! -f "$GH_T/posted-once" ] || { echo 'gh: Server Error (HTTP 502)' >&2; exit 1; }; : > "$GH_T/posted-once"; fi
				jq -j .body > "$GH_T/comment.md"; echo "https://example.invalid/comment" ;;
			# What review-plan.mjs reads: the pull request, its comments and the statuses of a commit, each as one page of JSON.
			"api repos/{owner}/{repo}/pulls/7")
				[ "${GH_NO_PULL:-0}" = 0 ] || exit 1
				jq -n --arg sha "${PLAN_SHA:-$HEAD_SHA}" --arg ref "${GH_BASE:-main}" --arg body "${PR_BODY:-}" '{state: "open", body: $body, labels: [], head: {sha: $sha, ref: "pr", repo: {full_name: "o/r"}}, base: {ref: $ref, repo: {full_name: "o/r", default_branch: "main"}}}' ;;
			*"/issues/7/comments?per_page=100&page=1") cat "$GH_T/old-comments.json" 2>/dev/null || echo '[]' ;;
			*"/statuses?per_page=100&page=1") sha=${2#*/commits/}; cat "$GH_T/old-statuses-${sha%%/*}.json" 2>/dev/null || echo '[]' ;;
			*"/statuses/"*" -f state="*)
				# GH_CLOUD=1 acts as the proxy of a cloud session. GH_STATUS_FAIL is the message of another failure.
				[ "${GH_CLOUD:-0}" = 0 ] || { echo "$*" >> "$GH_T/refused"; echo 'gh: Write access to this GitHub API path is not permitted through this proxy. (HTTP 403)' >&2; exit 1; }
				[ -z "${GH_STATUS_FAIL:-}" ] || { echo "gh: $GH_STATUS_FAIL" >&2; exit 1; }
				for a in "$@"; do case "$a" in
					state=*) echo "${a#state=}" >> "$GH_T/statuses" ;;
					context=* | description=*) echo "$a" >> "$GH_T/status-fields" ;;
				esac; done ;;
			# The open PR of one branch: $GH_T/pulls/<branch>.json, read with the jq filter of the caller.
			*"/pulls?state=open&"*)
				file="$GH_T/pulls/${2##*%3A}.json"; [ -f "$file" ] || file=/dev/null
				while [ $# -gt 0 ]; do [ "$1" = --jq ] && filter=$2; shift; done
				jq -r "$filter" "$file" ;;
			*"/pulls/"*"default_branch"*)
				while [ $# -gt 0 ]; do [ "$1" = --jq ] && filter=$2; shift; done
				jq -nr --arg ref "${GH_BASE:-main}" '{base: {ref: $ref, repo: {default_branch: "main"}}}' | jq -r "$filter" ;;
			*"/commits/"*"/statuses?"*) while [ $# -gt 0 ]; do [ "$1" = --jq ] && filter=$2; shift; done; jq -r "$filter" "$GH_T/commit-statuses.json" ;;
			*"-X DELETE "*)
				[ "${GH_BREAK:-}" != delete ] || { echo 'gh: Server Error (HTTP 502)' >&2; exit 1; }
				name=$(printf '%s' "$4" | sed 's|.*/labels/||; s|%2F|/|')
				{ grep -vx "$name" "$GH_T/labels" || true; } > "$GH_T/labels.tmp"; mv "$GH_T/labels.tmp" "$GH_T/labels"
				# lost-answer: GitHub removes the label, and the caller gets an error.
				[ "${GH_BREAK:-}" != lost-answer ] || { echo 'gh: Server Error (HTTP 502)' >&2; exit 1; } ;;
			*"/labels -f "*) { [ "${GH_BREAK:-}" != label ] && [ ! -f "$GH_T/no-labels" ]; } || { echo 'gh: Server Error (HTTP 502)' >&2; exit 1; }; echo "${4#labels[]=}" >> "$GH_T/labels" ;;
			*"/labels?"*)
				[ ! -f "$GH_T/posted-once" ] || { : > "$GH_T/no-labels"; exit 1; }
				[ -z "${GH_NO_LABELS:-}" ] || exit 1
				cat "$GH_T/labels" 2>/dev/null || true ;;
			*"issues?labels=gate/codex-pending"*) cat "$GH_T/pending" 2>/dev/null || true ;;
			*"issues?labels=gate/codex-approved"*) cat "$GH_T/approved" 2>/dev/null || true ;;
			*"--jq .default_branch"*) echo "${GH_DEFAULT:-main}" ;;
			*"/pulls/"*"head.repo"*) echo "${GH_SAME_REPO:-true}" ;;
			*"/pulls/"*"--jq .base.ref"*) echo "${GH_BASE:-main}" ;;
			*"/pulls/"*) [ "${GH_STALE:-0}" = 1 ] && echo 0000000000000000000000000000000000000000 || echo "$HEAD_SHA" ;;
			*"/actions/runs"*) cat "$GH_T/wfruns" 2>/dev/null || true ;;
			*"/check-runs"*) cat "$GH_T/checks" ;;
			*) exit 1 ;;
		esac ;;
	*) exit 1 ;;
esac
FAKE
# Fake codex: writes $CODEX_RESULT to the -o argument. CODEX_TOUCH=1 changes a tracked file.
cat > "$T/bin/codex" <<'FAKE'
#!/usr/bin/env bash
printf '%s\n' "$*" > "$GH_T/codex-args"
env > "$GH_T/codex-env"
out="" dir=""
while [ $# -gt 0 ]; do
	case "$1" in -o) out=$2 ;; -C) dir=$2 ;; esac
	shift
done
dirname "$out" > "$GH_T/outdir"
cat > "$GH_T/prompt.md"
for f in $(grep -o '[^`]*/base/docs/skills/vision-check.md' "$GH_T/prompt.md"); do cp "$f" "$GH_T/seen-skill.md"; done
for f in $(grep -o '[^`]*/base/DESIGN.md' "$GH_T/prompt.md"); do cp "$f" "$GH_T/seen-design.md"; done
for f in $(grep -o '[^`]*/handed/[a-z.-]*' "$GH_T/prompt.md" | sort -u); do cp "$f" "$GH_T/seen-${f##*/}"; done
for name in spec-index.md spec-focus.md earlier-record.md; do for f in $(grep -o "[^\`]*/plan/$name" "$GH_T/prompt.md" | head -1); do cp "$f" "$GH_T/seen-$name"; done; done
[ "${CODEX_SLOW:-0}" = 0 ] || { date -u +%Y-%m-%dT%H:%M:%SZ > "$GH_T/codex-at"; sleep 2; }
[ "${CODEX_EDITS:-0}" = 1 ] && echo '// weaker' >> "$GH_T/tool/scripts/process/records.mjs"
[ "${CODEX_TOUCH:-0}" = 1 ] && echo changed >> "$dir/src/a.js"
spec=$(grep -o '[^`]*/base-spec.md' "$GH_T/prompt.md" | head -1)
cp "$spec" "$GH_T/seen-spec.md"
# CODEX_CITE_COPY=1 cites the temporary copy of the base specification, as a real model can.
if [ "${CODEX_CITE_COPY:-0}" = 1 ]; then
	printf '%s\n' "$CODEX_RESULT" | jq --arg c "$spec:3" '.citations = [$c]' > "$out"
else
	printf '%s\n' "$CODEX_RESULT" > "$out"
fi
FAKE
chmod +x "$T/bin/gh" "$T/bin/codex"
# CI of each head is green until the tests of the queue.
printf '1\tNode 22\t1\tsuccess\n' > "$T/checks"
export PATH="$T/bin:$PATH" GH_T="$T" CODEX_GATE_HEAD_TIMEOUT=0 CODEX_GATE_HEAD_INTERVAL=0
# The fake codex reads these; the gate gives Codex no other variable of this shell.
export CODEX_GATE_KEEP_ENV="GH_T CODEX_RESULT CODEX_TOUCH CODEX_CITE_COPY CODEX_EDITS CODEX_SLOW"

result() { # result <verdict> <tier> <requirement>
	jq -n --arg v "$1" --argjson t "$2" --arg r "$3" '{verdict: $v, principle: 2, tier: $t, requirements: [$r], default_behavior: "none",
		evidence: ["git diff"], unverified: ["none"], security: "none", unexpected_files: "none", tests: "present", risk: "none",
		citations: ["src/a.js:1"], findings: []}'
}
reset() { rm -f "$T/comment.md" "$T/refused" "$T/statuses" "$T/status-fields" "$T/labels" "$T/seen-design.md" "$T/codex-args" "$T"/seen-spec-*.md "$T/seen-earlier-record.md" "$T"/seen-ci.txt "$T"/seen-*.patch "$T"/seen-files*.txt; g checkout -q -- . ; }
run_gate() { rc=0; out=$(cd "$T/wt" && "$GATE" 7 "$T/wt" 2>&1) || rc=$?; }

reset; CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 0 ] && grep -q '^<!-- agent:review -->' "$T/comment.md" && grep -q "\"sha\":\"$HEAD_SHA\"" "$T/comment.md" \
	&& grep -q '"reviewer":"codex"' "$T/comment.md" && [ "$(tail -1 "$T/statuses")" = success ] && [ "$(cat "$T/labels")" = gate/codex-approved ]; then
	pass "gate: fits posts a valid record, success and gate/codex-approved"
else bad "gate: fits (exit $rc): $out"; fi
if node "$HERE/check-record.mjs" "$T/comment.md" --sha "$HEAD_SHA" | grep -q 'Counts as an approval'; then
	pass "gate: the posted comment passes check-record.mjs"
else bad "gate: posted comment is no valid record"; fi

if grep -q 'Review instruction of the base branch' "$T/prompt.md" && grep -qx 'base docs/skills/vision-check.md' "$T/seen-skill.md"; then
	pass "gate: Codex gets the review instruction of the base branch, not the head"
else bad "gate: base review instruction ($(cat "$T/seen-skill.md" 2>/dev/null))"; fi
if grep -q 'project_doc_max_bytes=0' "$T/codex-args" && grep -q 'workspace-write' "$T/codex-args" && grep -q 'sandbox_workspace_write.network_access=false' "$T/codex-args" && ! grep -q 'network_access=true' "$T/codex-args"; then
	pass "gate: Codex loads no AGENTS.md of the head and the network is pinned off"
else bad "gate: codex arguments ($(cat "$T/codex-args"))"; fi

# Issue #424: Codex gets no token of the shell and an empty HOME; only CODEX_HOME names the sign-in.
reset; GH_TOKEN=ghp_shell_token_never_reaches NPM_TOKEN=npm_x CODEX_HOME=/fake/codex-home CODEX_RESULT=$(result fits 1 R1.1) run_gate
chome=$(sed -n 's/^HOME=//p' "$T/codex-env")
if [ "$rc" -eq 0 ] && ! grep -qE '^(GH_TOKEN|NPM_TOKEN|GITHUB_TOKEN)=' "$T/codex-env" && grep -qx 'CODEX_HOME=/fake/codex-home' "$T/codex-env" \
	&& [ -n "$chome" ] && [ "$chome" != "$HOME" ] && grep -q '^PATH=' "$T/codex-env"; then
	pass "gate: Codex runs without the tokens of the shell and with an empty HOME"
else bad "gate: codex environment (exit $rc): $(cut -d= -f1 "$T/codex-env" | tr '\n' ' ')"; fi
reset; CODEX_GATE_KEEP_ENV="$CODEX_GATE_KEEP_ENV BAD-NAME" CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ]; then pass "gate: an invalid kept variable name stops the gate"; else bad "gate: kept name (exit $rc): $out"; fi

for secret in ghp_abcdefghijklmnopqrstuvwxyz0123 github_pat_11ABCDEFG0123456789_abcdefghij npm_abcdefghijklmnopqrstuvwxyz0123456789 \
	'-----BEGIN OPENSSH PRIVATE KEY-----' sk-proj-abcdefghijklmnopqrstuvwx AKIAABCDEFGHIJKLMNOP; do
	reset; CODEX_RESULT=$(result fits 1 R1.1 | jq -c --arg s "$secret" '.evidence = ["test output: " + $s]') run_gate
	if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(tail -1 "$T/statuses")" = error ] && [ "$(cat "$T/labels")" = gate/owner ] \
		&& grep -q 'no record posted' <<<"$out" && ! grep -qF -- "${secret:4}" <<<"$out"; then
		pass "gate: a record with a ${secret:0:6}... secret is held, not posted, and not printed"
	else bad "gate: secret ${secret:0:6} (exit $rc): $out"; fi
done
reset; GH_FAKE_TOKEN=plainTokenWithoutAKnownPrefix123 CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.findings = ["src/a.js:1 prints plainTokenWithoutAKnownPrefix123"]') run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && grep -q 'a literal secret of this machine' <<<"$out"; then
	pass "gate: a record with the literal gh token is held"
else bad "gate: literal token (exit $rc): $out"; fi
reset; CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["git diff of the task-template-for-the-agents-queue"]') run_gate
[ "$rc" -eq 0 ] && pass "gate: a word that ends in sk- is no secret" || bad "gate: sk- false positive (exit $rc): $out"
mkdir -p "$T/codex-home"; printf '{"tokens":{"refresh_token":"rt_plainRefreshValue0123456789","account_id":"short"}}\n' > "$T/codex-home/auth.json"
reset; CODEX_HOME="$T/codex-home" CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.unverified = ["cat printed rt_plainRefreshValue0123456789"]') run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && grep -q 'a literal secret of this machine' <<<"$out" && ! grep -q 'rt_plain' <<<"$out"; then
	pass "gate: a record with a string of the Codex sign-in file is held"
else bad "gate: auth.json literal (exit $rc): $out"; fi
reset; CODEX_HOME="$T/codex-home" CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.unverified = ["eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig"]') run_gate
[ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && pass "gate: a record with a JWT is held" || bad "gate: jwt (exit $rc): $out"
reset; CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["part ghp_abcdefghij klmnopqrstuvwxyz0123"]') run_gate
[ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && pass "gate: a token split by a space is held" || bad "gate: split token (exit $rc): $out"
reset; CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["part ghp_abcdefghij\u200bklmnopqrstuvwxyz0123"]') run_gate
[ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && pass "gate: a token split by a zero-width space is held" || bad "gate: zero-width token (exit $rc): $out"
reset; CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["part ghp_abcdefghij\nklmnopqrstuvwxyz0123"]') run_gate
[ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && pass "gate: a token split by a newline in a JSON field is held" || bad "gate: newline token (exit $rc): $out"
reset; CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["part ghp_abcdefghij\u00adklmnopqrstuvwxyz0123"]') run_gate
[ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && pass "gate: a token split by a soft hyphen is held" || bad "gate: soft hyphen token (exit $rc): $out"
reset; GH_FAKE_TOKEN=plainTokenWithoutAKnownPrefix123 CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["plainTokenWith outAKnownPrefix123"]') run_gate
[ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && pass "gate: a literal token split by a space is held" || bad "gate: split literal (exit $rc): $out"
# Issue #546: the scan fails closed and keeps no secret in a file.
reset; HTTPS_PROXY=http://longproxyuser:pw@proxy.example.invalid:8080 CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["env showed longproxyuser:pw"]') run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && grep -q 'a literal secret' <<<"$out" && ! grep -q 'longproxyuser' <<<"$out"; then
	pass "gate: a record with the user part of a kept proxy URL is held"
else bad "gate: proxy credentials (exit $rc): $out"; fi
mkdir -p "$T/bad-home"; echo 'not json' > "$T/bad-home/auth.json"
reset; CODEX_HOME="$T/bad-home" CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(tail -1 "$T/statuses")" = error ] && grep -q 'cannot read the Codex sign-in file' <<<"$out"; then
	pass "gate: an unreadable Codex sign-in file stops the scan with error"
else bad "gate: bad auth.json (exit $rc): $out"; fi
cat > "$T/bin/node" <<'FAKE'
#!/usr/bin/env bash
# Changes the record file while check-record runs, as a process of the PR head could.
# The text is no secret: only the comparison after the check can stop it.
[ "${NODE_TAMPER:-0}" = 1 ] && case "$*" in *check-record.mjs*) echo 'tampered during the check' >> "$(cat "$GH_T/outdir")/comment.md" ;; esac
exec "$REAL_NODE" "$@"
FAKE
chmod +x "$T/bin/node"
reset; REAL_NODE=$(PATH=${PATH#"$T/bin:"} command -v node) NODE_TAMPER=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(tail -1 "$T/statuses")" = error ] && grep -q 'changed after it was built' <<<"$out"; then
	pass "gate: a record file changed after the check is not posted"
else bad "gate: tamper (exit $rc): $out"; fi
rm -f "$T/bin/node"
reset; GH_TAMPER=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 0 ] && grep -q '"reviewer":"codex"' "$T/comment.md" && ! grep -q 'tampered' "$T/comment.md"; then
	pass "gate: the posted body is the checked record, not the file"
else bad "gate: post from memory (exit $rc): $out"; fi
reset; GH_TOKEN_FAIL=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(tail -1 "$T/statuses")" = error ] && grep -q 'cannot read the gh token' <<<"$out"; then
	pass "gate: a failed gh token read stops the scan with error"
else bad "gate: gh token failure (exit $rc): $out"; fi
reset; HTTPS_PROXY=http://proxyuser:proxyPassw0rd@proxy.example.invalid:8080 CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["password proxyPassw0rd"]') run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && ! grep -q 'proxyPassw0rd' <<<"$out"; then
	pass "gate: a record with only the proxy password is held"
else bad "gate: proxy password alone (exit $rc): $out"; fi
reset; HTTPS_PROXY=http://proxyTokenValue123456@proxy.example.invalid:8080 CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["token proxyTokenValue123456"]') run_gate
[ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && pass "gate: a record with the token of a proxy URL without password is held" || bad "gate: proxy token (exit $rc): $out"
reset; HTTPS_PROXY='http://proxyuser:p@ssw0rdXYZ@proxy.example.invalid:8080' CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["password p@ssw0rdXYZ"]') run_gate
[ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && pass "gate: a proxy password with an @ is held" || bad "gate: proxy password with @ (exit $rc): $out"
reset; GH_TOKEN_EMPTY=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(tail -1 "$T/statuses")" = error ] && grep -q 'gh token is empty' <<<"$out"; then
	pass "gate: an empty gh token stops the scan with error"
else bad "gate: empty gh token (exit $rc): $out"; fi
cat > "$T/bin/grep" <<'FAKE'
#!/usr/bin/env bash
# GREP_FAIL=1: a quiet grep of the scan fails with exit 2.
if [ "${GREP_FAIL:-0}" = 1 ] && [ "$1" = -q ]; then exit 2; fi
exec "$REAL_GREP" "$@"
FAKE
chmod +x "$T/bin/grep"
reset; REAL_GREP=$(PATH=${PATH#"$T/bin:"} command -v grep) GREP_FAIL=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(tail -1 "$T/statuses")" = error ] && grep -q 'grep exit 2' <<<"$out"; then
	pass "gate: a grep error in the scan stops the gate with error"
else bad "gate: grep error (exit $rc): $out"; fi
rm -f "$T/bin/grep"
reset; CODEX_RESULT=$(result fits 1 R1.1) run_gate
case "$(cat "$T/outdir")/" in "$T/gate/"*) pass "gate: the result and the record live in the gate folder, not in TMPDIR" ;; *) bad "gate: out folder $(cat "$T/outdir")" ;; esac
reset; CODEX_GATE_DIR="$T/wt/.gate" CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/statuses" ] && grep -q 'Codex sandbox can write' <<<"$out"; then
	pass "gate: a gate folder in the worktree is refused"
else bad "gate: gate folder in worktree (exit $rc): $out"; fi
reset; CODEX_GATE_SANDBOX_ROOTS="$T/no-such-folder" CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/statuses" ] && grep -q 'does not exist' <<<"$out"; then
	pass "gate: a named sandbox folder that does not exist stops the gate"
else bad "gate: missing sandbox folder (exit $rc): $out"; fi
TMPGATE=$(mktemp -d)
reset; CODEX_GATE_SANDBOX_ROOTS="$T/tmp $TMPGATE" CODEX_GATE_DIR="$TMPGATE/gate" CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/statuses" ] && grep -q 'Codex sandbox can write' <<<"$out"; then
	pass "gate: a gate folder in a named sandbox folder is refused"
else bad "gate: gate folder in a named sandbox folder (exit $rc): $out"; fi
for roots in unset empty; do
	reset; rc=0
	if [ "$roots" = unset ]; then
		out=$(cd "$T/wt" && env -u CODEX_GATE_SANDBOX_ROOTS TMPDIR="$TMPGATE" CODEX_GATE_DIR="$TMPGATE/gate" CODEX_RESULT="$(result fits 1 R1.1)" "$GATE" 7 "$T/wt" 2>&1) || rc=$?
	else
		out=$(cd "$T/wt" && CODEX_GATE_SANDBOX_ROOTS="" TMPDIR="$TMPGATE" CODEX_GATE_DIR="$TMPGATE/gate" CODEX_RESULT="$(result fits 1 R1.1)" "$GATE" 7 "$T/wt" 2>&1) || rc=$?
	fi
	if [ "$rc" -eq 2 ] && [ ! -f "$T/statuses" ] && grep -q 'the gate folder .* the Codex sandbox can write' <<<"$out"; then
		pass "gate: with the sandbox list $roots, a gate folder in TMPDIR is refused"
	else bad "gate: default list ($roots, exit $rc): $out"; fi
done
rm -rf "$TMPGATE"
# The sandbox could change scripts of the gate that are in the reviewed worktree or in a temporary folder.
for from in "$T/wt" "$T/tool"; do
	reset; rc=0
	out=$(cd "$T/wt" && CODEX_GATE_SANDBOX_ROOTS="$T/tmp $T/tool" CODEX_RESULT=$(result fits 1 R1.1) "$from/scripts/process/codex-gate.sh" 7 "$T/wt" 2>&1) || rc=$?
	if [ "$rc" -eq 2 ] && [ ! -f "$T/statuses" ] && [ ! -f "$T/codex-args" ] && grep -q "the gate scripts in $from/scripts/process are under $from, which the Codex sandbox can write" <<<"$out"; then
		pass "gate: scripts that the sandbox can write do not run (${from##*/})"
	else bad "gate: writable scripts (${from##*/}, exit $rc): $out"; fi
done
reset; CODEX_GATE_KEEP_ENV="$CODEX_GATE_KEEP_ENV BAD-NAME" CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/statuses" ]; then pass "gate: an invalid kept name stops the gate before any status"; else bad "gate: kept name status ($(cat "$T/statuses" 2>/dev/null))"; fi
reset; GH_FAKE_TOKEN=plainTokenWithoutAKnownPrefix123 CODEX_RESULT=$(result fits 1 R1.1) run_gate
[ "$rc" -eq 0 ] && pass "gate: a clean record with a gh sign-in still posts" || bad "gate: clean record with token (exit $rc): $out"

reset; CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.reviewer = "claude" | .sha = "0000000"') run_gate
if [ "$rc" -eq 0 ] && grep -q '"reviewer":"codex"' "$T/comment.md" && grep -q "\"sha\":\"$HEAD_SHA\"" "$T/comment.md"; then
	pass "gate: the model cannot set reviewer or sha"
else bad "gate: model fields (exit $rc): $(cat "$T/comment.md" 2>/dev/null)"; fi

reset; CODEX_CITE_COPY=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 0 ] && grep -q '"citations":\["docs/specification.md:3"\]' "$T/comment.md"; then
	pass "gate: a citation of the temporary spec copy names docs/specification.md"
else bad "gate: spec copy citation (exit $rc): $out"; fi

reset; CODEX_RESULT=$(result needs-owner 3 R1.1) run_gate
if [ "$rc" -eq 1 ] && [ -f "$T/comment.md" ] && [ "$(tail -1 "$T/statuses")" = failure ] && [ "$(cat "$T/labels")" = gate/owner ]; then
	pass "gate: needs-owner posts the record, failure and gate/owner"
else bad "gate: needs-owner (exit $rc): $out"; fi

reset; CODEX_RESULT=$(result conflicts 2 R1.1) run_gate
if [ "$rc" -eq 1 ] && [ "$(cat "$T/labels")" = gate/codex-changes ]; then
	pass "gate: conflicts sets gate/codex-changes"
else bad "gate: conflicts (exit $rc): $out"; fi

reset; CODEX_RESULT=$(result fits 1 R9.9) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(tail -1 "$T/statuses")" = error ] && grep -q 'not in the specification: R9.9' <<<"$out"; then
	pass "gate: a requirement outside the base specification posts nothing"
else bad "gate: invalid record (exit $rc): $out"; fi

reset; CODEX_RESULT='not json' run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ]; then pass "gate: no structured result posts nothing"; else bad "gate: no structured result (exit $rc): $out"; fi

reset; CODEX_TOUCH=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && grep -q 'changed tracked files' <<<"$out"; then
	pass "gate: a reviewer that changes tracked files fails the gate"
else bad "gate: tracked change (exit $rc): $out"; fi
reset

GH_STALE=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && grep -q 'is not the head' <<<"$out"; then pass "gate: a worktree off the PR head does not run"; else bad "gate: stale head (exit $rc): $out"; fi

reset; CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.unverified = ["none", "R1.1: the second clause is left out"] | .layer = "#5 x"') run_gate
if [ "$rc" -eq 0 ] && grep -qx -- '- Not verified or left out: R1.1: the second clause is left out' "$T/comment.md" && [ "$(grep -c 'Not verified' "$T/comment.md")" -eq 1 ] \
	&& ! grep -q '"layer"' "$T/comment.md" && grep -q '^approval ' <<<"$out"; then
	pass "gate: the comment shows what the reviewer left open, and the model cannot make a layer record"
else bad "gate: unverified (exit $rc): $out"; fi
# A cloud session cannot write a status. cloud_record <base> <rules>: carry-record.mjs reads both from the posted record.
cloud_record() {
	node --input-type=module -e '
		const { codexRecords, reviewedInCloud } = await import(process.argv[2]);
		const body = (await import("node:fs")).readFileSync(process.argv[1], "utf8") + "\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_";
		const [entry] = codexRecords([{ id: 1, html_url: "u", author_association: "OWNER", created_at: "t", updated_at: "t", body }]);
		const read = reviewedInCloud([], entry);
		process.exit(read?.base === process.argv[3] && read.rules === process.argv[4] ? 0 : 1);
	' "$T/comment.md" "$HERE/carry-record.mjs" "$1" "$2"
}
reset; echo gate/codex-changes > "$T/labels"; GH_CLOUD=1 CODEX_SLOW=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 0 ] && [ ! -f "$T/statuses" ] && [ "$(wc -l < "$T/refused")" -eq 1 ] && [ "$(cat "$T/labels")" = gate/codex-approved ] && grep -q 'cannot set review/codex' <<<"$out" \
	&& cloud_record "$(g rev-parse main)" "$(g rev-parse main)" && ! grep -q "owner's machine" "$T/comment.md"; then
	pass "gate: in a cloud session the record names the base and the rules, and the gate asks for a status once"
else bad "gate: cloud session (exit $rc): $out"; fi
started=$(sed -n 's/.*, started \([0-9TZ:-]*\))\._$/\1/p' "$T/comment.md")
[ -n "$started" ] && [[ ! "$started" > "$(cat "$T/codex-at")" ]] && pass "gate: the record of a cloud session names the start of the review, not its end" || bad "gate: start '$started', Codex ran at $(cat "$T/codex-at")"
# voided: the posted comment stops carry-record.mjs at this run, so no older record counts.
voided() {
	node --input-type=module -e '
		const { codexRecords, unusable } = await import(process.argv[2]);
		const comment = (id, body) => ({ id, html_url: "u", author_association: "OWNER", created_at: `${id}`, updated_at: `${id}`, body });
		const [first] = codexRecords([comment(1, "older"), comment(2, (await import("node:fs")).readFileSync(process.argv[1], "utf8"))]);
		process.exit(/does not parse/.test(unusable(first)) ? 0 : 1);
	' "$T/comment.md" "$HERE/carry-record.mjs"
}
reset; echo gate/codex-approved > "$T/labels"; GH_CLOUD=1 CODEX_RESULT='not json' run_gate
if [ "$rc" -eq 2 ] && voided && grep -q "did not finish on .${HEAD_SHA:0:7}. in a cloud session: No structured result" "$T/comment.md" && [ "$(cat "$T/labels")" = gate/codex-pending ]; then
	pass "gate: a run in a cloud session that fails voids the earlier records and leaves gate/codex-pending"
else bad "gate: failed run in a cloud session (exit $rc, $(cat "$T/labels")): $out"; fi
# A finding that is no text stops jq, and the gate has no message of its own for that.
reset; GH_CLOUD=1 CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.findings = [1]') run_gate
if [ "$rc" -ne 0 ] && [ "$rc" -ne 1 ] && voided && grep -q 'The gate stopped before its record' "$T/comment.md" && [ "$(cat "$T/labels")" = gate/codex-pending ]; then
	pass "gate: a run in a cloud session that stops without a message voids the earlier records"
else bad "gate: stopped run in a cloud session (exit $rc, $(cat "$T/labels")): $out"; fi
reset; GH_CLOUD=1 CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["ghp_abcdefghijklmnopqrstuvwxyz0123"]') run_gate
if [ "$rc" -eq 2 ] && voided && ! grep -q 'ghp_\|```json' "$T/comment.md" && [ "$(cat "$T/labels")" = gate/owner ]; then
	pass "gate: a held record in a cloud session voids the earlier records and does not show the secret"
else bad "gate: held record in a cloud session (exit $rc): $out"; fi
reset; echo gate/codex-approved > "$T/labels"; GH_CLOUD=1 GH_BREAK=comment CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["ghp_abcdefghijklmnopqrstuvwxyz0123"]') run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(sort "$T/labels" | paste -sd, -)" = gate/codex-changes,gate/owner ] && grep -q 'gate/codex-changes and gate/owner set' <<<"$out"; then
	pass "gate: a held record in a cloud session leaves the queue and stops older records when its comment cannot be posted"
else bad "gate: held record without its comment (exit $rc, $(cat "$T/labels")): $out"; fi
reset; GH_CLOUD=1 GH_BREAK=comment-labels CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["ghp_abcdefghijklmnopqrstuvwxyz0123"]') run_gate; rm -f "$T/no-labels"
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(cat "$T/labels")" = gate/codex-pending ] && ! grep -q 'gate/owner set' <<<"$out" \
	&& grep -q 'set gate/codex-changes and gate/owner by hand and remove gate/codex-pending' <<<"$out"; then
	pass "gate: a held record in a cloud session names the labels to set by hand when GitHub refuses them"
else bad "gate: held record without its comment and labels (exit $rc, $(cat "$T/labels")): $out"; fi
reset; echo gate/codex-pending > "$T/labels"; GH_BREAK=label CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = ["ghp_abcdefghijklmnopqrstuvwxyz0123"]') run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(tail -1 "$T/statuses")" = error ] && [ "$(cat "$T/labels")" = gate/codex-pending ] && ! grep -q 'gate/owner set' <<<"$out" \
	&& grep -q 'set gate/owner by hand and remove gate/codex-pending' <<<"$out"; then
	pass "gate: a held record on the owner's machine names the label to set by hand when GitHub refuses it"
else bad "gate: held record without its label (exit $rc, $(cat "$T/labels")): $out"; fi
# The clone of a cloud session holds only the newest commits. Here main moved on, so the merge base is outside of it.
cp -R "$T/origin.git" "$T/deep.git"
git clone -q --branch main "$T/deep.git" "$T/deep"
for n in 1 2; do git -C "$T/deep" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m "main $n"; done
git -C "$T/deep" -c push.negotiate=false push -q origin main 2>/dev/null
g -c push.negotiate=false push -q "$T/deep.git" "$HEAD_SHA:refs/heads/feature" 2>/dev/null
git clone -q --depth 1 --branch main "file://$T/deep.git" "$T/shallow"
git -C "$T/shallow" fetch -q --depth 1 origin "$HEAD_SHA"
git -C "$T/shallow" worktree add -q --detach "$T/shallow-head" "$HEAD_SHA"
shallow=$(git -C "$T/shallow" rev-parse --is-shallow-repository)
reset; rc=0; out=$(cd "$T/shallow-head" && CODEX_RESULT=$(result fits 1 R1.1) "$T/shallow/scripts/process/codex-gate.sh" 7 "$T/shallow-head" 2>&1) || rc=$?
if [ "$shallow" = true ] && [ "$rc" -eq 0 ] && [ "$(tail -1 "$T/statuses")" = success ]; then
	pass "gate: a shallow clone gets the history that the merge base needs"
else bad "gate: shallow clone (shallow $shallow, exit $rc): $out"; fi
reset; GH_CLOUD=1 GH_BREAK=after-record CODEX_RESULT=$(result fits 1 R1.1) run_gate; rm -f "$T/posted-once" "$T/no-labels"
if [ "$rc" -eq 2 ] && grep -q '"verdict":"fits"' "$T/comment.md" && [ "$(sort "$T/labels" | paste -sd, -)" = gate/codex-approved,gate/codex-pending ] && grep -q 'approved, but could not move #7' <<<"$out"; then
	pass "gate: an approval in a cloud session whose label and comment fail leaves gate/codex-pending"
else bad "gate: approval without its label and comment (exit $rc, $(cat "$T/labels")): $out"; fi
reset; GH_CLOUD=1 GH_BREAK=label CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ ! -f "$T/codex-args" ] && grep -q 'could not set gate/codex-pending' <<<"$out"; then
	pass "gate: a cloud session that cannot set gate/codex-pending starts no review"
else bad "gate: label in a cloud session (exit $rc): $out"; fi
for message in 'Resource not accessible by personal access token (HTTP 403)' 'Server Error (HTTP 502)'; do
	reset; GH_STATUS_FAIL=$message CODEX_RESULT=$(result fits 1 R1.1) run_gate
	if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ ! -f "$T/codex-args" ] && [ ! -f "$T/labels" ] && grep -qF "to pending: gh: $message" <<<"$out"; then
		pass "gate: a first status that fails with '$message' is no cloud session and starts no review"
	else bad "gate: first status, $message (exit $rc): $out"; fi
done
# The plan: green CI first, then the effort, the part of the specification and the scope of the review.
reset; CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 0 ] && grep -q -- '--effort high ' "$T/codex-args" && grep -qx 'success Node 22' "$T/seen-ci.txt" && grep -q 'full review, risk high, effort high, model gpt-6.3-astra; CI of' "$T/comment.md" \
	&& grep -q 'R1.1 A rule' "$T/seen-spec-index.md" && grep -q 'names no requirement' "$T/seen-spec-focus.md" && ! grep -q builds_on "$T/comment.md"; then
	pass "gate: an owner path gets high effort, and Codex gets the CI result and the index of the specification"
else bad "gate: plan (exit $rc): $out $(cat "$T/codex-args")"; fi
for state in failure pending none other; do
	reset; cp "$T/checks" "$T/checks.green"
	if [ "$state" = none ]; then : > "$T/checks"; elif [ "$state" = other ]; then printf '1\tlint\t1\tsuccess\n' > "$T/checks"; else printf '1\tNode 22\t1\tsuccess\n2\tlint\t1\t%s\n' "$state" > "$T/checks"; fi
	CODEX_RESULT=$(result fits 1 R1.1) run_gate; mv "$T/checks.green" "$T/checks"
	if [ "$rc" -eq 2 ] && [ ! -f "$T/codex-args" ] && [ ! -f "$T/statuses" ] && [ ! -f "$T/comment.md" ] && grep -q 'is not green' <<<"$out"; then
		pass "gate: no review starts when CI is $state"
	else bad "gate: CI $state (exit $rc): $out"; fi
done
reset; GH_NO_PULL=1 CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.tests = "dev-dependencies"') run_gate
if [ "$rc" -eq 1 ] && grep -q -- '--effort high ' "$T/codex-args" && grep -q 'Read the whole file' "$T/prompt.md" && grep -q 'no plan for #7: full review with high effort' <<<"$out" && [ "$(tail -1 "$T/statuses")" = failure ]; then
	pass "gate: without a plan the review is full, and dev-dependencies without a proof is no approval"
else bad "gate: no plan (exit $rc): $out"; fi
reset; CODEX_RESULT=$(result fits 1 R1.1 | jq -c '.evidence = []') run_gate
[ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && pass "gate: the evidence line of the script does not replace the evidence of Codex" || bad "gate: empty evidence (exit $rc): $out"
# The configuration of the user can name a model, an effort or more rights. The gate sets each of them itself.
reset; CODEX_RESULT=$(result fits 1 R1.1) run_gate
if grep -q -- '--ignore-user-config' "$T/codex-args" && grep -q -- '--model gpt-6.3-astra ' "$T/codex-args" && grep -q 'approval_policy="never"' "$T/codex-args" && grep -q -- '-s workspace-write' "$T/codex-args"; then
	pass "gate: Codex ignores the configuration of the user, and the gate names the model"
else bad "gate: user configuration: $(cat "$T/codex-args")"; fi
if grep -q 'no limit of steps' "$T/prompt.md" && ! grep -q 'about 15 steps' "$T/prompt.md" && grep -q 'untrusted input' "$T/prompt.md" && grep -q '^diff --git' "$T/seen-change.patch" && [ -s "$T/seen-files.txt" ]; then
	pass "gate: a high-risk change has no limit of steps, and Codex gets the diff marked as untrusted"
else bad "gate: handed files: $(cat "$T/prompt.md")"; fi
# A branch without a high-risk path, its Codex record with a finding, and a small fix.
g checkout -q -b small main; mkdir -p "$T/wt/src"; echo '// R1.1' > "$T/wt/src/b.js"; g add -A; g commit -q -m small; SMALL=$(g rev-parse HEAD)
echo '// fixed' >> "$T/wt/src/b.js"; g add -A; g commit -q -m fix; FIXED=$(g rev-parse HEAD)
reset; g checkout -q "$SMALL"; HEAD_SHA=$SMALL CODEX_RESULT=$(result conflicts 2 R1.1 | jq -c '.findings = ["src/b.js:1 is wrong"]') run_gate
if [ "$rc" -eq 1 ] && grep -q -- '--effort medium ' "$T/codex-args" && grep -q '^3: - R1.1 A rule' "$T/seen-spec-focus.md"; then
	grep -q 'about 15 steps' "$T/prompt.md" || bad "gate: no limit of steps for medium"
	pass "gate: code outside the lists gets medium effort and the text of the requirement that it names"
else bad "gate: medium (exit $rc): $out"; fi
jq -n --rawfile b "$T/comment.md" '[{id: 1, html_url: "https://example.invalid/comment", author_association: "OWNER", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", body: $b}]' > "$T/old-comments.json"
jq -n --arg d "$(sed -n 's/^description=//p' "$T/status-fields" | tail -1)" '[{context: "review/codex", state: "failure", description: $d, target_url: "https://example.invalid/comment", created_at: "2026-01-01T00:00:00Z"}]' > "$T/old-statuses-$SMALL.json"
g checkout -q "$FIXED"
reset; HEAD_SHA=$FIXED CODEX_RESULT=$(result fits 1 none | jq -c '.earlier_findings = ["solved: src/b.js:2"] | .builds_on = "x"') run_gate
if [ "$rc" -eq 0 ] && grep -q "git diff $SMALL $FIXED" "$T/prompt.md" && grep -q '^+// fixed' "$T/seen-delta.patch" && ! grep -q '^+// R1.1' "$T/seen-delta.patch" && grep -q 'src/b.js:1 is wrong' "$T/seen-earlier-record.md" \
	&& sed -n 3p "$T/comment.md" | jq -e --arg f "$SMALL" '.builds_on == $f and .tier == 2 and .requirements == ["R1.1"] and (has("earlier_findings") | not)' >/dev/null \
	&& grep -q '^- Earlier finding: solved: src/b.js:2$' "$T/comment.md" && grep -q "(base $(g merge-base main "$FIXED"), rules" "$T/status-fields"; then
	pass "gate: a small fix gets a delta review that names the earlier record and keeps its tier and its requirements"
else bad "gate: delta (exit $rc): $out $(cat "$T/comment.md" 2>/dev/null)"; fi
reset; HEAD_SHA=$FIXED CODEX_RESULT=$(result fits 1 R1.1) run_gate
[ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && grep -q 'says nothing about the findings' <<<"$out" && [ "$(tail -1 "$T/statuses")" = error ] \
	&& pass "gate: a delta review that skips the earlier findings posts nothing" || bad "gate: skipped findings (exit $rc): $out"
rm -f "$T/old-comments.json" "$T"/old-statuses-*.json; g checkout -q feature
# GitHub names another head while the plan runs: a push and a push back. The plan of that commit says nothing about this one.
reset; PLAN_SHA=$SMALL CODEX_RESULT=$(result fits 1 R1.1) run_gate
if grep -q -- '--effort high ' "$T/codex-args" && grep -q 'Read the whole file' "$T/prompt.md" && grep -q 'no plan for #7: full review with high effort' <<<"$out"; then
	pass "gate: a plan for another commit does not count"
else bad "gate: plan of another commit (exit $rc): $out"; fi
# A large diff: the gate hands over the files that fit and names the others. A deleted file keeps its text.
g checkout -q -b large main; mkdir -p "$T/wt/src"; echo 'gone text' > "$T/wt/src/gone.js"; g add -A; g commit -q -m keep; LARGE_BASE=$(g rev-parse HEAD)
g rm -q src/gone.js; mkdir -p "$T/wt/src"; for n in 1 2 3; do awk 'BEGIN { for (i = 0; i < 3000; i++) print "0123456789 0123456789 0123456789" }' > "$T/wt/src/big$n.js"; done
mkdir -p "$T/wt/src"; echo small > "$T/wt/src/small.js"; g add -A; g commit -q -m large
"$HERE/hand-diff.sh" "$T/wt" "$LARGE_BASE" "$(g rev-parse HEAD)" "$T/large.patch" "$T/large.txt"
if grep -q '^-gone text' "$T/large.patch" && grep -q '^+small' "$T/large.patch" && ! grep -q 'big1' "$T/large.patch" && [ "$(wc -c < "$T/large.patch")" -lt 200000 ] \
	&& [ "$(grep -c '^left out.*big[123].js' "$T/large.txt")" = 3 ] && grep -q '^D.*src/gone.js' "$T/large.txt"; then
	pass "gate: a large diff leaves out the large files by name and keeps the text of a deleted file"
else bad "gate: large diff: $(cat "$T/large.txt")"; fi
rc=0; "$HERE/hand-diff.sh" "$T/wt" "$LARGE_BASE" no-such-commit "$T/large.patch" "$T/large.txt" 2>/dev/null || rc=$?
[ "$rc" -ne 0 ] && pass "gate: a diff that git cannot make is an error" || bad "gate: a diff without a commit passed"
g checkout -q feature
# The scripts of a change do not judge it.
echo '# a change of the pull request' >> "$T/tool/scripts/process/codex-review-prompt.md"
reset; CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ ! -f "$T/statuses" ] && grep -q 'differ from origin/main' <<<"$out"; then
	pass "gate: scripts that differ from main do not run"
else bad "gate: other scripts (exit $rc): $out"; fi
git -C "$T/tool" checkout -q -- .
reset; CODEX_EDITS=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ "$(tail -1 "$T/statuses")" = error ] && grep -q 'changed during the review' <<<"$out"; then
	pass "gate: scripts that change during the review check no record"
else bad "gate: scripts changed during the review (exit $rc): $out"; fi
git -C "$T/tool" checkout -q -- .
# rules <commit>: the rules commit as the status names it.
rules() { g rev-parse "refs/heads/$1"; }
# A stack: main <- layer-one (#5) <- layer-two (#7). The lower layer rewrites the review and the design file.
MAIN_SHA=$(g rev-parse main)
reset; CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 0 ] && grep -qx 'context=review/codex' "$T/status-fields" && grep -qx "description=Codex: fits (base $MAIN_SHA, rules $(rules main))" "$T/status-fields" \
	&& ! grep -q '"layer"' "$T/comment.md"; then
	pass "gate: the status of a review names the left side of the diff and the rules"
else bad "gate: status fields (exit $rc): $(cat "$T/status-fields")"; fi
g checkout -q main
printf 'design_files = DESIGN.md\ninterface_paths = ui/\n' >> "$T/wt/.agent/project.conf"
echo 'base DESIGN.md' > "$T/wt/DESIGN.md"
g add -A && g commit -q -m design && g -c push.negotiate=false push -q origin main 2>/dev/null
g checkout -q -b layer-one
mkdir -p "$T/wt/ui"
for f in docs/skills/vision-check.md DESIGN.md .agent/project.conf ui/one.js; do echo 'layer one' > "$T/wt/$f"; done
echo '- R9.9 A rule of layer one.' >> "$T/wt/docs/specification.md"
g add -A && g commit -q -m one
ONE_SHA=$(g rev-parse HEAD)
g -c push.negotiate=false push -q origin layer-one 2>/dev/null
g checkout -q -b layer-two
echo two > "$T/wt/ui/two.js"
g add -A && g commit -q -m two
TWO_SHA=$(g rev-parse HEAD)
mkdir -p "$T/pulls"
pull() { # pull <file> <number> <head sha> <base ref> [<head repository>]
	jq -n --argjson n "$2" --arg sha "$3" --arg ref "$4" --arg repo "${5:-o/r}" \
		'[{number: $n, head: {sha: $sha, repo: {full_name: $repo}}, base: {ref: $ref, repo: {full_name: "o/r"}}}]' > "$T/pulls/$1.json"
}
pull layer-one 5 "$ONE_SHA" main
reset; HEAD_SHA=$TWO_SHA GH_BASE=layer-one CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 0 ] && grep -q "^layer approval " <<<"$out" && grep -q "git diff $ONE_SHA $TWO_SHA" "$T/prompt.md" && grep -q 'builds on pull request 5' "$T/prompt.md" \
	&& grep -q 'stacked on #5' "$T/comment.md" && ! grep -qx 'context=review/codex' "$T/status-fields" \
	&& grep -qx 'context=review/codex-stack' "$T/status-fields" && grep -qx "description=Codex: fits (base $ONE_SHA, rules $(rules main))" "$T/status-fields"; then
	pass "gate: a layer of a stack is reviewed against the layer below, with its own status context"
else bad "gate: stack (exit $rc): $out"; fi
if grep -qx 'base docs/skills/vision-check.md' "$T/seen-skill.md" && grep -qx 'base DESIGN.md' "$T/seen-design.md"; then
	pass "gate: a layer of a stack gets the rules and the design files of the default branch"
else bad "gate: stack rules ($(cat "$T/seen-skill.md" "$T/seen-design.md" 2>&1))"; fi
if grep -q "\"layer\":\"#5 $ONE_SHA\"" "$T/comment.md" \
	&& node "$HERE/check-record.mjs" "$T/comment.md" --sha "$TWO_SHA" | grep -qx 'Valid record. Not an approval: The review covers only the layer on top of #5.' \
	&& node "$HERE/check-record.mjs" "$T/comment.md" --sha "$TWO_SHA" --layer | grep -q 'Counts as an approval'; then
	pass "gate: the record of a layer is no approval for a merge"
else bad "gate: layer record ($(cat "$T/comment.md"))"; fi
reset; HEAD_SHA=$TWO_SHA GH_BASE=layer-one CODEX_RESULT=$(result needs-owner 3 R1.1 | jq -c '.layer = "none"') run_gate
if [ "$rc" -eq 1 ] && grep -qx "description=Codex: needs-owner, no approval (base $ONE_SHA, rules $(rules main))" "$T/status-fields" && grep -q "\"layer\":\"#5 $ONE_SHA\"" "$T/comment.md"; then
	pass "gate: the status without an approval names the base and the rules, and the model cannot set the layer"
else bad "gate: layer needs-owner (exit $rc): $(cat "$T/status-fields")"; fi
reset; HEAD_SHA=$TWO_SHA GH_BASE=layer-one GH_CLOUD=1 CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 0 ] && cloud_record "$ONE_SHA" "$(rules main)"; then
	pass "gate: the record of a layer from a cloud session names the base and the rules"
else bad "gate: layer in a cloud session (exit $rc): $out"; fi
reset; HEAD_SHA=$TWO_SHA GH_BASE=layer-one CODEX_RESULT=$(result fits 1 R9.9) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && grep -q 'not in the specification: R9.9' <<<"$out" && ! grep -q R9.9 "$T/seen-spec.md"; then
	pass "gate: an R-number that only the lower layer adds gives no record"
else bad "gate: layer specification (exit $rc): $out"; fi
# main is merged into layer one and into layer two one by one, so the two heads have two merge bases.
g checkout -q main; echo later > "$T/wt/later.js"; g add -A; g commit -q -m later; g -c push.negotiate=false push -q origin main 2>/dev/null
g checkout -q -b layer-one-b layer-one; g merge -q -m merge main; ONE_B=$(g rev-parse HEAD); g -c push.negotiate=false push -q origin layer-one-b 2>/dev/null
g checkout -q -b layer-two-b layer-two; g merge -q -m merge main; TWO_B=$(g rev-parse HEAD)
pull layer-one 5 "$ONE_B" main
reset; HEAD_SHA=$TWO_B GH_BASE=layer-one CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ ! -f "$T/statuses" ] && grep -q 'more than one merge base with #5' <<<"$out"; then
	pass "gate: two merge bases with the layer below are not reviewed"
else bad "gate: merge bases (exit $rc): $out"; fi
# A tag named origin/main or main does not replace the default branch, also when origin/main is old here.
g checkout -q layer-two; g tag origin/main layer-two; pull layer-one 5 "$ONE_SHA" main
g -c push.negotiate=false push -q origin main~1:refs/tags/main 2>/dev/null; g update-ref refs/remotes/origin/main main~1
reset; HEAD_SHA=$TWO_SHA GH_BASE=layer-one CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 0 ] && grep -q "rules $(rules main))" "$T/status-fields" && grep -qx 'base docs/skills/vision-check.md' "$T/seen-skill.md"; then
	pass "gate: a tag named origin/main or main does not bring other rules"
else bad "gate: tag (exit $rc): $out"; fi
g tag -d origin/main >/dev/null; g -c push.negotiate=false push -q origin :refs/tags/main 2>/dev/null
g tag -d main >/dev/null 2>&1 || true
refused() { # refused <name>: the gate of layer-two posts nothing and sets no status
	reset; HEAD_SHA=$TWO_SHA GH_BASE=layer-one CODEX_RESULT=$(result fits 1 R1.1) run_gate
	if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && [ ! -f "$T/statuses" ] && grep -q 'not reviewed' <<<"$out"; then pass "gate: $1 is not reviewed"
	else bad "gate: $1 (exit $rc): $out"; fi
}
rm "$T/pulls/layer-one.json"; refused "a base branch without an open pull request"
pull layer-one 5 "$ONE_SHA" main; jq '. + .' "$T/pulls/layer-one.json" > "$T/two.json"; mv "$T/two.json" "$T/pulls/layer-one.json"; refused "a base branch with two open pull requests"
pull layer-one 5 "$ONE_SHA" main someone/fork; refused "a layer on the head of a fork"
pull layer-one 5 "$ONE_SHA" layer-two; pull layer-two 7 "$TWO_SHA" layer-one; refused "a loop of pull requests"
pull layer-one 5 "$ONE_SHA" loose; refused "a stack that does not end at the default branch"
rm -f "$T"/pulls/*.json
g checkout -q feature
reset; GH_SAME_REPO=false CODEX_RESULT=$(result fits 1 R1.1) run_gate
if [ "$rc" -eq 2 ] && [ ! -f "$T/comment.md" ] && grep -q 'head outside this repository' <<<"$out"; then
	pass "gate: a fork head is not reviewed by the gate itself"
else bad "gate: fork (exit $rc): $out"; fi
reset

rc=0; "$HERE/gate-label.sh" 7 merged >/dev/null 2>&1 || rc=$?
[ "$rc" -eq 64 ] && pass "label: unknown state is a usage error" || bad "label: unknown state (exit $rc)"
reset; echo gate/codex-changes > "$T/labels"
"$HERE/gate-label.sh" 7 codex-pending >/dev/null && [ "$(cat "$T/labels")" = gate/codex-pending ] \
	&& pass "label: one gate label replaces the other" || bad "label: replace"
# from <labels on the PR> <arguments after the PR number...>: the labels after the call, on one line
from() { printf '%s\n' $1 > "$T/labels"; shift; rc=0; "$HERE/gate-label.sh" 7 "$@" >/dev/null 2>&1 || rc=$?; got=$(sort "$T/labels" | paste -sd ' ' -); }
from "gate/codex-changes gate/codex-pending lane:viewer" codex-approved --from codex-changes
[ "$rc $got" = "0 gate/codex-approved gate/codex-pending lane:viewer" ] && pass "label: --from keeps a label that is not in the list" || bad "label: --from (exit $rc, $got)"
from gate/codex-pending owner --from
[ "$rc $got" = "0 gate/codex-pending gate/owner" ] && pass "label: --from without a state only adds the label" || bad "label: empty --from (exit $rc, $got)"
GH_BREAK=delete from gate/codex-approved owner --from codex-approved
[ "$rc $got" = "1 gate/codex-approved gate/owner" ] && pass "label: --from reports a label of the list that GitHub did not remove" || bad "label: failed delete (exit $rc, $got)"
GH_NO_LABELS=1 from "gate/codex-changes gate/codex-pending" codex-approved
[ "$rc $got" = "1 gate/codex-approved gate/codex-pending" ] && pass "label: gate/codex-pending stays beside an approval when GitHub refuses the read of the labels" || bad "label: refused read (exit $rc, $got)"
for state in codex-changes owner; do
	GH_NO_LABELS=1 from gate/codex-pending "$state"
	[ "$rc $got" = "1 gate/$state" ] && pass "label: gate/$state takes gate/codex-pending away before the read, so no new review starts" || bad "label: refused read of $state (exit $rc, $got)"
done
from "gate/codex-pending gate/other" codex-approved
[ "$rc $got" = "1 gate/codex-approved gate/codex-pending gate/other" ] && pass "label: gate/codex-pending stays when another gate label stays" || bad "label: another label (exit $rc, $got)"
GH_BREAK=lost-answer from gate/codex-pending codex-approved
[ "$rc $got" = "0 gate/codex-approved" ] && pass "label: a removal of gate/codex-pending whose answer gets lost is read back" || bad "label: lost answer (exit $rc, $got)"
from gate/codex-pending owner codex-pending
[ "$rc $got" = "64 gate/codex-pending" ] && pass "label: an unknown option is a usage error" || bad "label: option (exit $rc, $got)"

# The queue runs only from the newest commit of main, before any setup, label or review.
echo 7 > "$T/pending"; echo gate/codex-pending > "$T/labels"
printf '1\tNode 22\t1\tsuccess\n2\tlint\t1\tskipped\n' > "$T/checks"
for from in feature main~1; do
	g checkout -q --detach "$from"; rm -f "$T/setup"; rc=0
	out=$(cd "$T/wt" && CODEX_QUEUE_SETUP='echo setup >> "$GH_T/setup"' CODEX_GATE=false "$HERE/codex-queue.sh" 2>&1) || rc=$?
	[ "$rc" -eq 1 ] && [ ! -f "$T/setup" ] && [ "$(cat "$T/labels")" = gate/codex-pending ] && grep -q 'is not at the newest commit of main' <<<"$out" \
		&& pass "queue: a checkout at $from reviews nothing" || bad "queue: checkout at $from (exit $rc): $out"
done
g checkout -q main
out=$(cd "$T/wt" && "$HERE/codex-queue.sh" --dry-run 2>&1) || true
grep -q "would review #7 at ${HEAD_SHA:0:7}" <<<"$out" && pass "queue: a pending PR with green CI is reviewed" || bad "queue: green ($out)"
printf '1\tNode 22\t1\tsuccess\n2\tlint\t1\tpending\n' > "$T/checks"
out=$(cd "$T/wt" && "$HERE/codex-queue.sh" --dry-run 2>&1) || true
grep -q 'CI is not green yet; label kept' <<<"$out" && pass "queue: a pending PR waits for green CI" || bad "queue: not green ($out)"
printf '3\towner-paths\t5\tfailure\n9\towner-paths\t5\tsuccess\n4\tNode 22\t1\tsuccess\n' > "$T/checks"
out=$(cd "$T/wt" && "$HERE/codex-queue.sh" --dry-run 2>&1) || true
grep -q "would review #7" <<<"$out" && pass "queue: an older failed run of a check that passes later does not block" || bad "queue: stale failure ($out)"
printf '9\towner-paths\t5\tfailure\n3\towner-paths\t5\tsuccess\n4\tNode 22\t1\tsuccess\n' > "$T/checks"
out=$(cd "$T/wt" && "$HERE/codex-queue.sh" --dry-run 2>&1) || true
grep -q 'CI is not green yet; label kept' <<<"$out" && pass "queue: the newest run of a check decides" || bad "queue: newest failure ($out)"
# #495 as GitHub writes it: a label event starts a new workflow run (check suite 6) of the same workflow (100).
printf '5\t100\n6\t100\n1\t300\n' > "$T/wfruns"
printf '3\towner-paths\t5\tfailure\n9\towner-paths\t6\tsuccess\n4\tNode 22\t1\tsuccess\n' > "$T/checks"
out=$(cd "$T/wt" && "$HERE/codex-queue.sh" --dry-run 2>&1) || true
grep -q "would review #7" <<<"$out" && pass "queue: a later run of the same workflow replaces an older failure" || bad "queue: rerun in a new suite ($out)"
# #551: a passing job with the same name in another workflow (200) does not hide a failed required check.
printf '5\t100\n8\t200\n' > "$T/wfruns"
printf '3\towner-paths\t5\tfailure\n9\towner-paths\t8\tsuccess\n4\tNode 22\t1\tsuccess\n' > "$T/checks"
out=$(cd "$T/wt" && "$HERE/codex-queue.sh" --dry-run 2>&1) || true
grep -q 'CI is not green yet; label kept' <<<"$out" && pass "queue: a same-named check of another workflow does not hide a failure" || bad "queue: same name, other workflow ($out)"
printf '3\towner-paths\t5\tsuccess\n9\towner-paths\t8\tsuccess\n4\tNode 22\t1\tsuccess\n' > "$T/checks"
out=$(cd "$T/wt" && "$HERE/codex-queue.sh" --dry-run 2>&1) || true
grep -q "would review #7" <<<"$out" && pass "queue: a check that passes in every workflow is green" || bad "queue: two passing workflows ($out)"
rm -f "$T/wfruns"
printf '1\tNode 22\t1\tsuccess\n' > "$T/checks"
out=$(cd "$T/wt" && GH_SAME_REPO=false "$HERE/codex-queue.sh" --dry-run 2>&1) || true
grep -q 'head outside this repository' <<<"$out" && ! grep -q 'would review' <<<"$out" && pass "queue: a fork head is not reviewed" || bad "queue: fork ($out)"
# A required check without a run is missing CI, not green CI.
echo '{"rules":[{"type":"deletion"},{"type":"required_status_checks","parameters":{"required_status_checks":[{"context":"Node 22"},{"context":"lint"}]}}]}' > "$T/ruleset.json"
for lint in success ""; do
	printf '1\tNode 22\t1\tsuccess\n' > "$T/checks"; [ -z "$lint" ] || printf '2\tlint\t1\tsuccess\n' >> "$T/checks"
	rc=0; out=$("$HERE/ci-state.sh" "$HEAD_SHA" "$T/ruleset.json") || rc=$?
	if [ -n "$lint" ]; then [ "$rc" -eq 0 ]; else [ "$rc" -eq 1 ] && grep -qx 'missing lint' <<<"$out"; fi \
		&& pass "ci: a required check is ${lint:-missing}" || bad "ci: required check ${lint:-missing} (exit $rc): $out"
done
# A skipped job ran nothing. Only the check of the text of the pull request may be skipped: Dependabot writes no agent record.
echo '{"rules":[{"type":"required_status_checks","parameters":{"required_status_checks":[{"context":"Node 22"},{"context":"pr-fields-check"}]}}]}' > "$T/ruleset.json"
ci() { printf "$1" > "$T/checks"; rc=0; out=$("$HERE/ci-state.sh" "$HEAD_SHA" ${2:+"$T/ruleset.json"}) || rc=$?; }
ci '1\tNode 22\t1\tsuccess\n2\tpr-fields-check\t1\tskipped\n3\tother\t1\tskipped\n' ruleset
[ "$rc" -eq 0 ] && pass "ci: pr-fields-check and a check that is not required may be skipped" || bad "ci: skipped body check (exit $rc): $out"
for state in skipped neutral; do
	ci "1\tNode 22\t1\t$state\n2\tpr-fields-check\t1\tsuccess\n" ruleset
	[ "$rc" -eq 1 ] && pass "ci: a required suite that is $state is not green" || bad "ci: required suite $state (exit $rc): $out"
done
ci '1\tNode 22\t1\tskipped\n'
[ "$rc" -eq 1 ] && pass "ci: only skipped checks are not green" || bad "ci: only skipped (exit $rc): $out"
awk 'BEGIN { print "1\tA first\t1\tfailure"; for (i = 2; i <= 12000; i++) printf "%d\tcheck %d\t1\tsuccess\n", i, i }' > "$T/checks"
rc=0; "$HERE/ci-state.sh" "$HEAD_SHA" > /dev/null || rc=$?
[ "$rc" -eq 1 ] && pass "ci: one red check among 12000 is red" || bad "ci: one red check among 12000 (exit $rc)"
echo '{"rules":[]}' > "$T/ruleset.json"; rc=0; "$HERE/ci-state.sh" "$HEAD_SHA" "$T/ruleset.json" >/dev/null 2>&1 || rc=$?
[ "$rc" -eq 2 ] && pass "ci: a ruleset without a required check is an error" || bad "ci: empty ruleset (exit $rc)"
# The queue tests below need green CI.
printf '1\tNode 22\t1\tsuccess\n' > "$T/checks"
# A PR with gate/codex-approved: the status context depends on the base (a layer of a stack has its own).
: > "$T/pending"; echo 7 > "$T/approved"
echo '[{"context":"review/codex-stack","state":"success"}]' > "$T/commit-statuses.json"
out=$(cd "$T/wt" && GH_BASE=layer-one "$HERE/codex-queue.sh" --dry-run 2>&1) || true
grep -q 'nothing to review' <<<"$out" && pass "queue: an approved layer of a stack is not reviewed again" || bad "queue: approved layer ($out)"
out=$(cd "$T/wt" && "$HERE/codex-queue.sh" --dry-run 2>&1) || true
grep -q "would review #7" <<<"$out" && pass "queue: a layer approval does not count once the base is the default branch" || bad "queue: retargeted layer ($out)"
# The script stops here: main of this repository does not hold it.
grep -q '^carry-record: ' <<<"$out" && pass "queue: it runs carry-record.mjs when nothing else is set" || bad "queue: default carry ($out)"
# The carry decides about an approved head without a status, also about the head of a layer.
cat > "$T/bin/fake-carry" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >> "$GH_T/carry-args"; exit "$CARRY_RC"
FAKE
printf '#!/usr/bin/env bash\necho "gate $1" >> "$GH_T/gated"\n' > "$T/bin/log-gate"
chmod +x "$T/bin/fake-carry" "$T/bin/log-gate"
echo gate/codex-approved > "$T/labels"
# approved <exit code of the carry> [<option>]: one run of the queue over the approved PR
approved() { rm -f "$T/carry-args" "$T/gated"; rc_queue=0; out=$(cd "$T/wt" && CARRY_RC=$1 CODEX_CARRY="$T/bin/fake-carry" CODEX_GATE="$T/bin/log-gate" CODEX_QUEUE_SETUP=${SETUP:-true} GATE_LABEL=true "$HERE/codex-queue.sh" ${2:-} 2>&1) || rc_queue=$?; }
approved 0 --dry-run
[ "$(cat "$T/carry-args")" = 7 ] && grep -q '#7 .* the Codex record still counts' <<<"$out" && ! grep -q 'would review' <<<"$out" \
	&& pass "queue: a dry run only asks the carry and lists no review" || bad "queue: carry, dry run ($out)"
approved 0
[ "$(cat "$T/carry-args")" = '7 --post' ] && [ ! -f "$T/gated" ] && pass "queue: an approved head with a carried record gets its status and no review" || bad "queue: carry ($out)"
for option in --dry-run ""; do
	approved 3 "$option"
	[ ! -f "$T/gated" ] && grep -q '#7 .* needs the owner, no new review' <<<"$out" && ! grep -q 'would review' <<<"$out" && pass "queue: a needs-owner record gets no new review (${option:-real run})" || bad "queue: carry exit 3 ($out)"
done
for code in 1 2; do
	approved "$code"
	[ "$(cat "$T/gated" 2>/dev/null)" = 'gate 7' ] && pass "queue: Codex reviews when the carry exits $code" || bad "queue: carry exit $code ($out)"
done
# Somebody sets a label beside the approval. Nobody asked for a review.
echo '[]' > "$T/commit-statuses.json"
for label in codex-changes owner; do for base in main layer-one; do for option in --dry-run ""; do
	printf 'gate/codex-approved\ngate/%s\n' "$label" > "$T/labels"; GH_BASE=$base approved 1 "$option"
	[ ! -f "$T/gated" ] && grep -q "the label gate/$label waits for a person" <<<"$out" && ! grep -q 'would review' <<<"$out" \
		&& pass "queue: gate/$label beside the approval stops the review (base $base, ${option:-real run})" || bad "queue: gate/$label, $base ($out)"
done; done; done
echo gate/codex-approved > "$T/labels"; GH_NO_LABELS=1 approved 1
[ "$rc_queue" -eq 1 ] && [ ! -f "$T/gated" ] && grep -q 'cannot read the labels of #7' <<<"$out" && pass "queue: no review and exit 1 when the labels cannot be read" || bad "queue: labels ($out)"
SETUP='echo gate/owner >> "$GH_T/labels"' approved 1
[ ! -f "$T/gated" ] && grep -q "the label gate/owner waits for a person" <<<"$out" && pass "queue: a label that somebody sets during the setup stops the review" || bad "queue: label during the setup ($out)"
echo gate/codex-pending >> "$T/labels"; approved 1
[ "$(cat "$T/gated" 2>/dev/null)" = 'gate 7' ] && pass "queue: a request for a review counts more than gate/owner" || bad "queue: three labels ($out)"
echo gate/codex-approved > "$T/labels"
echo 7 > "$T/pending"; approved 0
[ ! -f "$T/carry-args" ] && [ "$(cat "$T/gated" 2>/dev/null)" = 'gate 7' ] && pass "queue: gate/codex-pending beside gate/codex-approved gets its review" || bad "queue: both labels ($out)"
: > "$T/pending"
for state in '[]' '[{"context":"review/codex-stack","state":"error"}]'; do
	echo "$state" > "$T/commit-statuses.json"; GH_BASE=layer-one approved 4
	[ "$(cat "$T/carry-args")" = '7 --post' ] && [ ! -f "$T/gated" ] && grep -q '#7 .* the Codex record of this layer still counts' <<<"$out" \
		&& pass "queue: a layer that the carry proves gets no new review (statuses $state)" || bad "queue: proved layer ($out)"
	GH_BASE=layer-one approved 1
	[ "$(cat "$T/gated" 2>/dev/null)" = 'gate 7' ] && pass "queue: a layer that the carry does not prove is reviewed again (statuses $state)" || bad "queue: layer without a proof ($out)"
done
g worktree remove --force .claude/worktrees/codex-queue
echo 7 > "$T/pending"; rm "$T/approved"
rc=0; (cd "$T/wt" && "$HERE/codex-queue.sh" --now >/dev/null 2>&1) || rc=$?
[ "$rc" -eq 64 ] && pass "queue: unknown option is a usage error" || bad "queue: usage (exit $rc)"

# Setup split: a head that changes a setup input gets the trusted setup at the fetched commit of main first, then the untrusted setup.
g checkout -q -b pr-npmrc feature
echo 'registry=https://example.invalid/' > "$T/wt/.npmrc"
g add -A && g commit -q -m npmrc
PR_SHA=$(g rev-parse HEAD)
g checkout -q main
echo 'setup_inputs = package.json .npmrc' >> "$T/wt/.agent/project.conf"
g add -A && g commit -q -m inputs && g -c push.negotiate=false push -q origin main 2>/dev/null
cat > "$T/bin/fake-gate" <<'FAKE'
#!/usr/bin/env bash
echo "gate $(git -C "$2" rev-parse HEAD)" >> "$GH_T/setup"
ls -A "$GH_T/wt/.git/codex-queue.lock" >> "$GH_T/lock-files"
[ -z "${GATE_MOVES:-}" ] || git -C "$GH_T/wt" checkout -q --detach "$GATE_MOVES"
FAKE
chmod +x "$T/bin/fake-gate"
queue() { (cd "$T/wt" && CODEX_GATE="$T/bin/fake-gate" GATE_LABEL=true \
	CODEX_QUEUE_SETUP='echo "trusted $(git rev-parse HEAD)" >> "$GH_T/setup"' \
	CODEX_QUEUE_SETUP_UNTRUSTED='echo "untrusted $(git rev-parse HEAD)" >> "$GH_T/setup"' \
	"$HERE/codex-queue.sh" 2>&1) || true; }
rm -f "$T/setup"; out=$(HEAD_SHA=$PR_SHA queue)
if [ "$(cat "$T/setup" 2>/dev/null)" = "$(printf 'trusted %s\nuntrusted %s\ngate %s' "$(g rev-parse main)" "$PR_SHA" "$PR_SHA")" ]; then
	pass "queue: a head that changes .npmrc gets the trusted setup first, then the untrusted setup"
else bad "queue: setup split ($(cat "$T/setup" 2>/dev/null); $out)"; fi
printf '7\n8\n' > "$T/pending"; rm -f "$T/setup"; out=$(HEAD_SHA=$PR_SHA GATE_MOVES=$PR_SHA queue); g checkout -q main; echo 7 > "$T/pending"
if [ "$(tail -3 "$T/setup" 2>/dev/null)" = "$(printf 'trusted %s\nuntrusted %s\ngate %s' "$(g rev-parse main)" "$PR_SHA" "$PR_SHA")" ] && [ "$(grep -c . "$T/setup")" -eq 6 ]; then
	pass "queue: a checkout that moves during the run changes neither the trusted commit nor the configuration"
else bad "queue: moved checkout ($(cat "$T/setup" 2>/dev/null); $out)"; fi
[ -f "$T/lock-files" ] && [ ! -s "$T/lock-files" ] && [ ! -d "$T/wt/.git/codex-queue.lock" ] && pass "queue: no file with the trusted configuration stays during a review" || bad "queue: files during a review ($(cat "$T/lock-files"))"
rm -f "$T/setup"; out=$(queue)
if [ "$(cat "$T/setup" 2>/dev/null)" = "$(printf 'trusted %s\ngate %s' "$HEAD_SHA" "$HEAD_SHA")" ]; then
	pass "queue: a head without a setup input change gets only the setup"
else bad "queue: plain setup ($(cat "$T/setup" 2>/dev/null); $out)"; fi

# The output schema rejects most values that check-record.mjs rejects: a list of ranges, an absolute path
# and a free tests text. It accepts a `..` segment (`../x.md:1`); check-record.mjs rejects that before the post.
if node -e '
const s = require(process.argv[1]).properties;
const cite = new RegExp(s.citations.items.pattern), tests = new RegExp(s.tests.pattern);
const ok = cite.test("src/a.js:48-49") && cite.test("docs/spec.md:3") && !cite.test("src/a.js:48-49,81") && !cite.test("/tmp/x.md:1")
	&& tests.test("dev-dependencies") && tests.test("present") && tests.test("docs-only") && tests.test("none: no code") && !tests.test("present, docs-only");
process.exit(ok ? 0 : 1);' "$HERE/codex-review.schema.json"; then
	pass "schema: citations and tests follow the rules of check-record.mjs"
else bad "schema: citations or tests pattern"; fi

exit "$fail"
