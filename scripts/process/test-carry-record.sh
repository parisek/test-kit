#!/usr/bin/env bash
# Tests of carry-record.mjs with real git repositories and a fake gh binary. Run by test.sh.
# Needs bash, git, node and jq. No network.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
T=$(cd "$(mktemp -d)" && pwd -P)
trap 'rm -rf "$T"' EXIT
fail=0
pass() { echo "ok   $1"; }
bad() { echo "FAIL $1"; fail=1; }

git init -q --bare "$T/origin.git"
git init -q -b main "$T/wt"
g() { git -C "$T/wt" -c user.name=t -c user.email=t@example.com -c merge.conflictStyle=merge "$@"; }
g remote add origin "$T/origin.git"
commit() { g add -A && g commit -q -m "$1" && g rev-parse HEAD; }
push() { g -c push.negotiate=false push -q origin "$@" 2>/dev/null; }
# changelog <unreleased lines...>: the file with these lines under [Unreleased] and one released section.
changelog() { { printf '# Changelog\n\n## [Unreleased]\n\n'; printf -- '- %s\n' "$@"; printf '\n## [1.0.0]\n\n- First.\n'; } > "$T/wt/CHANGELOG.md"; }

mkdir -p "$T/wt/src"
seq 1 40 > "$T/wt/src/a.js"
echo other > "$T/wt/src/other.js"
changelog zero
M0=$(commit base); push main

# PR 7 against main: one changed file, one new file, one changelog line.
g checkout -q -b feature
sed 's/^20$/twenty/' "$T/wt/src/a.js" > "$T/a" && cp "$T/a" "$T/wt/src/a.js"
echo new > "$T/wt/src/new.js"
changelog feature zero
OLD=$(commit feature)

# main moves: the same place of the changelog, another file, and a line far away in the same file.
g checkout -q main
changelog main zero
echo moved > "$T/wt/src/other.js"
sed 's/^1$/1 moved/' "$T/wt/src/a.js" > "$T/a" && cp "$T/a" "$T/wt/src/a.js"
M1=$(commit main1); push main

# merged <branch> <from> <changelog command...>: merge main into <from> and resolve the changelog.
merged() {
	local name=$1 from=$2; shift 2
	g checkout -q -B "$name" "$from"
	g merge -q --no-commit main >/dev/null 2>&1 || true
	"$@"
}
both() { changelog main feature zero; }
merged good "$OLD" both; GOOD=$(commit merge)
merged evil "$OLD" both; echo evil >> "$T/wt/src/new.js"; EVIL=$(commit merge)
merged extra "$OLD" both; echo extra > "$T/wt/src/extra.js"; EXTRA=$(commit merge)
released() { printf '# Changelog\n\n## [Unreleased]\n\n- main\n- zero\n\n## [1.0.0]\n\n- feature\n- First.\n' > "$T/wt/CHANGELOG.md"; }
merged released "$OLD" released; RELEASED=$(commit merge)

# A stack: layer one is squash-merged to main, then layer two merges main.
g checkout -q -b layer-one main
echo one > "$T/wt/src/one.js"; ONE=$(commit one)
g checkout -q -b layer-two
echo two >> "$T/wt/src/one.js"; echo two > "$T/wt/src/two.js"; TWO=$(commit two)
g checkout -q main
g merge -q --squash layer-one >/dev/null && M2=$(commit "squash one"); push main
g checkout -q -B layer-two-new "$TWO"
g merge -q --no-commit main >/dev/null 2>&1 || true
g checkout -q "$TWO" -- src/one.js
TWO_NEW=$(commit merge)
push feature good evil extra released layer-one layer-two layer-two-new

