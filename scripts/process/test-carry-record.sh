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

git init -q --bare -b main "$T/origin.git"
git init -q -b main "$T/wt"
g() { git -C "$T/wt" -c user.name=t -c user.email=t@example.com -c merge.conflictStyle=merge "$@"; }
g remote add origin "$T/origin.git"
commit() { g add -A && g commit -q -m "$1" && g rev-parse HEAD; }
push() { g -c push.negotiate=false push -q origin "$@" 2>/dev/null; }
# changelog <unreleased lines...>: the file with these lines under [Unreleased] and one released section.
changelog() { { printf '# Changelog\n\n## [Unreleased]\n\n'; printf -- '- %s\n' "$@"; printf '\n## [1.0.0]\n\n- First.\n'; } > "$T/wt/CHANGELOG.md"; }

# main holds the scripts of this checkout, the rule files and three blocks with the same lines.
mkdir -p "$T/wt/src" "$T/wt/scripts/process" "$T/wt/docs/skills" "$T/wt/.agent"
cp "$HERE/carry-record.mjs" "$HERE/records.mjs" "$HERE/gate-label.sh" "$T/wt/scripts/process/"
printf 'spec = docs/specification.md\ndesign_files = DESIGN.md\n' > "$T/wt/.agent/project.conf"
for f in AGENTS.md DESIGN.md docs/process.md docs/vision.md docs/skills/vision-check.md docs/specification.md; do echo "rule" > "$T/wt/$f"; done
block() { printf '  %s:\n    a: 1\n    b: 1\n    c: 1\n    d: 1\n%s    e: 1\n    f: 1\n    g: 1\n' "$1" "${2:-}"; }
{ echo 'jobs:'; block test; block publish; } > "$T/wt/src/ci.yml"
echo other > "$T/wt/src/other.js"
changelog zero
M0=$(commit base); push main
# A clone that knows only main at M0, as a cloud session does. The script must fetch every other commit.
git clone -q --single-branch "$T/origin.git" "$T/run"
git clone -q --single-branch "$T/origin.git" "$T/mine"
echo '// a change of the pull request' >> "$T/mine/scripts/process/carry-record.mjs"
ln -s "$T/run" "$T/link"

# PR 7 against main: one changed file, one new file, one changelog line.
g checkout -q -b feature
{ echo 'jobs:'; block test "$(printf '    note: 1\nx')"; block publish; } | sed 's/^x    e/    e/' > "$T/wt/src/ci.yml"
echo new > "$T/wt/src/new.js"
changelog feature zero
OLD=$(commit feature)

# main moves: the same place of the changelog, another file, and a line far away in the same file.
g checkout -q main
changelog main zero
echo moved > "$T/wt/src/other.js"
echo '  last: 1' >> "$T/wt/src/ci.yml"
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
merged lost "$OLD" both; echo other > "$T/wt/src/other.js"; LOST=$(commit merge)
# The added line moves from the job "test" to the job "publish": same three lines around it, same heading.
merged moved "$OLD" both; { echo 'jobs:'; block test; block publish "$(printf '    note: 1\nx')"; echo '  last: 1'; } | sed 's/^x    e/    e/' > "$T/wt/src/ci.yml"; MOVED=$(commit merge)
merged mode "$OLD" both; chmod +x "$T/wt/src/new.js"; MODE=$(commit merge)
released() { printf '# Changelog\n\n## [Unreleased]\n\n- main\n- zero\n\n## [1.0.0]\n\n- feature\n- First.\n' > "$T/wt/CHANGELOG.md"; }
merged released "$OLD" released; RELEASED=$(commit merge)
heading() { both; echo '### Not reviewed' >> "$T/wt/CHANGELOG.md"; }
merged heading "$OLD" heading; HEADING=$(commit merge)
other_entry() { changelog main featured zero; }
merged entry "$OLD" other_entry; ENTRY=$(commit merge)
# A second merge after GOOD, with one commit between them.
g checkout -q -b twice "$GOOD"; g commit -q --allow-empty -m again; TWICE=$(g rev-parse HEAD)
# The same tree without the reviewed commit in its history.
g checkout -q -b rewritten main; g rm -q -r . && g checkout -q "$GOOD" -- . ; REWRITTEN=$(commit rewritten)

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
push feature good evil extra lost moved mode released heading entry twice rewritten layer-one layer-two layer-two-new

