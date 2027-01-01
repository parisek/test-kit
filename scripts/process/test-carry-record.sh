#!/usr/bin/env bash
# Tests of carry-record.mjs with real git repositories and a fake gh binary. Run by test.sh.
# Needs bash, git 2.41 or newer, node and jq. No network.
set -euo pipefail

if ! git --attr-source=4b825dc642cb6eb9a060e54bf8d69288fbee4904 version >/dev/null 2>&1; then
	echo "skip carry: $(git --version) is older than 2.41"
	[ -z "${CI:-}" ] || exit 1
	exit 0
fi

HERE=$(cd "$(dirname "$0")" && pwd)
# Two steps: with a failed mktemp, `cd ""` stays here, and the trap would delete this folder.
T=$(mktemp -d)
T=$(cd "$T" && pwd -P)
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
cp "$HERE/carry-record.mjs" "$HERE/records.mjs" "$HERE/dev-dependencies.mjs" "$HERE/gate-label.sh" "$T/wt/scripts/process/"
printf 'spec = docs/specification.md\ndesign_files = DESIGN.md\n' > "$T/wt/.agent/project.conf"
for f in AGENTS.md DESIGN.md docs/process.md docs/vision.md docs/skills/vision-check.md; do echo "rule" > "$T/wt/$f"; done
printf -- '- R1.1 One.\n- R1.2 Two.\n' > "$T/wt/docs/specification.md"
block() { printf '  %s:\n    a: 1\n    b: 1\n    c: 1\n    d: 1\n%s    e: 1\n    f: 1\n    g: 1\n' "$1" "${2:-}"; }
{ echo 'jobs:'; block test; block publish; } > "$T/wt/src/ci.yml"
echo other > "$T/wt/src/other.js"
changelog zero
M0=$(commit base); push main
# A clone that knows only main at M0, as a cloud session does. The script must fetch every other commit.
git clone -q --single-branch "$T/origin.git" "$T/run"
git clone -q --single-branch "$T/origin.git" "$T/mine"
echo '// a change of the pull request' >> "$T/mine/scripts/process/carry-record.mjs"
git clone -q --single-branch "$T/origin.git" "$T/mine2"
echo '# a change of the pull request' >> "$T/mine2/scripts/process/gate-label.sh"
git clone -q --single-branch "$T/origin.git" "$T/mine3"
echo '// a change of the pull request' >> "$T/mine3/scripts/process/records.mjs"
ln -s "$T/run" "$T/link"
# file:// copies no object that is not on main.
git clone -q --single-branch "file://$T/origin.git" "$T/far"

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
merged clmode "$OLD" both; chmod +x "$T/wt/CHANGELOG.md"; CLMODE=$(commit merge)
# Two entries that differ only in a byte that is not UTF-8.
g checkout -q -b raw "$M0"; changelog "$(printf 'raw \377')" zero; RAW=$(commit raw)
raw() { changelog main "$(printf 'raw \376')" zero; }
merged raw-new "$RAW" raw; RAW_NEW=$(commit merge)
# A conflict in a code file, resolved as the merge driver "union" does.
g checkout -q -b union "$M0"; echo '  mine: 1' >> "$T/wt/src/ci.yml"; UNION=$(commit union)
union() { { echo 'jobs:'; block test; block publish; echo '  last: 1'; echo '  mine: 1'; } > "$T/wt/src/ci.yml"; }
merged union-new "$UNION" union; UNION_NEW=$(commit merge)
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
# Layer one gets one more commit after the review of layer two.
g checkout -q -b layer-one-next "$ONE"; echo next > "$T/wt/src/next.js"; ONE_NEXT=$(commit next)
push --all
# A clone with a cut history. The script must complete it.
git clone -q --depth 1 "file://$T/origin.git" "$T/shallow" 2>/dev/null
# A checkout whose attributes pick another merge driver.
git clone -q "$T/origin.git" "$T/attributes"
echo 'src/ci.yml merge=union' > "$T/attributes/.gitattributes"

mkdir -p "$T/bin" "$T/api"
cat > "$T/bin/gh" <<'FAKE'
#!/usr/bin/env bash
# Reads: files of $GH_T/api, one JSON array for each page. Writes: logged to $GH_T/posted. GH_BREAK names a write that fails.
# GH_LATE is a label that somebody sets during the run.
# GH_CLOUD=1 acts as the proxy of a cloud session: it adds a footer to a comment and refuses a status.
[ "$1" = api ] || exit 1
# GH_RACE makes the gate start on the head in the middle of the run: with the comment, or right before the n-th read of its statuses.
# GH_CONTEXT is the context of that run. GH_ENDS names a file with its record and its last status, when it also ends right there.
# GH_OTHER makes another carry post its comment and its status right before the first read of the comments, or right before the
# n-th read of the statuses of the head.
other_carry() {
	local file; file="$GH_T/api/statuses-$(jq -r .head.sha "$GH_T/api/pull.json").json"
	cp "$GH_T/carried.json" "$GH_T/api/comments.json"; cp "$GH_T/carried-status.json" "$file"
}
gate_runs() {
	local file; file="$GH_T/api/statuses-$(jq -r .head.sha "$GH_T/api/pull.json").json"; [ -f "$file" ] || echo '[]' > "$file"
	jq --arg c "${GH_CONTEXT:-review/codex}" '[{id: (length + 1), context: $c, state: "pending", description: "Codex review running", target_url: ""}] + .' "$file" > "$GH_T/tmp" && mv "$GH_T/tmp" "$file"
	[ -n "${GH_ENDS:-}" ] || return 0
	jq --slurpfile e "$GH_ENDS" '[$e[0].status + {id: (length + 1)}] + .' "$file" > "$GH_T/tmp" && mv "$GH_T/tmp" "$file"
	jq --slurpfile e "$GH_ENDS" '. + $e[0].comments' "$GH_T/api/comments.json" > "$GH_T/tmp" && mv "$GH_T/tmp" "$GH_T/api/comments.json"
}
# GH_AT: right before this call of the run, GH_EVENT happens: the gate starts on the head, a run in a cloud session ends (cloud),
# a person sets a label or a base, or somebody pushes a commit.
if [ -n "${GH_AT:-}" ]; then
	echo call >> "$GH_T/calls"
	if [ "$(grep -c . "$GH_T/calls")" -eq "$GH_AT" ]; then
		if [ "$GH_EVENT" = gate ]; then gate_runs
		elif [ "$GH_EVENT" = cloud ]; then
			jq '. + [{id: 95, html_url: "u95", author_association: "OWNER", created_at: "2026-03-01T00:00:00Z", updated_at: "2026-03-01T00:00:00Z", body: "<!-- agent:review -->\nThe Codex gate did not finish."}]' \
				"$GH_T/api/comments.json" > "$GH_T/tmp" && mv "$GH_T/tmp" "$GH_T/api/comments.json"
		else jq "$GH_EVENT" "$GH_T/api/pull.json" > "$GH_T/tmp" && mv "$GH_T/tmp" "$GH_T/api/pull.json"; fi
	fi