mkdir -p "$T/bin" "$T/api"
cat > "$T/bin/gh" <<'FAKE'
#!/usr/bin/env bash
# Reads: files of $GH_T/api. Writes: logged to $GH_T/posted.
[ "$1" = api ] || exit 1
case "$*" in
	*"/comments --method POST"*) cat > "$GH_T/comment.json"; echo comment >> "$GH_T/posted"; echo '{"html_url":"https://example.invalid/new"}' ;;
	*"/statuses/"*" --method POST"*) echo "status ${2##*/}" >> "$GH_T/posted"; cat > "$GH_T/status.json"; echo '{}' ;;
	*"-X DELETE"*) : ;;
	*"/labels -f "*) echo "${4#labels[]=}" > "$GH_T/label" ;;
	*"/labels?"*) cat "$GH_T/label" ;;
	*"/comments?"*) cat "$GH_T/api/comments.json" ;;
	*"/statuses?"*) sha=${2#*/commits/}; sha=${sha%%/*}; cat "$GH_T/api/statuses-$sha.json" 2>/dev/null || echo '[]' ;;
	*"/pulls/7") cat "$GH_T/api/pull.json" ;;
	*) echo "unexpected: $*" >&2; exit 1 ;;
esac
FAKE
chmod +x "$T/bin/gh"
export PATH="$T/bin:$PATH" GH_T="$T"