mkdir -p "$T/bin" "$T/api"
cat > "$T/bin/gh" <<'FAKE'
#!/usr/bin/env bash
# Reads: files of $GH_T/api, one JSON array for each page. Writes: logged to $GH_T/posted. GH_BREAK names a write that fails.
[ "$1" = api ] || exit 1
page() { case "$1" in *"&page=1") cat "$2" 2>/dev/null || echo '[]' ;; *"&page=2") cat "${2%.json}-2.json" 2>/dev/null || echo '[]' ;; *) echo '[]' ;; esac; }
case "$*" in
	*"/comments --method POST"*)
		cat > "$GH_T/comment.json"; echo comment >> "$GH_T/posted"
		jq '. + [{id: 99, html_url: "https://example.invalid/new", author_association: "OWNER", created_at: "2026-02-01T00:00:00Z", updated_at: "2026-02-01T00:00:00Z", body: $c[0].body}]' \
			--slurpfile c "$GH_T/comment.json" "$GH_T/api/comments.json" > "$GH_T/tmp" && mv "$GH_T/tmp" "$GH_T/api/comments.json"
		echo '{"html_url":"https://example.invalid/new"}' ;;
	*"/statuses/"*" --method POST"*) [ "${GH_BREAK:-}" = status ] && exit 1; echo "status ${2##*/}" >> "$GH_T/posted"; cat > "$GH_T/status.json"; echo '{}' ;;
	*"-X DELETE"*) : ;;
	*"/labels -f "*) [ "${GH_BREAK:-}" = label ] && exit 1; echo label >> "$GH_T/posted"; echo "${4#labels[]=}" > "$GH_T/label" ;;
	*"/labels?"*) cat "$GH_T/label" ;;
	*"/comments?"*) page "$2" "$GH_T/api/comments.json" ;;
	*"/statuses?"*) sha=${2#*/commits/}; sha=${sha%%/*}; page "$2" "$GH_T/api/statuses-$sha.json" ;;
	*"/pulls/7") cat "$GH_T/api/pull.json" ;;
	*) echo "unexpected: $*" >&2; exit 1 ;;
esac
FAKE
chmod +x "$T/bin/gh"
export PATH="$T/bin:$PATH" GH_T="$T"