fi
page() { case "$1" in *"&page=1") cat "$2" 2>/dev/null || echo '[]' ;; *"&page=2") cat "${2%.json}-2.json" 2>/dev/null || echo '[]' ;; *) echo '[]' ;; esac; }
case "$*" in
	*"/comments --method POST"*)
		cat > "$GH_T/comment.json"; echo comment >> "$GH_T/posted"; [ "${GH_RACE:-}" != comment ] || gate_runs
		n=$(grep -c comment "$GH_T/posted"); url=https://example.invalid/new; [ "$n" -eq 1 ] || url=$url$n; footer=
		[ -z "${GH_CLOUD:-}" ] || footer=$'\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_'
		jq --arg u "$url" --arg at "2026-02-0${n}T00:00:00Z" --arg f "$footer" --argjson id "$((90 + n))" --slurpfile c "$GH_T/comment.json" \
			'. + [{id: $id, html_url: $u, author_association: "OWNER", created_at: $at, updated_at: $at, body: ($c[0].body + $f)}]' \
			"$GH_T/api/comments.json" > "$GH_T/tmp" && mv "$GH_T/tmp" "$GH_T/api/comments.json"
		echo "{\"html_url\":\"$url\"}" ;;
	*"/statuses/"*" --method POST"*)
		[ "${GH_BREAK:-}" = status ] && exit 1
		[ -z "${GH_FORBIDDEN:-}" ] || { echo 'gh: Resource not accessible by personal access token (HTTP 403)' >&2; exit 1; }
		[ -z "${GH_CLOUD:-}" ] || { echo 'gh: Write access to this GitHub API path is not permitted through this proxy (HTTP 403)' >&2; exit 1; }
		sha=${2##*/}; echo "status $sha" >> "$GH_T/posted"; cat > "$GH_T/status.json"
		file="$GH_T/api/statuses-$sha.json"; [ -f "$file" ] || echo '[]' > "$file"
		jq --slurpfile s "$GH_T/status.json" '[$s[0] + {id: (length + 1)}] + .' "$file" > "$GH_T/tmp" && mv "$GH_T/tmp" "$file"; echo '{}' ;;
	*"-X DELETE"*) echo "${4##*/}" >> "$GH_T/deleted" ;;
	*"/labels -f "*) [ "${GH_BREAK:-}" = label ] && exit 1; echo label >> "$GH_T/posted"; echo "${4#labels[]=}" > "$GH_T/label" ;;
	*"/labels?"*) cat "$GH_T/label"; [ -z "${GH_LATE:-}" ] || echo "$GH_LATE" ;;
	*"/comments?"*) [ "${GH_OTHER:-}" != comments ] || other_carry; page "$2" "$GH_T/api/comments.json" ;;
	*"/issues/7/events?"*) page "$2" "$GH_T/api/events.json" ;;
	*"/statuses?"*) sha=${2#*/commits/}; sha=${sha%%/*}
		if [ -n "${GH_RACE:-}${GH_OTHER:-}" ] && [ "$sha" = "$(jq -r .head.sha "$GH_T/api/pull.json")" ]; then
			echo read >> "$GH_T/reads"; n=$(grep -c . "$GH_T/reads")
			[ "$n" != "${GH_RACE:-}" ] || gate_runs
			[ "$n" != "${GH_OTHER:-}" ] || other_carry
		fi
		page "$2" "$GH_T/api/statuses-$sha.json" ;;
	*"/pulls/7") # The branch of the pull request is at the head, unless GH_STALE names the commit that somebody pushed.
		git --git-dir="$GH_T/origin.git" update-ref refs/heads/pr "${GH_STALE:-$(jq -r .head.sha "$GH_T/api/pull.json")}"; cat "$GH_T/api/pull.json" ;;
	*"/pulls/5") cat "$GH_T/api/lower.json" ;;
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
status() { # status <sha> <context> <state> <description> <url> [<time>]: one status in front of the others
	local file="$T/api/statuses-$1.json"; [ -f "$file" ] || echo '[]' > "$file"
	jq --arg c "$2" --arg s "$3" --arg d "$4" --arg u "$5" --arg at "${6:-2026-01-01T00:00:00Z}" '[{id: (length + 1), context: $c, state: $s, description: $d, target_url: $u, created_at: $at}] + .' "$file" > "$T/tmp" && mv "$T/tmp" "$file"
}
# setup <head> <reviewed SHA> <left side of the reviewed diff> [<verdict>] [<tier>] [<layer>]
# LOWER: the merge commit of the layer below, #5.
setup() {
	rm -f "$T/posted" "$T/comment.json" "$T/status.json" "$T/label" "$T/deleted" "$T/reads" "$T"/api/*
	local state=success words="Codex: fits" context=review/codex
	[ "${4:-fits}" = fits ] || { state=failure; words="Codex: $4, no approval"; }
	[ -z "${6:-}" ] || context=review/codex-stack
	jq -n --arg sha "$1" '{state: "open", labels: [{name: "lane:viewer"}], head: {sha: $sha, ref: "pr", repo: {full_name: "o/r"}}, base: {ref: "main", repo: {full_name: "o/r", default_branch: "main"}}}' > "$T/api/pull.json"
	status "$2" "$context" pending "Codex review running" "" 2025-12-31T23:50:00Z
	status "$2" "$context" "$state" "$words (base $3, rules $M0)" "$URL"
	jq -n --arg sha "${LOWER:-$M2}" '{state: "closed", merged: true, merge_commit_sha: $sha}' > "$T/api/lower.json"
	jq -n --arg u "$URL" --argjson b "$(record "$2" "${4:-fits}" "${5:-2}" "${6:-}")" \
		'[{id: 1, html_url: $u, author_association: "OWNER", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", body: $b}]' > "$T/api/comments.json"
}
events() { jq -n --arg e "$1" --arg at "$2" '[{event: $e, created_at: $at}]' > "$T/api/events.json"; }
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
	&& [ "$(jq -r .description "$T/status.json")" = "Codex: fits, carried from ${OLD:0:7} (base $M1, rules $M2)" ]; then
	pass "carry: a merge of main that keeps the change moves the record, the label and the status, in this order"
else bad "carry: post (exit $rc): $out"; fi
if node "$HERE/check-record.mjs" "$T/comment.md" --sha "$GOOD" | grep -q 'Counts as an approval' && grep -q "$URL" "$T/comment.md" && grep -q "the merge of $M1 and the reviewed change $M0..$OLD" "$T/comment.md"; then
	pass "carry: the new comment is a valid record of the new head that links the old one"
else bad "carry: comment ($(cat "$T/comment.md"))"; fi
setup "$GOOD" "$OLD" "$M0"; FROM="$T/link" carry --post
[ "$rc" -eq 0 ] && [ -f "$T/posted" ] && pass "carry: a call through a symbolic link runs" || bad "carry: symbolic link (exit $rc): $out"
setup "$GOOD" "$OLD" "$M0"; git -C "$T/run" config diff.relative true; rc=0; out=$(cd "$T/run/docs" && node ../scripts/process/carry-record.mjs 7 2>&1) || rc=$?
[ "$rc" -eq 0 ] && pass "carry: a call from a subfolder runs" || bad "carry: subfolder (exit $rc): $out"

# The head is not the merge of main and the reviewed change.
setup "$EVIL" "$OLD" "$M0"; no_carry "a merge commit that changes a file of the change does not count" 'src/new.js: it differs'
setup "$EXTRA" "$OLD" "$M0"; no_carry "a merge commit that adds a file does not count" 'src/extra.js: it differs'
setup "$LOST" "$OLD" "$M0"; no_carry "a merge commit that drops a change of main does not count" 'src/other.js: it differs'
setup "$MOVED" "$OLD" "$M0"; no_carry "a line that moves to an equal block does not count" 'src/ci.yml: it differs'
setup "$MODE" "$OLD" "$M0"; no_carry "another file mode does not count" 'src/new.js: it differs'
setup "$CLMODE" "$OLD" "$M0"; no_carry "another file mode of the changelog does not count" 'CHANGELOG.md: it differs'
setup "$RAW_NEW" "$RAW" "$M0"; no_carry "a changelog byte that is not UTF-8 counts" 'the entries of this pull request changed'
setup "$UNION_NEW" "$UNION" "$M0"; FROM="$T/attributes" no_carry "a merge driver of the checkout does not count" 'src/ci.yml: the merge has a conflict'
# No other place for settings and attributes changes the answer.
git -C "$T/run" config merge.default union; no_carry "a merge driver of the settings of the clone does not count" 'src/ci.yml: the merge has a conflict'
git -C "$T/run" config --unset merge.default
mkdir -p "$T/home/git"; printf '[merge]\n\tdefault = union\n' > "$T/home/.gitconfig"
HOME="$T/home" no_carry "a merge driver of the settings of the user does not count" 'src/ci.yml: the merge has a conflict'
for name in "" text; do
	printf '[merge "%s"]\n\tdriver = git merge-file --union %%A %%O %%B\n' "$name" > "$T/home/.gitconfig"
	HOME="$T/home" no_carry "a merge driver with the name '$name' does not count" 'src/ci.yml: the merge has a conflict'
done
rm "$T/home/.gitconfig"
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=merge.default GIT_CONFIG_VALUE_0=union no_carry "a merge driver of the environment does not count" 'src/ci.yml: the merge has a conflict'
echo 'src/ci.yml merge=union' > "$T/home/git/attributes"
XDG_CONFIG_HOME="$T/home" no_carry "an attribute of the user does not count" 'src/ci.yml: the merge has a conflict'
# Nor does a replace ref.
git -C "$T/run" fetch -q origin "$REWRITTEN" "$GOOD"; git -C "$T/run" replace "$REWRITTEN" "$GOOD"
setup "$REWRITTEN" "$OLD" "$M0"; no_carry "a replace ref of the clone does not count" 'does not hold the reviewed commit'
git -C "$T/run" replace -d "$REWRITTEN" >/dev/null
# A git that cannot do a step gives no answer.
mkdir "$T/broken"; printf '#!/bin/sh\nfor word; do [ "$word" != "$NO_STEP" ] || { echo "fatal: no $word" >&2; exit 128; }; done\nexec "%s" "$@"\n' "$(command -v git)" > "$T/broken/git"; chmod +x "$T/broken/git"
setup "$GOOD" "$OLD" "$M0"
for step in merge-tree diff-tree; do
	PATH="$T/broken:$PATH" NO_STEP=$step no_carry "a git that fails at $step is a failure" "fatal: no $step" 2
done
setup "$RELEASED" "$OLD" "$M0"; no_carry "a changelog line that lands in a released section does not count" 'outside the section \[Unreleased\]'
setup "$HEADING" "$OLD" "$M0"; no_carry "a new heading in a released section does not count" 'outside the section \[Unreleased\]'
setup "$ENTRY" "$OLD" "$M0"; no_carry "a changed changelog entry does not count" 'the entries of this pull request changed'
setup "$REWRITTEN" "$OLD" "$M0"; no_carry "a rewritten branch does not count" 'does not hold the reviewed commit'

# A stack.
setup "$TWO_NEW" "$TWO" "$ONE" fits 2 "#5 $ONE"; carry --post
jq -r .body "$T/comment.json" > "$T/comment.md" 2>/dev/null || true
if [ "$rc" -eq 0 ] && [ "$(jq -r .context "$T/status.json")" = review/codex ] && grep -q "(base $M2, rules" "$T/status.json" \
	&& ! grep -q 'Not verified' "$T/comment.md" && node "$HERE/check-record.mjs" "$T/comment.md" --sha "$TWO_NEW" | grep -q 'Counts as an approval\.$'; then
	pass "carry: a layer becomes a full approval after the layer below is merged"
else bad "carry: stack (exit $rc): $out"; fi
setup "$TWO" "$TWO" "$ONE" fits 2 "#5 $ONE"; no_carry "a layer that only gets the base main waits for the merge" 'still the reviewed commit. Merge main into the branch first'
MORE=$(g commit-tree "$TWO^{tree}" -p "$TWO" -m more); push "$MORE:refs/heads/more"
setup "$MORE" "$TWO" "$ONE" fits 2 "#5 $ONE"; no_carry "a layer without the merge of the layer below waits for it" 'does not hold the merge of #5'
for state in pending error; do
	setup "$TWO_NEW" "$TWO" "$ONE" fits 2 "#5 $ONE"; status "$TWO" review/codex "$state" "x" ""
	no_carry "a later run for main on the reviewed layer ($state) replaces the record" 'is the newest one there'
done
setup "$TWO_NEW" "$TWO" "$ONE" fits 2 "#5 $ONE"; edit lower.json '.merged = false'; no_carry "a layer below that is closed without a merge stops the carry" 'does not hold the merge of #5'
LOWER=$ONE setup "$TWO_NEW" "$TWO" "$ONE" fits 2 "#5 $ONE"; no_carry "a layer below that is merged into another branch stops the carry" 'does not hold the merge of #5'

# A record that the gate posted in a cloud session, without a status.
# cloud <reviewed SHA> <left side of the diff> [<layer>]: the last line of the record names the base, the rules and the start.
cloud() {
	rm -f "$T/api/statuses-$1.json"
	local line="_Codex review of \`${1:0:7}\` against \`${2:0:7}\`${3:-}, run by \`scripts/process/codex-gate.sh\` in a cloud session (base $2, rules $M0, started 2025-12-31T23:50:00Z)._"
	jq --arg l "$line" '.[0].body += "\n\n---\n" + $l + "\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_"' "$T/api/comments.json" > "$T/tmp" && mv "$T/tmp" "$T/api/comments.json"
}
setup "$OLD" "$OLD" "$M0"; cloud "$OLD" "$M0"; carry
[ "$rc" -eq 0 ] && grep -q 'is on the head .*, from a cloud session, without a status' <<<"$out" && pass "carry: a record from a cloud session counts on the head without a status" || bad "carry: cloud record on the head (exit $rc): $out"
jq -r '.[0].body' "$T/api/comments.json" > "$T/comment.md"
[ "$(node "$HERE/check-record.mjs" "$T/comment.md" --sha "$OLD" | paste -sd ' ' -)" = 'Valid record. Counts as an approval. This record comes from a cloud session, so it has no status. Run carry-record.mjs <PR> on the head before the merge: it checks the record against the pull request.' ] \
	&& pass "record: check-record.mjs asks for the proof of a record from a cloud session" || bad "record: cloud"
setup "$GOOD" "$OLD" "$M0"; cloud "$OLD" "$M0"; GH_CLOUD=1 carry --post
if [ "$rc" -eq 0 ] && [ "$(paste -sd, "$T/posted")" = comment,label ] && GH_CLOUD=1 carry && [ "$rc" -eq 0 ] && grep -q 'The carried record is on the head' <<<"$out"; then
	pass "carry: a record from a cloud session moves, and the proof finds it again"
else bad "carry: cloud record (exit $rc): $out"; fi
setup "$EVIL" "$OLD" "$M0"; cloud "$OLD" "$M0"; no_carry "a record from a cloud session needs the same change" 'src/new.js: it differs'
# A layer whose head Codex reviewed, while the layer below is open. on_layer [cloud]: with a status, or from a cloud session.
on_layer() {
	setup "$TWO" "$TWO" "$ONE" "${2:-fits}" "${3:-2}" "#5 $ONE"; edit pull.json '.base.ref = "layer-one"'
	edit lower.json ".state = \"open\" | .merged = false | .head = {ref: \"layer-one\", sha: \"$ONE\", repo: {full_name: \"o/r\"}}"
	[ "$1" != cloud ] || cloud "$TWO" "$ONE" " (stacked on #5)"
}
for from in machine cloud; do
	on_layer "$from"; carry --post
	[ "$rc" -eq 4 ] && [ ! -f "$T/posted" ] && grep -q 'of this layer is on its head .* It allows no merge' <<<"$out" && pass "carry: the record of an open layer is on its head and allows no merge ($from)" || bad "carry: open layer, $from (exit $rc): $out"
	on_layer "$from"; edit comments.json '. + [.[0] | .id = 2 | .created_at = "2026-01-03T00:00:00Z" | .updated_at = .created_at | .body = "<!-- agent:review -->\nThe Codex gate did not finish."]'
	no_carry "a later run that failed voids the record of an open layer ($from)" 'does not parse'
	on_layer "$from"; edit pull.json ".head.sha = \"$MORE\""; no_carry "an open layer with a new commit has no record on its head ($from)" 'the base is not main'
	on_layer "$from" needs-owner 3; carry
	[ "$rc" -eq 3 ] && [ ! -f "$T/posted" ] && pass "carry: a needs-owner record of an open layer stays with the owner ($from)" || bad "carry: open layer, needs-owner, $from (exit $rc): $out"
	on_layer "$from" needs-owner 3; edit pull.json '.labels += [{name: "gate/codex-approved"}]'; carry --post
	[ "$rc" -eq 3 ] && [ "$(cat "$T/label")" = gate/owner ] && [ "$(cat "$T/posted")" = label ] && pass "carry: a needs-owner record of an open layer corrects its label ($from)" || bad "carry: open layer, label, $from (exit $rc): $out"
done
on_layer cloud; edit comments.json '.[0].author_association = "NONE"'; no_carry "a record of a stranger proves no open layer" 'no Codex record'
on_layer cloud; edit comments.json '.[0].author_association = "COLLABORATOR"'; no_carry "a record from a cloud session counts only with the account of the owner" 'no gate status'
# The same head on top of another pull request, or on another start commit, is another change.
on_layer cloud; edit pull.json '.base.ref = "layer-other"'; no_carry "an open layer that moved to another pull request needs a new review" 'not the open pull request below it now'
on_layer cloud; edit lower.json '.state = "closed"'; no_carry "an open layer whose lower pull request is closed needs a new review" 'not the open pull request below it now'
on_layer cloud; edit lower.json '.head.repo.full_name = "x/r"'; no_carry "an open layer on a branch of a fork needs a new review" 'not the open pull request below it now'
on_layer cloud; edit lower.json ".head.sha = \"$M0\""; no_carry "an open layer whose diff starts at another commit needs a new review" 'does not start at the reviewed commit'
on_layer cloud; edit lower.json ".head.sha = \"$ONE_NEXT\""; carry
[ "$rc" -eq 4 ] && pass "carry: a new commit on the layer below keeps the record of an open layer" || bad "carry: new commit below (exit $rc): $out"
setup "$OLD" "$OLD" "$M0"; edit pull.json '.base.ref = "layer-one"'; no_carry "a review against main does not count for a layer" 'builds on another one now'
setup "$TWO_NEW" "$TWO" "$ONE" fits 2 "#5 $ONE"; cloud "$TWO" "$ONE" " (stacked on #5)"; carry --post
[ "$rc" -eq 0 ] && [ "$(paste -sd, "$T/posted")" = comment,label ] && grep -q 'no status review/codex: Codex ran in a cloud session' <<<"$out" \
	&& pass "carry: a layer that a cloud session reviewed becomes an approval, and the owner's machine sets no status for it" || bad "carry: cloud layer (exit $rc): $out"
for at in 2025-12-31T23:50:00Z 2025-12-31T23:55:00Z 2026-01-02T00:00:00Z; do
	setup "$GOOD" "$OLD" "$M0"; cloud "$OLD" "$M0"; status "$OLD" review/codex error "Codex review failed to run" "" "$at"
	no_carry "a gate status at $at on the reviewed commit counts more than the record from a cloud session" 'no gate status'
done
setup "$GOOD" "$OLD" "$M0"; cloud "$OLD" "$M0"; status "$OLD" review/codex error "Codex review failed to run" "" 2025-12-31T23:49:59Z; carry
[ "$rc" -eq 0 ] && pass "carry: a gate status before the start of the cloud session does not stop its record" || bad "carry: older status (exit $rc): $out"
setup "$GOOD" "$OLD" "$M0"; cloud "$OLD" "$M0"; edit comments.json '.[0].body += "\n\nMore."'; no_carry "text under the last line of a record from a cloud session does not count" 'no gate status'
setup "$GOOD" "$OLD" "$M0"; cloud "$EVIL" "$M0"; rm "$T/api/statuses-$OLD.json"; no_carry "a last line for another commit does not count" 'no gate status'
setup "$OLD" "$OLD" "$M0"; cloud "$OLD" "$M0"; events head_ref_force_pushed 2025-12-31T23:55:00Z; no_carry "a force push during a review in a cloud session stops the carry" 'was rewritten'
setup "$OLD" "$OLD" "$M0"; cloud "$OLD" "$M0"; edit comments.json '.[0].body |= sub("started 2025"; "started 2027")'; no_carry "a start after the record does not count" 'no gate status'
setup "$OLD" "$OLD" "$M0" needs-owner 3; cloud "$OLD" "$M0"; newer "$OLD" fits; edit comments.json '.[1].body = "<!-- agent:review -->\nThe Codex gate did not finish."'; no_carry "a run in a cloud session that failed voids the earlier record" 'does not parse'
setup "$OLD" "$OLD" "$M0"; cloud "$OLD" "$M0"; edit pull.json '.labels += [{name: "gate/codex-pending"}]'; no_carry "a run in a cloud session that did not finish stops the proof" 'asks for a review'
# Two runs at the same time in two places. The review of the first commit starts at 23:50 and ends last.
# other_run <sha> <time>: the record of another run in a cloud session, which leaves no status.
other_run() {
	jq --argjson b "$(record "$1" conflicts 2 "")" --arg at "$2" '. + [.[0] | .id = 9 | .html_url = "u9" | .created_at = $at | .updated_at = $at | .body = $b]' "$T/api/comments.json" > "$T/tmp" && mv "$T/tmp" "$T/api/comments.json"
}
for from in machine cloud; do
	for head in "$GOOD" "$OLD"; do
		setup "$head" "$OLD" "$M0"; [ "$from" = machine ] || cloud "$OLD" "$M0"
		other_run "$head" 2025-12-31T23:55:00Z; no_carry "the result of another run during the review stops the proof ($from, ${head:0:7})" 'another run of the gate ended'
	done
	edit comments.json '.[-1].body = "<!-- agent:review -->\nThe Codex gate did not finish."'; no_carry "another run that failed during the review stops the proof ($from)" 'another run of the gate ended'
	setup "$GOOD" "$OLD" "$M0"; [ "$from" = machine ] || cloud "$OLD" "$M0"
	edit comments.json '. + [.[0] | .id = 9 | .created_at = "2025-12-31T23:55:00Z" | .updated_at = .created_at | .body = "<!-- agent:review -->\nA record of another reviewer with an error."]'
	no_carry "a review comment from that time that does not parse is named as a possible cause ($from)" 'or a review comment from that time does not parse'
	setup "$GOOD" "$OLD" "$M0"; [ "$from" = machine ] || cloud "$OLD" "$M0"
	other_run "$OLD" 2025-12-31T23:49:59Z; carry
	[ "$rc" -eq 0 ] && pass "carry: the result of a run before the review does not stop the proof ($from)" || bad "carry: earlier run, $from (exit $rc): $out"
done

# Verdicts.
setup "$GOOD" "$OLD" "$M0" needs-owner 3; edit pull.json '.labels += [{name: "gate/owner"}]'; carry --post
if [ "$rc" -eq 3 ] && [ ! -f "$T/label" ] && [ "$(jq -r .state "$T/status.json")" = failure ] && grep -q 'needs-owner' "$T/comment.json" \
	&& [ "$(jq -r '.description | length <= 140' "$T/status.json")" = true ]; then
	pass "carry: needs-owner stays needs-owner"
else bad "carry: needs-owner (exit $rc): $out"; fi
setup "$GOOD" "$OLD" "$M0" conflicts; no_carry "conflicts is not carried" 'verdict conflicts'
setup "$GOOD" "$OLD" "$M0"; edit comments.json '.[0].body |= sub("\"tier\":2"; "\"tier\":2,\"builds_on\":\"eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee\"")'; carry --post
[ "$rc" -eq 0 ] && grep -q "$GOOD" "$T/comment.json" && grep -q 'builds_on.*eeeeeee' "$T/comment.json" && pass "carry: a delta review of the gate moves and still names the record below it" || bad "carry: delta review (exit $rc): $out"
setup "$GOOD" "$OLD" "$M0"; edit comments.json '.[0].body |= sub("\"tests\":\"present\""; "\"tests\":\"dev-dependencies\"")'
no_carry "dev-dependencies for a change of other files is no approval" 'is no approval'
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
setup "$GOOD" "$OLD" "$M0"; newer "$GOOD" conflicts; no_carry "a rejection on the head without a status does not bring back an older approval" 'verdict conflicts'
setup "$GOOD" "$OLD" "$M0"; newer "$GOOD" fits; no_carry "an approval on the head without a status does not count" 'no gate status'
setup "$GOOD" "$OLD" "$M0"; edit "statuses-$OLD.json" ".[0].description |= sub(\"rules .*\"; \"rules $OLD)\")"; no_carry "rules that are not on main do not count" 'is not on main'

# Results and labels that came after the record.
for state in error pending failure; do
	setup "$GOOD" "$OLD" "$M0"; status "$GOOD" review/codex "$state" "x" ""; no_carry "a head with the gate state $state keeps it" 'already ran on the later commit'
done
setup "$TWICE" "$OLD" "$M0"; status "$GOOD" review/codex-stack error "Codex record held: it looks like a secret" ""; no_carry "a held record on a commit between the two heads stays held" 'already ran on the later commit'
setup "$GOOD" "$OLD" "$M0"; edit pull.json '.labels += [{name: "gate/owner"}]'; no_carry "the label gate/owner stops an approval" 'gate/owner waits'
setup "$GOOD" "$OLD" "$M0"; edit pull.json '.labels += [{name: "gate/codex-changes"}]'; no_carry "the label gate/codex-changes stops an approval" 'gate/codex-changes waits'

# A record that is already on the head.
setup "$OLD" "$OLD" "$M0"; carry --post
[ "$rc" -eq 0 ] && [ ! -f "$T/posted" ] && grep -q 'is on the head' <<<"$out" && pass "carry: nothing to do for a record on the head" || bad "carry: on the head (exit $rc): $out"
edit pull.json '.labels += [{name: "gate/codex-approved"}]'; carry --post
[ "$rc" -eq 0 ] && [ ! -f "$T/posted" ] && pass "carry: the label of an approval on the head stays" || bad "carry: right label (exit $rc): $out"
setup "$OLD" "$OLD" "$M0" needs-owner 3; edit pull.json '.labels += [{name: "gate/codex-approved"}]'; carry
[ "$rc" -eq 3 ] && [ ! -f "$T/posted" ] && pass "carry: needs-owner on the head is no approval" || bad "carry: needs-owner on the head (exit $rc): $out"
carry --post
[ "$rc" -eq 3 ] && [ "$(cat "$T/posted")" = label ] && [ "$(cat "$T/label")" = gate/owner ] && [ "$(cat "$T/deleted")" = gate%2Fcodex-approved ] && pass "carry: --post corrects the label of an approval on a needs-owner record" || bad "carry: wrong label (exit $rc): $out"
for labels in '[{name: "gate/codex-changes"}]' '[{name: "gate/codex-approved"}, {name: "gate/codex-changes"}]'; do
	setup "$OLD" "$OLD" "$M0" needs-owner 3; edit pull.json ".labels += $labels"; no_carry "a hold on a needs-owner record on the head stays ($labels)" 'gate/codex-changes waits'
done
for name in owner codex-changes; do
	setup "$OLD" "$OLD" "$M0"; edit pull.json ".labels += [{name: \"gate/codex-approved\"}, {name: \"gate/$name\"}]"; no_carry "the label gate/$name stops the proof of a record on the head" "gate/$name waits"
done
setup "$OLD" "$OLD" "$M0" needs-owner 3; edit pull.json '.labels += [{name: "gate/codex-approved"}, {name: "gate/owner"}]'; carry --post
[ "$rc" -eq 3 ] && [ ! -f "$T/posted" ] && pass "carry: gate/owner beside the label of an approval stays on a needs-owner record" || bad "carry: two labels (exit $rc): $out"
# GitHub still reports the reviewed commit, and the branch is one commit ahead.
setup "$OLD" "$OLD" "$M0"; GH_STALE=$REWRITTEN no_carry "an old head in the answer of GitHub is no proof" "GitHub reports the head ${OLD:0:7}, but the branch is at ${REWRITTEN:0:7}" 2
# A branch whose name only ends with the one of the pull request, at the old head.
g push -q origin "$OLD:refs/heads/a/refs/heads/pr"
setup "$OLD" "$OLD" "$M0"; GH_STALE=$REWRITTEN no_carry "another branch with the same end of its name is not the head" "but the branch is at ${REWRITTEN:0:7}" 2
setup "$GOOD" "$OLD" "$M0"; carry; [ "$rc" -eq 0 ] && pass "carry: another branch with the same end of its name does not stop the proof" || bad "carry: branch name (exit $rc): $out"
git --git-dir="$T/origin.git" update-ref -d refs/heads/a/refs/heads/pr
setup "$OLD" "$OLD" "$M0"; status "$OLD" review/codex error "Codex approved, but the hand-over label failed" "$URL"; no_carry "a failed hand-over on the head is no success" 'no gate status'
setup "$OLD" "$OLD" "$M0" conflicts; no_carry "conflicts on the head is no success" 'verdict conflicts'

# A write that fails half way. The next run finishes it and posts no second comment.
for step in label status; do
	setup "$GOOD" "$OLD" "$M0"; GH_BREAK=$step carry --post; first=$rc
	carry --post
	if [ "$first" -eq 2 ] && [ "$rc" -eq 0 ] && [ "$(grep -c comment "$T/posted")" -eq 1 ] && [ "$(jq -r .state "$T/status.json")" = success ]; then
		pass "carry: a second run finishes a run that stopped at the $step"
	else bad "carry: resume $step (exit $first, $rc): $out"; fi
done

# A cloud session: no status, and a footer under the comment.
setup "$GOOD" "$OLD" "$M0"; GH_CLOUD=1 carry --post
if [ "$rc" -eq 0 ] && [ "$(paste -sd, "$T/posted")" = comment,label ] && [ "$(cat "$T/label")" = gate/codex-approved ] && grep -q 'no status review/codex: .*(HTTP 403)' <<<"$out"; then
	pass "carry: a refused status leaves the comment and the label, and the script says so"
	jq -r '.[1].body' "$T/api/comments.json" > "$T/comment.md"
	[ "$(node "$HERE/check-record.mjs" "$T/comment.md" --sha "$GOOD" | paste -sd ' ' -)" = 'Valid record. Counts as an approval. This is a carried record. Run carry-record.mjs <PR> on the head before the merge: it checks the record against the pull request.' ] \
		&& pass "record: check-record.mjs asks for the proof of a carried record" || bad "record: carried"
else bad "carry: refused status (exit $rc): $out"; fi
carry
[ "$rc" -eq 0 ] && grep -q 'The carried record is on the head' <<<"$out" && pass "carry: a call without --post proves a record without a status" || bad "carry: prove again (exit $rc): $out"
cp "$T/api/comments.json" "$T/carried.json"
carry --post; cp "$T/api/statuses-$GOOD.json" "$T/carried-status.json"
if [ "$rc" -eq 0 ] && [ "$(paste -sd, "$T/posted")" = "comment,label,label,status $GOOD" ] && [ "$(jq -r .target_url "$T/status.json")" = https://example.invalid/new ]; then
	pass "carry: a later run with write access adds the status and no second comment"
else bad "carry: late status (exit $rc): $out"; fi
# on_head <jq edit>: the head with a carried comment that this edit changes.
on_head() { setup "$GOOD" "$OLD" "$M0"; cp "$T/carried.json" "$T/api/comments.json"; edit comments.json "$1"; }
on_head '.[1].body |= sub("the change of this pull request is the same"; "it is fine")'; no_carry "a carried comment with another text does not count" 'another text than this script writes'
on_head '.[1].body += "\n\nMore."'; no_carry "text under a carried comment does not count" 'no gate status'
on_head '.[1].updated_at = "2026-02-09T00:00:00Z"'; no_carry "an edited carried comment does not count" 'was edited'
on_head '.[1].body |= sub("\"principle\":1,"; "")'; no_carry "an invalid carried comment does not count" 'is invalid'
for name in owner codex-changes; do
	on_head .; edit pull.json ".labels += [{name: \"gate/$name\"}]"; no_carry "the label gate/$name stops the proof of a carried comment" "gate/$name waits"
done
on_head '[.[1]]'; no_carry "a carried comment without the record of the gate does not count" 'no Codex record'
on_head '.'; jq --argjson b "$(record "$OLD" conflicts 2 "")" '.[0].body = $b' "$T/api/comments.json" > "$T/tmp"; mv "$T/tmp" "$T/api/comments.json"
no_carry "a carried comment does not hide a rejection below it" 'verdict conflicts'
# Somebody edits a rejection of the head into a carried comment and puts a second one on top. The status of the rejection stays.
on_head '.'; jq '[.[0]] + [.[1] | .id = 50 | .html_url = "u2" | .created_at = "2026-01-15T00:00:00Z" | .updated_at = "2026-01-16T00:00:00Z"] + [.[1]]' "$T/api/comments.json" > "$T/tmp"; mv "$T/tmp" "$T/api/comments.json"
status "$GOOD" review/codex failure "Codex: conflicts, no approval (base $M0, rules $M0)" u2; no_carry "a rejection that somebody edits into a carried comment stops the carry" 'was edited'
# The same edit in the second of the creation: the times are equal, so only the words of the status show the gate.
edit comments.json '.[1].updated_at = .[1].created_at'; no_carry "a rejection that becomes a carried comment in the same second stops the carry" 'already ran on the later commit'
# The carried comment has its status, and its text changes in the second of its creation. The status does not name the text.
for change in 'sub("the change of this pull request is the same"; "it is fine")' 'sub("\"risk\":\"none\""; "\"risk\":\"low\"")' 'sub("\"verdict\":\"fits\""; "\"verdict\":\"needs-owner\"")'; do
	setup "$GOOD" "$OLD" "$M0"; carry --post; first=$rc; rm "$T/posted"; carry; second=$rc; words=$out
	edit comments.json ".[1].body |= $change"
	if [ "$first$second" = 00 ] && grep -q 'The carried record is on the head' <<<"$words"; then no_carry "another text of a carried comment with its status does not count ($change)" 'another text than this script writes'
	else bad "carry: a carried comment with its status (exit $first, $second): $words"; fi
done
# Somebody deletes the carried comment of a commit between the two heads. Its status then looks like a result of the gate.
setup "$TWICE" "$OLD" "$M0"; status "$GOOD" review/codex success "Codex: fits, carried from ${OLD:0:7} (base $M1, rules $M2)" https://example.invalid/new
no_carry "a carried status without its comment stops the carry" 'already ran on the later commit'

# The same change of the text without the last line: the comment then looks like a record of the gate, and it cites less.
setup "$GOOD" "$OLD" "$M0"; carry --post; rm "$T/posted"
edit comments.json '.[1].body |= (sub("\\n---\\n_Carried to .*"; "") | sub("\\[\"R1.1\"\\]"; "[\"none\"]"))'
[ "$(jq -r '.[1].body' "$T/api/comments.json" | grep -c 'Carried to\|R1\.1')" -eq 0 ] && no_carry "a carried comment that lost its last line is no record of the gate" 'no gate status' || bad "carry: the edit of the last line"
# A status of the carry counts only with the comment that it names, for the same commit.
for change in '.[1].html_url = "https://example.invalid/other"' "(.[1].body |= gsub(\"$GOOD\"; \"$OLD\"))"; do
	setup "$GOOD" "$OLD" "$M0"; carry --post; rm "$T/posted"; edit pull.json ".head.sha = \"$TWICE\""; carry; first=$rc
	edit comments.json "$change"
	[ "$first" -eq 0 ] && no_carry "a carried status that belongs to another comment stops the carry ($change)" 'already ran on the later commit' || bad "carry: before the change (exit $first): $out"
done
setup "$GOOD" "$OLD" "$M0"; carry --post; FROM="$T/far" carry
[ "$rc" -eq 0 ] && grep -q 'The carried record is on the head' <<<"$out" && pass "carry: a clone that holds only main proves a carried head" || bad "carry: proof in a new clone (exit $rc): $out"

# The status of a carried record is no shortcut: a label stops its proof too, and a second --post writes nothing.
setup "$GOOD" "$OLD" "$M0"; carry --post; rm "$T/posted"; edit pull.json '.labels += [{name: "gate/codex-approved"}]'; carry --post
[ "$rc" -eq 0 ] && [ ! -f "$T/posted" ] && pass "carry: a second --post on a carried head with its status writes nothing" || bad "carry: second --post (exit $rc): $out"
edit pull.json '.labels += [{name: "gate/owner"}]'; no_carry "the label gate/owner stops the proof of a carried comment with its status" 'gate/owner waits'

# The gate starts on the head while the script runs.
setup "$GOOD" "$OLD" "$M0"; for n in 1 2; do rm -f "$T/reads"; echo '[]' > "$T/api/statuses-$GOOD.json"; GH_RACE=$n no_carry "a gate run that starts before the first write stops the carry (read $n)" 'the gate (already )?ran on'; done
# The proof without --post reads the pull request, the comments and the statuses of the head again as its last three calls. So it
# sees a gate run that starts before any call, a run in a cloud session that ends before any call but the last one, and a change of
# the pull request before any call but the last two.
# proof_sees <name> <event> <setup command...>: the events "gate" and "cloud" before each such call, another one after the first
# and before the last three.
proof_sees() {
	local name=$1 event=$2 at calls places missed=; shift 2
	"$@"; rm -f "$T/calls"; GH_AT=0 GH_EVENT=. carry; calls=$(grep -c . "$T/calls" || true)
	[ "$rc" -eq 0 ] && [ "$calls" -gt 2 ] || { bad "carry: proof before the events, $name (exit $rc, $calls calls): $out"; return; }
	case "$event" in gate) places=$(seq 1 "$calls") ;; cloud) places=$(seq 1 $((calls - 1))) ;; *) places="2 $((calls - 2))" ;; esac
	for at in $places; do
		"$@"; rm -f "$T/calls"; GH_AT=$at GH_EVENT=$event carry
		[ "$rc" -eq 1 ] || missed="$missed $at"
	done
	[ -z "$missed" ] && pass "carry: $name" || bad "carry: $name: the proof misses the event before call$missed of $calls"
}
proof_sees "a gate run at any time stops the proof of a carried record" gate on_head .
proof_sees "a gate run at any time stops the proof of a record on the head" gate setup "$OLD" "$OLD" "$M0"
proof_sees "a run in a cloud session that ends during the proof of a carried record stops it" cloud on_head .
proof_sees "a run in a cloud session that ends during the proof of a record on the head stops it" cloud setup "$OLD" "$OLD" "$M0"
proof_sees "a request for a review during the run stops the proof of a carried record" '.labels += [{name: "gate/codex-pending"}]' on_head .
proof_sees "the label of a person during the run stops the proof of a record on the head" '.labels += [{name: "gate/codex-changes"}]' setup "$OLD" "$OLD" "$M0"
proof_sees "a push during the run stops the proof of a carried record" ".head.sha = \"$EVIL\"" on_head .
# With --post the same three calls come before the first write.
setup "$GOOD" "$OLD" "$M0"; rm -f "$T/calls"; GH_AT=0 GH_EVENT=. carry; last=$(grep -c . "$T/calls"); rm "$T/calls"
GH_AT=$((last - 2)) GH_EVENT='.base.ref = "other"' no_carry "another base right before the first write stops the carry" 'the pull request changed meanwhile'
newest() { jq -r '.[0] | .state + " " + .description' "$T/api/statuses-$GOOD.json"; }
setup "$GOOD" "$OLD" "$M0"; GH_RACE=comment carry --post
[ "$rc" -eq 1 ] && [ "$(newest)" = 'error Codex: the gate ran at the same time as the carry' ] && grep -q 'Its result counts' <<<"$out" && pass "carry: a gate run between the check and the status takes the success back" || bad "carry: gate run during the writes (exit $rc, $(newest)): $out"
rm "$T/posted"; no_carry "the next run does not take the carried success for the result" 'already ran on the later commit'
# The whole gate run fits there. The status that takes the carried one back is no result of the gate, so the next proof reads
# the one of the gate. A run that failed leaves no record.
for end in "fits 0 success" "needs-owner 3 failure" "conflicts 1 failure" "none 1 error"; do
	read -r verdict want state <<<"$end"
	setup "$GOOD" "$OLD" "$M0"
	jq -n --arg s "$state" --arg d "Codex: $verdict (base $M1, rules $M2)" --argjson b "$(record "$GOOD" "$verdict" 2 "")" '
		{id: 2, html_url: "u2", author_association: "OWNER", created_at: "2026-01-03T00:00:00Z", updated_at: "2026-01-03T00:00:00Z", body: $b} as $c
		| {status: {context: "review/codex", state: $s, description: $d, target_url: "u2", created_at: $c.created_at}, comments: (if $s == "error" then [] else [$c] end)}' > "$T/ends.json"
	GH_RACE=comment GH_ENDS="$T/ends.json" carry --post; first="$rc $(newest)"; carry
	[ "$first" = '1 error Codex: the gate ran at the same time as the carry' ] && [ "$rc" -eq "$want" ] && pass "carry: a gate run that ends between the check and the status decides the next proof ($verdict: exit $want)" || bad "carry: ended gate run, $verdict (exit $first, then $rc): $out"
done
# Another carry already took the carried status back above that run.
setup "$GOOD" "$OLD" "$M0"; echo '{"status": {"context": "review/codex", "state": "error", "description": "Codex: the gate ran at the same time as the carry"}, "comments": []}' > "$T/ends.json"
GH_RACE=3 GH_ENDS="$T/ends.json" carry --post
[ "$rc" -eq 1 ] && [ "$(grep -c '^status' "$T/posted")" -eq 1 ] && pass "carry: a status that is taken back already is not taken back again" || bad "carry: taken back twice (exit $rc, $(paste -sd, "$T/posted")): $out"
setup "$GOOD" "$OLD" "$M0"; GH_RACE=3 carry --post
[ "$rc" -eq 1 ] && [ "$(newest)" = 'pending Codex review running' ] && pass "carry: the status of a later gate run stays the newest one" || bad "carry: gate run after the status (exit $rc, $(newest)): $out"
setup "$GOOD" "$OLD" "$M0"; GH_CLOUD=1 GH_RACE=comment carry --post
[ "$rc" -eq 1 ] && [ "$(newest)" = 'pending Codex review running' ] && pass "carry: a cloud session finds a gate run during its writes" || bad "carry: gate run, cloud (exit $rc, $(newest)): $out"
# The run is one for a layer, whose status has another context. It then does not replace the one of the carry.
setup "$GOOD" "$OLD" "$M0"; GH_CONTEXT=review/codex-stack GH_RACE=3 carry --post
[ "$rc" -eq 1 ] && [ "$(newest)" = 'error Codex: the gate ran at the same time as the carry' ] && pass "carry: a gate run with the status of a layer takes the success back" || bad "carry: gate run of a layer (exit $rc, $(newest)): $out"
# A run that stopped before it took its status back. The proof refuses the head all the same.
for state in pending failure success; do
	on_head .; status "$GOOD" review/codex "$state" "Codex: words of the gate" u2; status "$GOOD" review/codex success "Codex: fits, carried from ${OLD:0:7} (base $M1, rules $M2)" https://example.invalid/new
	no_carry "a carried status above a gate run hides nothing from the proof ($state)" 'already ran on the later commit'
done
# The same above a result that counts: the gate approved this head, or gave it to the owner.
for verdict in fits needs-owner; do
	setup "$GOOD" "$GOOD" "$M1" "$verdict"; status "$GOOD" review/codex success "Codex: fits, carried from ${OLD:0:7} (base $M1, rules $M2)" https://example.invalid/new
	carry --post; want=0; [ "$verdict" = fits ] || want=3
	[ "$rc" -eq "$want" ] && [ ! -f "$T/posted" ] && grep -q 'is on the head .*, with its status' <<<"$out" && pass "carry: a carried status above a result of the gate for the head does not void it ($verdict)" || bad "carry: carried status above $verdict (exit $rc): $out"
done
# The gate approves the head while the comment of a carry lands above its record.
setup "$GOOD" "$GOOD" "$M1"; jq '[.[1]]' "$T/carried.json" > "$T/late.json"; jq --slurpfile l "$T/late.json" '. + $l[0]' "$T/api/comments.json" > "$T/tmp"; mv "$T/tmp" "$T/api/comments.json"; carry
[ "$rc" -eq 0 ] && grep -q 'is on the head .*, with its status' <<<"$out" && pass "carry: a carried comment above a record of the gate for the head does not hide it" || bad "carry: comment above the gate record (exit $rc): $out"
# Another carry of the same head writes its comment and its status during the run. That is no run of the gate.
for at in 1 comments 2 3; do
	setup "$GOOD" "$OLD" "$M0"; GH_OTHER=$at carry --post; first=$rc
	[ "$at" != comments ] || { ! grep -q status "$T/posted" && pass "carry: the status that another carry just wrote is not written again"; } || bad "carry: a second status ($(paste -sd, "$T/posted"))"
	rm -f "$T/posted"; carry --post
	[ "$first$rc" = 00 ] && [ "$(newest)" = "success Codex: fits, carried from ${OLD:0:7} (base $M1, rules $M2)" ] && pass "carry: another carry at the same time is no run of the gate ($at)" || bad "carry: two carries, $at (exit $first, $rc, $(newest)): $out"
done
# Another refusal than the one of the cloud proxy.
setup "$GOOD" "$OLD" "$M0"; GH_FORBIDDEN=1 carry --post
[ "$rc" -eq 2 ] && grep -q 'Resource not accessible' <<<"$out" && pass "carry: a token that may not write a status is a failure" || bad "carry: forbidden status (exit $rc): $out"

# The label gate/codex-pending.
for head in "$GOOD" "$OLD"; do
	setup "$head" "$OLD" "$M0"; edit pull.json '.labels += [{name: "gate/codex-approved"}, {name: "gate/codex-pending"}]'
	no_carry "a request for a review stops the carry (${head:0:7})" 'asks for a review'
	carry; [ "$rc" -eq 1 ] && grep -q 'asks for a review' <<<"$out" && pass "carry: a request for a review stops the proof (${head:0:7})" || bad "carry: proof with a request (exit $rc): $out"
done
for late in codex-pending codex-changes owner; do
	setup "$GOOD" "$OLD" "$M0"; GH_LATE=gate/$late carry --post
	[ "$rc" -eq 0 ] && [ -f "$T/label" ] && [ ! -f "$T/deleted" ] && pass "carry: the label gate/$late that somebody sets during the run stays" || bad "carry: late label $late (exit $rc): $out"
done
setup "$GOOD" "$OLD" "$M0" needs-owner 3; edit pull.json '.labels += [{name: "gate/codex-approved"}]'; GH_LATE=gate/codex-pending carry --post
[ "$rc" -eq 3 ] && [ "$(cat "$T/label")" = gate/owner ] && [ "$(cat "$T/deleted")" = gate%2Fcodex-approved ] && pass "carry: only the label that the run read goes away" || bad "carry: replaced label (exit $rc): $out"

# The reviewer quotes the last line of a carried comment. The gate puts its own line after it.
setup "$GOOD" "$OLD" "$M0"; newer "$OLD" conflicts
edit comments.json '.[1].body += "\n\n---\n_Carried to `abcdef0` by `scripts/process/carry-record.mjs`._\n\n---\n_Codex review of `abcdef0`, run by `scripts/process/codex-gate.sh` on the owner'"'"'s machine._\n"'
no_carry "a record of the gate that quotes a carried comment stays a record of the gate" 'verdict conflicts'

# A later rejection on GOOD loses its first line, and the branch gets a new merge of the same two commits: neither shows it.
REBUILT=$(g commit-tree "$GOOD^{tree}" -p "$OLD" -p "$M1" -m rebuilt); push "$REBUILT:refs/heads/rebuilt"
hidden() { setup "$REBUILT" "$OLD" "$M0"; status "$GOOD" review/codex failure "Codex: conflicts, no approval (base $M0, rules $M0)" u2; }
for at in 2025-12-31T23:50:00Z 2026-01-05T00:00:00Z; do
	hidden; events head_ref_force_pushed "$at"; no_carry "a branch that was rewritten after the review started does not count ($at)" 'rewritten \(force push\) after the review'
	setup "$OLD" "$OLD" "$M0"; events head_ref_force_pushed "$at"; no_carry "a force push back to a head with its status does not count ($at)" 'rewritten \(force push\) after the review'
done
# Without a pending status the time of the record counts. The events can have more than one page.
hidden; edit "statuses-$OLD.json" 'map(select(.state != "pending"))'; events head_ref_force_pushed 2026-01-05T00:00:00Z
no_carry "a force push after a record without a pending status does not count" 'rewritten \(force push\) after the review'
hidden; events head_ref_force_pushed 2026-01-05T00:00:00Z; mv "$T/api/events.json" "$T/api/events-2.json"
jq -n '[range(100) | {event: "labeled", created_at: "2026-01-05T00:00:00Z"}]' > "$T/api/events.json"
no_carry "a force push on the second page of the events counts" 'rewritten \(force push\) after the review'
# Codex reviews the same commit again after a carry. The carried head has its status, and somebody deletes the new record.
for state in pending failure error; do
	setup "$GOOD" "$OLD" "$M0"; carry --post; first=$rc; rm "$T/posted"
	status "$OLD" review/codex "$state" "Codex: conflicts, no approval (base $M0, rules $M0)" u2 2026-01-05T00:00:00Z
	[ "$first" -eq 0 ] && no_carry "a later run on the reviewed commit ($state) stops a carried head with its status" 'is the newest one there' || bad "carry: before the later run (exit $first)"
done
# Codex approves the reviewed commit again after a carry. The carried comment below that record no longer explains its status.
setup "$GOOD" "$OLD" "$M0"; carry --post; first=$rc; rm "$T/posted"; edit pull.json ".head.sha = \"$TWICE\""
newer "$OLD" fits; edit comments.json '.[-1].created_at = "2026-02-05T00:00:00Z" | .[-1].updated_at = "2026-02-05T00:00:00Z"'
status "$OLD" review/codex pending "Codex review running" "" 2026-02-04T23:50:00Z
status "$OLD" review/codex success "Codex: fits (base $M0, rules $M0)" u2 2026-02-05T00:00:00Z
[ "$first" -eq 0 ] && no_carry "a carried comment below the newest record of the gate explains no status" 'already ran on the later commit' || bad "carry: before the second approval (exit $first)"
# An earlier run on the same commit failed, then somebody rewrote the branch, then the review ran. Its own start counts.
setup "$GOOD" "$OLD" "$M0"; edit "statuses-$OLD.json" '. + [{id: 90, context: "review/codex", state: "pending", description: "Codex review running", target_url: "", created_at: "2025-12-01T00:00:00Z"}]'
events head_ref_force_pushed 2025-12-15T00:00:00Z; carry
[ "$rc" -eq 0 ] && pass "carry: a force push before the last run of the gate does not count" || bad "carry: earlier run (exit $rc): $out"
# A rejected commit beside the reviewed one: the head holds both.
SIBLING=$(g commit-tree "$OLD^{tree}" -p "$M0" -m sibling); BOTH=$(g commit-tree "$GOOD^{tree}" -p "$SIBLING" -p "$GOOD" -m both); push "$BOTH:refs/heads/both"
setup "$BOTH" "$OLD" "$M0"; status "$SIBLING" review/codex failure "Codex: conflicts, no approval (base $M0, rules $M0)" u2
no_carry "a rejection on a commit beside the reviewed one stops the carry" 'already ran on the later commit'
for event in "head_ref_force_pushed 2025-12-31T23:49:59Z" "base_ref_changed 2026-01-05T00:00:00Z"; do
	setup "$GOOD" "$OLD" "$M0"; events $event; carry --post
	[ "$rc" -eq 0 ] && [ -f "$T/posted" ] && pass "carry: the event $event does not stop the carry" || bad "carry: event $event (exit $rc): $out"
done

setup "$GOOD" "$OLD" "$M0"; edit pull.json '.base.ref = "layer-one"'; no_carry "a layer of an open stack waits for the layer below" 'Merge the lower pull request first'
setup "$GOOD" "$OLD" "$M0"; edit pull.json '.head.repo.full_name = "x/r"'; no_carry "a fork head is refused" 'outside this repository'
setup "$GOOD" "$OLD" "$M0"; edit pull.json '.state = "closed"'; no_carry "a closed pull request is refused" 'not open'
setup "$GOOD" "$OLD" "$M0"; for copy in mine mine2 mine3; do FROM="$T/$copy" no_carry "a changed copy of the script is refused ($copy)" 'Run the script from a checkout of main' 2; done
setup "$GOOD" "$OLD" "$M0"; FROM="$T/shallow" carry
[ "$rc" -eq 0 ] && pass "carry: a clone with a cut history gets its history first" || bad "carry: shallow clone (exit $rc): $out"
rc=0; node "$HERE/carry-record.mjs" 7x >/dev/null 2>&1 || rc=$?
[ "$rc" -eq 2 ] && pass "carry: usage" || bad "carry: usage (exit $rc)"

# From here main moves on. Each block builds on the one before.
# A stack whose lower layer gets a fix after the review. The fix commit has its own result, and the upper layer merges it.
g checkout -q -b low main; echo safe > "$T/wt/src/helper.js"; LOW=$(commit low)
g checkout -q -b high; echo high > "$T/wt/src/high.js"; HIGH=$(commit high)
g checkout -q low; echo changed > "$T/wt/src/helper.js"; echo new > "$T/wt/src/first.js"; LOW_FIX=$(commit fix)
g checkout -q -b high-new "$HIGH"; g merge -q -m merge low
g checkout -q main; g merge -q --squash low >/dev/null; M3=$(commit "squash low")
g checkout -q high-new; g merge -q -m merge main >/dev/null; HIGH_NEW=$(g rev-parse HEAD)
push --all
LOWER=$M3 setup "$HIGH_NEW" "$HIGH" "$LOW" fits 2 "#5 $LOW"; status "$LOW_FIX" review/codex success "Codex: fits" "u5"; carry --post
jq -r .body "$T/comment.json" > "$T/comment.md" 2>/dev/null || true
if [ "$rc" -eq 0 ] && grep -q '^- Not verified: the layer below (#5) has another content .*: src/first.js, src/helper.js\. ' "$T/comment.md" \
	&& [ "$(sed -n 3p "$T/comment.md" | jq -c .unverified | grep -c 'src/helper.js')" -eq 1 ] && node "$HERE/check-record.mjs" "$T/comment.md" --sha "$HIGH_NEW" | grep -q 'Counts as an approval'; then
	pass "carry: the record names each file of the layer below that changed after the review, and a result of that layer does not stop it"
else bad "carry: changed lower layer (exit $rc): $out"; fi

# A second merge of main. The proof starts at the record of the gate again, with or without a status of the first carry.
g checkout -q -b again "$GOOD"; g merge -q -m merge main >/dev/null; AGAIN=$(g rev-parse HEAD); push again
for cloud in 1 ""; do
	setup "$GOOD" "$OLD" "$M0"; GH_CLOUD=$cloud carry --post; first=$rc
	edit pull.json ".head.sha = \"$AGAIN\""; GH_CLOUD=$cloud carry --post
	if [ "$first" -eq 0 ] && [ "$rc" -eq 0 ] && [ "$(grep -c comment "$T/posted")" -eq 2 ] && jq -r .body "$T/comment.json" | grep -q "the merge of $M3 and the reviewed change $M0..$OLD" \
		&& jq -r .body "$T/comment.json" | grep -qF "($URL)"; then
		pass "carry: a second merge of main moves the record again (cloud: ${cloud:-0})"
	else bad "carry: second carry, cloud ${cloud:-0} (exit $first, $rc): $out"; fi
	# A force push takes the branch back to the first merge.
	edit pull.json ".head.sha = \"$GOOD\""; events head_ref_force_pushed 2026-02-03T00:00:00Z; GH_CLOUD=$cloud carry --post
	[ "$rc" -eq 1 ] && [ "$(grep -c comment "$T/posted")" -eq 2 ] && grep -q 'was rewritten' <<<"$out" && pass "carry: a branch that goes back to an earlier carried head does not count (cloud: ${cloud:-0})" || bad "carry: back to the first merge, cloud ${cloud:-0} (exit $rc): $out"
done
rm "$T/posted" "$T/api/events.json"; edit pull.json ".head.sha = \"$TWICE\""; status "$GOOD" review/codex pending "Codex review running" ""
no_carry "a gate run on a head with a carried status stops the next carry" 'already ran on the later commit'

# main gets a release. A clean merge puts the entry of an open pull request under the new version.
g checkout -q -b tail main; changelog main zero tail; TAIL=$(commit tail)
g checkout -q -b release main
printf '# Changelog\n\n## [Unreleased]\n\n## [1.1.0]\n\n- main\n- zero\n\n## [1.0.0]\n\n- First.\n' > "$T/wt/CHANGELOG.md"; RELEASE=$(commit release)
g checkout -q main; echo again > "$T/wt/src/other.js"; M4=$(commit main4)
g checkout -q -b release-new release; g merge -q -m merge main >/dev/null; RELEASE_NEW=$(g rev-parse HEAD)
push --all
setup "$RELEASE_NEW" "$RELEASE" "$M3"; carry
[ "$rc" -eq 0 ] && pass "carry: a release keeps its change of the released sections" || bad "carry: release (exit $rc): $out"
g checkout -q main; g merge -q --squash release >/dev/null 2>&1; commit "squash release" >/dev/null
g checkout -q -b tail-new tail; g merge -q -m merge main >/dev/null; TAIL_NEW=$(g rev-parse HEAD)
printf '# Changelog\n\n## [Unreleased]\n\n- tail\n\n## [1.1.0]\n\n- main\n- zero\n\n## [1.0.0]\n\n- First.\n' > "$T/wt/CHANGELOG.md"; g add -A; TAIL_FIXED=$(commit "move the entry")
push --all
setup "$TAIL_NEW" "$TAIL" "$M3"; no_carry "a clean merge that puts the entry under a new release does not count" 'outside the section \[Unreleased\]'
setup "$TAIL_FIXED" "$TAIL" "$M3"; carry
[ "$rc" -eq 0 ] && pass "carry: the entry back under Unreleased counts" || bad "carry: moved entry (exit $rc): $out"

# main itself holds a merge commit, and the branch merged both of its parents one by one.
g checkout -q -b side main; echo side > "$T/wt/src/side.js"; SIDE=$(commit side)
g checkout -q main; echo five > "$T/wt/src/five.js"; M5=$(commit main5)
g checkout -q -b cross "$TAIL_FIXED"; g merge -q -m merge "$SIDE" >/dev/null; g merge -q -m merge "$M5" >/dev/null; CROSS=$(g rev-parse HEAD)
g checkout -q main; g merge -q --no-ff -m merge side; push --all
setup "$CROSS" "$TAIL" "$M3"; no_carry "two merge bases with main are refused" 'has 2 merge bases'
# main holds the layer below without a squash. The layer keeps its head, and it still needs a merge of main.
g checkout -q -b on-side side; echo on-side > "$T/wt/src/on-side.js"; ON_SIDE=$(commit on-side); push --all; g checkout -q main
LOWER=$SIDE setup "$ON_SIDE" "$ON_SIDE" "$SIDE" fits 2 "#5 $SIDE"; no_carry "a layer that keeps its head waits for a merge of main" 'still the reviewed commit. Merge main into the branch first'

# main splits a folder into two. The pull request adds a file there, and git names no file for that conflict.
# Both also add an entry to the changelog, a conflict that alone does not stop the carry.
entry() { awk -v e="$1" '{ print } /^## \[Unreleased\]/ { print ""; print "- " e }' "$T/wt/CHANGELOG.md" > "$T/tmp"; cat "$T/tmp" > "$T/wt/CHANGELOG.md"; }
g checkout -q main; mkdir "$T/wt/src/d"; for n in 1 2 3 4; do block "d$n" > "$T/wt/src/d/$n.js"; done; M6=$(commit folder)
g checkout -q -b split; echo mine > "$T/wt/src/d/mine.js"; entry split; SPLIT=$(commit mine)
g checkout -q main; mkdir "$T/wt/src/e" "$T/wt/src/h"; for n in 1 2 3 4; do to=e; [ "$n" -le 2 ] || to=h; g mv "src/d/$n.js" "src/$to/part-$n.js"; echo more >> "$T/wt/src/$to/part-$n.js"; done; entry folder; commit "split folder" >/dev/null
g checkout -q -b split-new "$SPLIT"; g merge -q --no-commit main >/dev/null 2>&1 || true; g checkout -q main -- CHANGELOG.md; entry split; SPLIT_NEW=$(commit merge)
push --all; g checkout -q main
setup "$SPLIT_NEW" "$SPLIT" "$M6"; no_carry "a conflict that names no file needs Codex again" 'src/d: the merge has a conflict'
# git 2.43 ignores merge.renames here, so that case only tells something with a git that reads it.
for setting in directoryRenames=false renameLimit=1 renames=false; do
	git -C "$T/run" config "merge.${setting%=*}" "${setting#*=}"; no_carry "the setting merge.$setting of the clone does not hide that conflict" 'src/d: the merge has a conflict'
	git -C "$T/run" config --unset "merge.${setting%=*}"
done
# main changes the line ends of a file, and the pull request changes one of its lines.
g checkout -q -b ends main; printf 'one\r\ntwo\r\nthree\r\n' > "$T/wt/src/ends.js"; M8=$(commit "windows line ends")
g checkout -q -b ends-mine; printf 'one\r\nmine\r\nthree\r\n' > "$T/wt/src/ends.js"; ENDS=$(commit mine)
g checkout -q main; g merge -q ends; printf 'one\ntwo\nthree\n' > "$T/wt/src/ends.js"; commit "unix line ends" >/dev/null
g checkout -q -b ends-new "$ENDS"; g merge -q --no-commit main >/dev/null 2>&1 || true; printf 'one\nmine\nthree\n' > "$T/wt/src/ends.js"; ENDS_NEW=$(commit merge)
push --all; g checkout -q main
git -C "$T/run" config merge.renormalize true; git -C "$T/run" config core.autocrlf input
setup "$ENDS_NEW" "$ENDS" "$M8"; no_carry "the setting merge.renormalize of the clone does not hide a conflict" 'src/ends.js: the merge has a conflict'
git -C "$T/run" config --unset merge.renormalize; git -C "$T/run" config --unset core.autocrlf
# main moves all files of a folder to the root, where the changelog is, and the pull request adds a file with the name of the changelog there.
g checkout -q -b flat main; mkdir "$T/wt/r"; for n in 1 2 3; do block "r$n" > "$T/wt/r/$n.js"; done; M7=$(commit "folder r")
g checkout -q -b flat-mine; echo mine > "$T/wt/r/CHANGELOG.md"; entry flat; FLAT=$(commit mine)
g checkout -q main; g merge -q flat; g mv r/1.js r/2.js r/3.js .; entry root; commit "no folder r" >/dev/null
g checkout -q -b flat-new "$FLAT"; g merge -q --no-commit main >/dev/null 2>&1 || true; g checkout -q main -- CHANGELOG.md; entry flat; FLAT_NEW=$(commit merge)
push --all; g checkout -q main
setup "$FLAT_NEW" "$FLAT" "$M7"; no_carry "a conflict about the changelog and another file needs Codex again" 'r/CHANGELOG.md: the merge has a conflict'

# main holds another pull request with its commits and with their results.
g checkout -q -b other main; echo other > "$T/wt/src/other-pr.js"; OTHER=$(commit other)
g checkout -q -b mine main; echo mine > "$T/wt/src/mine.js"; MINE=$(commit mine); BEFORE=$(g rev-parse main)
g checkout -q main; g merge -q --no-ff -m merge other; g checkout -q -b mine-new "$MINE"; g merge -q -m merge main >/dev/null; MINE_NEW=$(g rev-parse HEAD)
push --all; g checkout -q main
setup "$MINE_NEW" "$MINE" "$BEFORE"; status "$OTHER" review/codex success "Codex: fits (base $BEFORE, rules $M0)" u2; carry
[ "$rc" -eq 0 ] && pass "carry: a result on a commit of main does not count" || bad "carry: commit of main (exit $rc): $out"

# main changes a rule after the review.
printf -- '- R1.1 One.\n- R1.2 New.\n- R1.3 Three.\n' > "$T/wt/docs/specification.md"; commit spec >/dev/null; push --all
setup "$GOOD" "$OLD" "$M0"; carry
[ "$rc" -eq 0 ] && pass "carry: a change of a requirement that the record does not cite does not stop it" || bad "carry: other requirement (exit $rc): $out"
printf -- '- R1.1 One.\n  With a new line.\n- R1.2 New.\n' > "$T/wt/docs/specification.md"; BEFORE=$(g rev-parse main); commit spec >/dev/null; push --all
setup "$GOOD" "$OLD" "$M0"; no_carry "a new text of a cited requirement needs Codex again" 'a cited requirement \(R1.1\) changed on main'
on_head .; status "$GOOD" review/codex success "Codex: fits, carried from ${OLD:0:7} (base $M1, rules $M2)" https://example.invalid/new
no_carry "a carried record with its status needs Codex again too" 'a cited requirement \(R1.1\) changed on main'
push "$BEFORE:refs/tags/main"
rm -rf "$T/run"; git clone -q --no-tags --single-branch "$T/origin.git" "$T/run"; git -C "$T/run" update-ref refs/remotes/origin/main "$BEFORE"
no_carry "a tag named main does not hide the new main" 'a cited requirement \(R1.1\) changed on main'
push :refs/tags/main
echo 'new rule' > "$T/wt/DESIGN.md"; commit rule >/dev/null; push --all
setup "$GOOD" "$OLD" "$M0"; no_carry "a rule file that changed on main since the review needs Codex again" 'rules changed on main since the review: DESIGN.md'

# The pull request takes the design file out of its own configuration.
g checkout -q -b conf "$M0"; echo 'spec = docs/specification.md' > "$T/wt/.agent/project.conf"; CONF=$(commit conf)
merged conf-new "$CONF" true; CONF_NEW=$(commit merge); push conf conf-new
setup "$CONF_NEW" "$CONF" "$M0"; no_carry "the configuration of the pull request does not count" 'rules changed on main since the review: DESIGN.md'

exit "$fail"