URL=https://example.invalid/old
# setup <head> <reviewed SHA> <left side of the reviewed diff> [<context>] [<verdict>] [<tier>]
setup() {
	rm -f "$T/posted" "$T/comment.json" "$T/status.json" "$T/label" "$T"/api/*
	local state=success words="Codex: fits"
	[ "${5:-fits}" = fits ] || { state=failure; words="Codex: $5, no approval"; }
	jq -n --arg sha "$1" '{state: "open", head: {sha: $sha, repo: {full_name: "o/r"}}, base: {ref: "main", repo: {full_name: "o/r", default_branch: "main"}}}' > "$T/api/pull.json"
	jq -n --arg u "$URL" --arg c "${4:-review/codex}" --arg s "$state" --arg d "$words (base $3)" \
		'[{context: $c, state: $s, description: $d, target_url: $u}, {context: $c, state: "pending", description: "Codex review running", target_url: null}]' > "$T/api/statuses-$2.json"
	jq -n --arg sha "$2" --arg u "$URL" --arg v "${5:-fits}" --argjson t "${6:-2}" '
		{mode: "pr", reviewer: "codex", sha: $sha, verdict: $v, principle: 1, tier: $t, requirements: ["R1.1"], default_behavior: "none", evidence: ["git diff"],
			unverified: ["none"], security: "none", unexpected_files: "none", tests: "present", risk: "none", citations: ["src/a.js:20"]} as $r
		| [{id: 1, html_url: $u, author_association: "OWNER", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
			body: ("<!-- agent:review -->\n```json\n" + ($r | tojson) + "\n```\n\n- No findings.")}]' > "$T/api/comments.json"
}
edit() { jq "$2" "$T/api/$1" > "$T/edit" && mv "$T/edit" "$T/api/$1"; }
carry() { rc=0; out=$(cd "$T/wt" && node "$HERE/carry-record.mjs" 7 "$@" 2>&1) || rc=$?; }
# no_carry <name> <output pattern>: nothing is posted and the exit code is 1.
no_carry() {
	carry --post
	if [ "$rc" -eq 1 ] && [ ! -f "$T/posted" ] && grep -qE "$2" <<<"$out"; then pass "carry: $1"; else bad "carry: $1 (exit $rc): $out"; fi
}

setup "$GOOD" "$OLD" "$M0"; carry
if [ "$rc" -eq 0 ] && [ ! -f "$T/posted" ] && grep -q 'is the same change' <<<"$out"; then
	pass "carry: without --post nothing is posted"
else bad "carry: dry run (exit $rc): $out"; fi
carry --post
jq -r .body "$T/comment.json" > "$T/comment.md" 2>/dev/null || true
if [ "$rc" -eq 0 ] && [ "$(cat "$T/label")" = gate/codex-approved ] && grep -qx "status $GOOD" "$T/posted" \
	&& [ "$(jq -r '.state + " " + .context + " " + .target_url' "$T/status.json")" = "success review/codex https://example.invalid/new" ] \
	&& [ "$(jq -r .description "$T/status.json")" = "Codex: fits, carried from ${OLD:0:7} (base $M1)" ]; then
	pass "carry: a merge of main that keeps the change moves the record, the label and the status"
else bad "carry: post (exit $rc): $out"; fi
if node "$HERE/check-record.mjs" "$T/comment.md" --sha "$GOOD" | grep -q 'Counts as an approval' && grep -q "$URL" "$T/comment.md" && grep -q "same change as $OLD against $M0" "$T/comment.md"; then
	pass "carry: the new comment is a valid record of the new head that links the old one"
else bad "carry: comment ($(cat "$T/comment.md"))"; fi

setup "$EVIL" "$OLD" "$M0"; no_carry "a merge commit that changes a file of the change does not count" 'src/new.js: the hunks differ'
setup "$EXTRA" "$OLD" "$M0"; no_carry "a merge commit that adds a file does not count" 'src/extra.js: new in the change'
setup "$RELEASED" "$OLD" "$M0"; no_carry "a changelog line that lands in a released section does not count" 'not in the section \[Unreleased\]'

setup "$TWO_NEW" "$TWO" "$ONE" review/codex-stack; carry --post
if [ "$rc" -eq 0 ] && [ "$(jq -r .context "$T/status.json")" = review/codex ] && grep -q "(base $M2)" "$T/status.json"; then
	pass "carry: a layer of a stack moves to main after the layer below is merged"
else bad "carry: stack (exit $rc): $out"; fi
setup "$TWO" "$TWO" "$ONE" review/codex-stack; no_carry "a layer that only gets the base main holds the lower layer in its diff" 'src/one.js: '

setup "$GOOD" "$OLD" "$M0" review/codex needs-owner 3; carry --post
if [ "$rc" -eq 0 ] && [ "$(cat "$T/label")" = gate/owner ] && [ "$(jq -r .state "$T/status.json")" = failure ] && grep -q 'needs-owner' "$T/comment.json"; then
	pass "carry: needs-owner stays needs-owner"
else bad "carry: needs-owner (exit $rc): $out"; fi
setup "$GOOD" "$OLD" "$M0" review/codex conflicts; no_carry "conflicts is not carried" 'says conflicts'

setup "$GOOD" "$OLD" "$M0"; edit comments.json '.[0].updated_at = "2026-01-02T00:00:00Z"'; no_carry "an edited record does not count" 'no Codex record'
setup "$GOOD" "$OLD" "$M0"; edit comments.json '.[0].author_association = "NONE"'; no_carry "a record of a stranger does not count" 'no Codex record'
setup "$GOOD" "$OLD" "$M0"; edit "statuses-$OLD.json" '.[0].target_url = "https://example.invalid/other"'; no_carry "a record without its gate status does not count" 'no gate status'
setup "$GOOD" "$OLD" "$M0"; edit "statuses-$OLD.json" '.[0].state = "failure"'; no_carry "a status that contradicts the record does not count" 'no gate status'
setup "$GOOD" "$OLD" "$M0"; edit comments.json '. + [.[0] | .id = 2 | .created_at = "2026-01-03T00:00:00Z" | .updated_at = .created_at | .body |= sub("\"verdict\":\"fits\""; "\"verdict\":\"conflicts\"")]'
no_carry "only the newest Codex record counts" 'says conflicts'
setup "$GOOD" "$OLD" "$M0"; echo '[{"context":"review/codex","state":"failure","description":"x","target_url":"y"}]' > "$T/api/statuses-$GOOD.json"
no_carry "a head with its own Codex result keeps it" 'already failure'
setup "$GOOD" "$OLD" "$M0"; edit pull.json '.base.ref = "layer-one"'; no_carry "a layer of an open stack waits for the layer below" 'Merge the lower pull request first'
setup "$GOOD" "$OLD" "$M0"; edit pull.json '.head.repo.full_name = "x/r"'; no_carry "a fork head is refused" 'outside this repository'
rc=0; node "$HERE/carry-record.mjs" 7x >/dev/null 2>&1 || rc=$?
[ "$rc" -eq 2 ] && pass "carry: usage" || bad "carry: usage (exit $rc)"

exit "$fail"