URL=https://example.invalid/old
# record <sha> <verdict> <tier> <layer or empty>: the comment body of a Codex record.
record() {
	jq -n --arg sha "$1" --arg v "$2" --argjson t "$3" --arg l "$4" '
		({mode: "pr", reviewer: "codex", sha: $sha, verdict: $v, principle: 1, tier: $t, requirements: ["R1.1"], default_behavior: "none", evidence: ["git diff"],
			unverified: ["none"], security: "none", unexpected_files: "none", tests: "present", risk: "none", citations: ["src/a.js:20"]}
			+ (if $l == "" then {} else {layer: $l} end))
		| "<!-- agent:review -->\n```json\n" + tojson + "\n```\n\n- No findings."'
}
status() { # status <sha> <context> <state> <description> <url>: one status in front of the others
	local file="$T/api/statuses-$1.json"; [ -f "$file" ] || echo '[]' > "$file"
	jq --arg c "$2" --arg s "$3" --arg d "$4" --arg u "$5" '[{context: $c, state: $s, description: $d, target_url: $u}] + .' "$file" > "$T/tmp" && mv "$T/tmp" "$file"
}
# setup <head> <reviewed SHA> <left side of the reviewed diff> [<verdict>] [<tier>] [<layer>]
setup() {
	rm -f "$T/posted" "$T/comment.json" "$T/status.json" "$T/label" "$T"/api/*
	local state=success words="Codex: fits" context=review/codex
	[ "${4:-fits}" = fits ] || { state=failure; words="Codex: $4, no approval"; }
	[ -z "${6:-}" ] || context=review/codex-stack
	jq -n --arg sha "$1" '{state: "open", labels: [{name: "lane:viewer"}], head: {sha: $sha, repo: {full_name: "o/r"}}, base: {ref: "main", repo: {full_name: "o/r", default_branch: "main"}}}' > "$T/api/pull.json"
	status "$2" "$context" pending "Codex review running" ""
	status "$2" "$context" "$state" "$words (base $3, rules ${M0:0:12})" "$URL"
	jq -n --arg u "$URL" --argjson b "$(record "$2" "${4:-fits}" "${5:-2}" "${6:-}")" \
		'[{id: 1, html_url: $u, author_association: "OWNER", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", body: $b}]' > "$T/api/comments.json"
}
edit() { jq "$2" "$T/api/$1" > "$T/tmp" && mv "$T/tmp" "$T/api/$1"; }
newer() { # newer <sha> <verdict>: a second, newer Codex record
	jq --argjson b "$(record "$1" "$2" 2 "")" '. + [.[0] | .id = 2 | .html_url = "u2" | .created_at = "2026-01-03T00:00:00Z" | .updated_at = .created_at | .body = $b]' "$T/api/comments.json" > "$T/tmp" && mv "$T/tmp" "$T/api/comments.json"
}
carry() { rc=0; out=$(cd "${FROM:-$T/run}" && node "${FROM:-$T/run}/scripts/process/carry-record.mjs" 7 "$@" 2>&1) || rc=$?; }
# no_carry <name> <output pattern> [<exit code>]: nothing is posted.
no_carry() {
	carry --post
	if [ "$rc" -eq "${3:-1}" ] && [ ! -f "$T/posted" ] && grep -qE "$2" <<<"$out"; then pass "carry: $1"; else bad "carry: $1 (exit $rc): $out"; fi
}

setup "$GOOD" "$OLD" "$M0"; carry
if [ "$rc" -eq 0 ] && [ ! -f "$T/posted" ] && grep -q 'holds the same change' <<<"$out"; then
	pass "carry: without --post nothing is posted"
else bad "carry: dry run (exit $rc): $out"; fi
carry --post
jq -r .body "$T/comment.json" > "$T/comment.md" 2>/dev/null || true
if [ "$rc" -eq 0 ] && [ "$(cat "$T/label")" = gate/codex-approved ] && [ "$(paste -sd, "$T/posted")" = "comment,label,status $GOOD" ] \
	&& [ "$(jq -r '.state + " " + .context + " " + .target_url' "$T/status.json")" = "success review/codex https://example.invalid/new" ] \
	&& [ "$(jq -r .description "$T/status.json")" = "Codex: fits, carried from ${OLD:0:7} (base $M1, rules ${M2:0:12})" ]; then
	pass "carry: a merge of main that keeps the change moves the record, the label and the status, in this order"
else bad "carry: post (exit $rc): $out"; fi
if node "$HERE/check-record.mjs" "$T/comment.md" --sha "$GOOD" | grep -q 'Counts as an approval' && grep -q "$URL" "$T/comment.md" && grep -q "the merge of $M1 and the reviewed change $M0..$OLD" "$T/comment.md"; then
	pass "carry: the new comment is a valid record of the new head that links the old one"
else bad "carry: comment ($(cat "$T/comment.md"))"; fi
setup "$GOOD" "$OLD" "$M0"; FROM="$T/link" carry --post
[ "$rc" -eq 0 ] && [ -f "$T/posted" ] && pass "carry: a call through a symbolic link runs" || bad "carry: symbolic link (exit $rc): $out"

# The head is not the merge of main and the reviewed change.
setup "$EVIL" "$OLD" "$M0"; no_carry "a merge commit that changes a file of the change does not count" 'src/new.js: it differs'
setup "$EXTRA" "$OLD" "$M0"; no_carry "a merge commit that adds a file does not count" 'src/extra.js: it differs'
setup "$LOST" "$OLD" "$M0"; no_carry "a merge commit that drops a change of main does not count" 'src/other.js: it differs'
setup "$MOVED" "$OLD" "$M0"; no_carry "a line that moves to an equal block does not count" 'src/ci.yml: it differs'
setup "$MODE" "$OLD" "$M0"; no_carry "another file mode does not count" 'src/new.js: it differs'
setup "$RELEASED" "$OLD" "$M0"; no_carry "a changelog line that lands in a released section does not count" 'outside the section \[Unreleased\]'
setup "$HEADING" "$OLD" "$M0"; no_carry "a new heading in a released section does not count" 'outside the section \[Unreleased\]'
setup "$ENTRY" "$OLD" "$M0"; no_carry "a changed changelog entry does not count" 'the entries of this pull request changed'
setup "$REWRITTEN" "$OLD" "$M0"; no_carry "a rewritten branch does not count" 'does not hold the reviewed commit'

# A stack.
setup "$TWO_NEW" "$TWO" "$ONE" fits 2 "#5 $ONE"; carry --post
jq -r .body "$T/comment.json" > "$T/comment.md" 2>/dev/null || true
if [ "$rc" -eq 0 ] && [ "$(jq -r .context "$T/status.json")" = review/codex ] && grep -q "(base $M2, rules" "$T/status.json" \
	&& node "$HERE/check-record.mjs" "$T/comment.md" --sha "$TWO_NEW" | grep -q 'Counts as an approval\.$'; then
	pass "carry: a layer becomes a full approval after the layer below is merged"
else bad "carry: stack (exit $rc): $out"; fi
setup "$TWO" "$TWO" "$ONE" fits 2 "#5 $ONE"; no_carry "a layer that only gets the base main still holds the lower layer" 'src/one.js: (it differs|the merge has a conflict)'

# Verdicts.
setup "$GOOD" "$OLD" "$M0" needs-owner 3; edit pull.json '.labels += [{name: "gate/owner"}]'; carry --post
if [ "$rc" -eq 0 ] && [ "$(cat "$T/label")" = gate/owner ] && [ "$(jq -r .state "$T/status.json")" = failure ] && grep -q 'needs-owner' "$T/comment.json" \
	&& [ "$(jq -r '.description | length <= 140' "$T/status.json")" = true ]; then
	pass "carry: needs-owner stays needs-owner"
else bad "carry: needs-owner (exit $rc): $out"; fi
setup "$GOOD" "$OLD" "$M0" conflicts; no_carry "conflicts is not carried" 'verdict conflicts'
setup "$GOOD" "$OLD" "$M0" fits 3; no_carry "fits with a blocker is not carried" 'is no approval'

# Records and statuses that do not count.
setup "$GOOD" "$OLD" "$M0"; edit comments.json '.[0].updated_at = "2026-01-02T00:00:00Z"'; no_carry "an edited record does not count" 'was edited'
setup "$GOOD" "$OLD" "$M0"; edit comments.json '.[0].author_association = "NONE"'; no_carry "a record of a stranger does not count" 'no Codex record'
setup "$GOOD" "$OLD" "$M0"; edit comments.json '.[0].body |= sub("\"principle\":1,"; "")'; no_carry "an invalid record does not count" 'is invalid'
setup "$GOOD" "$OLD" "$M0"; edit "statuses-$OLD.json" '.[0].target_url = "https://example.invalid/other"'; no_carry "a record without its gate status does not count" 'no gate status'
setup "$GOOD" "$OLD" "$M0"; edit "statuses-$OLD.json" '.[0].state = "failure"'; no_carry "a status that contradicts the record does not count" 'no gate status'
setup "$GOOD" "$OLD" "$M0"; newer "$EVIL" conflicts; no_carry "only the newest Codex record counts" 'verdict conflicts'
setup "$GOOD" "$OLD" "$M0"; newer "$EVIL" conflicts; edit comments.json '.[1].updated_at = "2026-01-04T00:00:00Z"'; no_carry "an edited newest record does not bring back an older one" 'was edited'
setup "$GOOD" "$OLD" "$M0"; newer "$EVIL" conflicts; edit comments.json '.[1].body = "<!-- agent:review -->\nbroken"'; no_carry "a broken newest record does not bring back an older one" 'does not parse'
setup "$GOOD" "$OLD" "$M0"; newer "$EVIL" conflicts; mv "$T/api/comments.json" "$T/tmp"; jq '[.[0]] + [range(99) | {body: "text"}]' "$T/tmp" > "$T/api/comments.json"; jq '[.[1]]' "$T/tmp" > "$T/api/comments-2.json"
no_carry "a record on the second page of comments counts" 'verdict conflicts'

# Results and labels that came after the record.
for state in error pending failure; do
	setup "$GOOD" "$OLD" "$M0"; status "$GOOD" review/codex "$state" "x" ""; no_carry "a head with the gate state $state keeps it" 'already ran on the later commit'
done
setup "$TWICE" "$OLD" "$M0"; status "$GOOD" review/codex-stack error "Codex record held: it looks like a secret" ""; no_carry "a held record on a commit between the two heads stays held" 'already ran on the later commit'
setup "$GOOD" "$OLD" "$M0"; edit pull.json '.labels += [{name: "gate/owner"}]'; no_carry "the label gate/owner stops an approval" 'gate/owner waits'
setup "$GOOD" "$OLD" "$M0"; edit pull.json '.labels += [{name: "gate/codex-changes"}]'; no_carry "the label gate/codex-changes stops an approval" 'gate/codex-changes waits'

# A record that is already on the head.
setup "$OLD" "$OLD" "$M0"; carry --post
[ "$rc" -eq 0 ] && [ ! -f "$T/posted" ] && grep -q 'already on the head' <<<"$out" && pass "carry: nothing to do for a record on the head" || bad "carry: on the head (exit $rc): $out"
setup "$OLD" "$OLD" "$M0"; status "$OLD" review/codex error "Codex approved, but the hand-over label failed" "$URL"; no_carry "a failed hand-over on the head is no success" 'its status does not belong'
setup "$OLD" "$OLD" "$M0" conflicts; no_carry "conflicts on the head is no success" 'verdict conflicts'

# A write that fails half way. The next run finishes it and posts no second comment.
for step in label status; do
	setup "$GOOD" "$OLD" "$M0"; GH_BREAK=$step carry --post; first=$rc
	carry --post
	if [ "$first" -eq 2 ] && [ "$rc" -eq 0 ] && [ "$(grep -c comment "$T/posted")" -eq 1 ] && [ "$(jq -r .state "$T/status.json")" = success ]; then
		pass "carry: a second run finishes a run that stopped at the $step"
	else bad "carry: resume $step (exit $first, $rc): $out"; fi
done

setup "$GOOD" "$OLD" "$M0"; edit pull.json '.base.ref = "layer-one"'; no_carry "a layer of an open stack waits for the layer below" 'Merge the lower pull request first'
setup "$GOOD" "$OLD" "$M0"; edit pull.json '.head.repo.full_name = "x/r"'; no_carry "a fork head is refused" 'outside this repository'
setup "$GOOD" "$OLD" "$M0"; edit pull.json '.state = "closed"'; no_carry "a closed pull request is refused" 'not open'
setup "$GOOD" "$OLD" "$M0"; FROM="$T/mine" no_carry "a changed copy of the script is refused" 'Run the script from a checkout of main' 2
rc=0; node "$HERE/carry-record.mjs" 7x >/dev/null 2>&1 || rc=$?
[ "$rc" -eq 2 ] && pass "carry: usage" || bad "carry: usage (exit $rc)"

# main changes a rule after the review. This is last, because it moves main for every case.
g checkout -q main
echo 'new rule' > "$T/wt/docs/specification.md"; commit rule >/dev/null; push main
setup "$GOOD" "$OLD" "$M0"; no_carry "a rule that changed on main since the review needs Codex again" 'rules changed on main since the review: docs/specification.md'

exit "$fail"
