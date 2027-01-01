# Codex gate

The Codex review of a pull request runs on the owner's machine or in a cloud session that the owner signed in to Codex (`docs/process.md`, section 5). The scripts in `scripts/process/` run the review itself without a person in the loop. The owner approves the runs: on the owner's machine each run ("Daily run"), in a cloud session all queue runs of that session with the sign-in ("Run it in a cloud session"). The design comes from `portadesign/portadesign-mcp` (`scripts/agent/codex-gate.sh`, `codex-queue.sh`, `gate-label.sh`).

## What runs where

| Step | Who | Where |
| --- | --- | --- |
| Open a draft pull request, wait for green CI (a pending status `owner-paths` or `tier-3-gate` counts as green), post the Claude record | The agent that opened the pull request | Cloud session |
| Set `gate/codex-pending` (`scripts/process/gate-label.sh <PR> codex-pending`, or the label in GitHub) | The same agent | Cloud session |
| Review every `gate/codex-pending` pull request with green CI | `scripts/process/codex-queue.sh` | Owner's machine, or a cloud session with a Codex sign-in |
| Post the review record and set the commit status `review/codex` (a cloud session cannot set it) | `scripts/process/codex-gate.sh` | The same place |
| Move the record to a new head when the change is the same (`scripts/process/carry-record.mjs`, from a checkout of `main`) | The agent that opened the pull request; `scripts/process/codex-queue.sh` for a head without a `success` or `pending` status | Cloud session; the place where the queue runs |
| Fix or rebut each finding, push, set `gate/codex-pending` again | The agent that opened the pull request | Cloud session |

The cloud agent learns the verdict from the record comment on its watched pull request. Nobody copies a record by hand.

## Rules the scripts keep

- Codex runs with `codex exec --ignore-user-config --model <codex_model> --effort <low, medium or high> -s workspace-write -c approval_policy="never" -c sandbox_workspace_write.network_access=false`. The flag pins the network off. `config.toml` of the user does not change a review and stays as it is. The sign-in still comes from `CODEX_HOME`. A try with Codex 0.180.0 on macOS kept the sandbox: a write outside the worktree and a network call both failed, and Codex refused a `.codex/config.toml` in the worktree. An older Codex without these flags fails, and the gate then sets `error`.
- Before the first status the gate asks `ci-state.sh` for the CI result of the head SHA. When a check is red, still runs or is missing, or a required check was skipped, no review starts.
- `review-plan.mjs` decides the effort and the scope (`docs/process.md`, section 4, "Size of a review"). When it fails, or its plan is for another commit, the review is full with high effort and the whole specification. Run the gate again on the same head to get a full review in place of a delta review.
- `hand-diff.sh` writes the diff and the list of files. Above 200,000 bytes the patch leaves out large files and the list names them. The prompt marks the diff, the list and the CI result as untrusted input.
- The prompt holds `scripts/process/codex-review-prompt.md`, the base branch and the head SHA. It holds no pull request title, body or comment (`docs/process.md`, section 4, reviewer rule 1). A delta review has one exception: a file with the last record of Codex itself.
- Codex runs with `project_doc_max_bytes=0`, so it loads no `AGENTS.md` of the PR head by itself. The queue cleans the shared worktree before each pull request.
- The specification, `.agent/project.conf`, the review instruction (`docs/skills/vision-check.md`, `docs/process.md`, `docs/vision.md`, `AGENTS.md`) and, for interface work, the design files (`design_files`, #596) come from the default branch, also for a layer of a stack. The gate reads all of them from one commit and names that commit in the status (`rules <SHA>`), or in a cloud session in the last line of the record. A change cannot add its own R-number or rewrite its own review.
- The queue runs `setup` in the PR worktree outside the Codex sandbox. Here it is `npm ci --ignore-scripts`, so no install script of the PR head runs. A head that changes a setup input (`setup_inputs`: the package files, a shrinkwrap and `.npmrc`) gets the trusted setup at the commit of `main` that the queue fetched at its start, then `setup_untrusted` (here: nothing). So no `.npmrc` of a PR head can send a token of the owner's shell to another registry. The queue reviews only heads in this repository, never a fork head.
- The gate does not run when a file in `scripts/process/` differs from the default branch. This check is a part of the gate, so a change of `codex-gate.sh` could remove it. Start the gate and the queue only from a checkout of `main`, never from the branch of a pull request. The gate also refuses scripts that the Codex sandbox can write: in the reviewed worktree, `TMPDIR`, `/tmp` or `/private/tmp`. The queue does nothing when its checkout is not at the newest commit of `main`, because its trusted setup comes from there.
- The gate does not start Codex when it cannot set its first status. A cloud session is the one exception ("Run it in a cloud session").
- The gate reviews a PR against the default branch, or a layer of a stack that ends there ("Stacks" below). It reviews only a head in this repository. It refuses any other base.
- Codex runs with a clean environment (`env -i`): `PATH`, the locale, `TMPDIR`, the proxy and certificate variables, `CODEX_HOME` (default `~/.codex`, the Codex sign-in) and an empty temporary `HOME`. No `GH_TOKEN` or `NPM_TOKEN` of the shell reaches a test of the PR head, and `~/.config/gh`, `~/.npmrc` and `~/.ssh` are not under its `HOME` (#424). `CODEX_GATE_KEEP_ENV` adds names; a test of the PR head can read each one, so it never names a token.
- Known limit (#424): the sandbox still allows a read by an absolute path, also of `CODEX_HOME/auth.json`, which Codex needs to sign in. A separate OS user or a container for the queue, such as a cloud session, keeps the other files of the owner out of reach, but not `auth.json`. The owner decides on a stronger separation.
- Before it posts, the gate scans the record for secrets: token patterns (`ghp_`, `github_pat_`, `npm_`, `sk-`, `xox?-`, `AKIA`, a JWT, a private key block) and the literal secrets of the machine (the token of `gh auth token`, every string of 20 or more characters in `CODEX_HOME/auth.json`, the user part of a kept proxy URL such as `user:password@host`, and the password alone; the user part ends at the last `@`). A gh token or a string of `auth.json` under 20 characters, and a proxy user part or password under 8 characters, is not scanned. The literals stay in memory and reach `grep` through a pipe (#546). It scans the record as posted and a flat copy: the record and the decoded strings of the result, without white space and format characters (zero-width characters, soft hyphen). The `sk-` pattern needs a word boundary before the key, so a key glued to a word is not caught. On a match it posts no record, sets `review/codex` to `error` and the label `gate/owner`, and never prints the match. In a cloud session a comment that voids the earlier records takes the place of the status. When GitHub refuses that comment, the gate sets `gate/codex-changes` beside `gate/owner`, so no earlier record counts. The queue does not review the pull request again: the owner reads the PR head first and then sets `gate/codex-pending`. When GitHub refuses a label too, `gate/codex-pending` can stay. Then the gate names the labels to set and to remove by hand before the next queue run. The scan catches an accidental leak. It does not catch a deliberate encoding (base64, reversed text).
- The sandbox can write the worktree, `TMPDIR` and `/tmp`, and a process of the PR head can outlive `codex exec` (#546). So the gate keeps its files (prompt, base copies, result, record) in `CODEX_GATE_DIR`, default `~/.cache/test-kit-codex-gate`, mode 700. It refuses a folder under the worktree, `TMPDIR`, `/tmp` or `/private/tmp`. `CODEX_GATE_SANDBOX_ROOTS` replaces that list except the worktree; only the test script sets it. Codex writes its result there from outside the sandbox. Only the empty `HOME` of Codex stays in `TMPDIR`. The secret scan passes the record to `grep` through a pipe, not a here-string, so no copy goes to `TMPDIR`. The gate reads the record and the specification copy into memory before the check. `check-record.mjs` reads these copies through a pipe, not from the files. The gate scans and posts the same copy and takes the verdict from it. It posts no record when the record file changed after the check. Each step of the secret scan fails closed: after an error (also a failed `gh auth token`) the gate posts no record. In both cases it sets `review/codex` to `error`. In a cloud session a comment that voids the earlier records takes the place of the status.
- The gate posts at most 20 findings of at most 500 characters each. It also prints each entry of `unverified`, with the same limits, so a person sees what the reviewer did not check or what the diff leaves out.
- `mode`, `reviewer`, `sha`, `layer` and `builds_on` come from the script, never from the model. In a delta review the script also keeps the higher tier and all requirements of the earlier record.
- `check-record.mjs` checks the record before it is posted. An invalid record is not posted. On the owner's machine the status is then `error` and the label stays. In a cloud session a comment that voids the earlier records takes the place of the status, and the label is `gate/codex-pending`.
- A reviewer that changes a tracked file fails the gate.
- The queue reviews a head only when the newest run of each check name on it is green. The pending commit statuses `owner-paths` and `tier-3-gate` do not count here: they wait for the label `owner-approved`, and the owner decides after the reviews. A push after an approval voids it. The queue then runs `carry-record.mjs --post`. It reviews the new head when the record does not move (exit 1) or the script cannot finish (exit 2). It leaves the pull request out when `gate/codex-changes` or `gate/owner` stands beside `gate/codex-approved` ("Labels"). A dry run asks without `--post`. A pull request that also has `gate/codex-pending` gets its review without that question. When somebody sets that label after the queue made its list, the script stops for it, and Codex reviews the pull request in this run. This also holds while the script runs, up to its last check ("Carry a record"). When the label comes after that check and the record still counts, the label stays for the next run.

## Stacks

A stack is a chain of pull requests. The lowest one targets the default branch. The base of each other one is the head branch of the pull request below it. One queue run reviews all layers, so the owner approves one run, not one run for each layer. A layer can still need a second Codex review, for the reasons in "Carry a record".

- The agent sets `gate/codex-pending` on each layer that has green CI and a Claude record.
- The gate follows the chain through the open pull requests of this repository, at most 10. It refuses a chain with a fork, a loop, a base branch without exactly one open pull request, or an end that is not the default branch. It also refuses a head that has more than one merge base with the layer below.
- Codex reviews the diff of the layer against the layer below. The prompt says so and names no title and no text of the other pull request, only its number.
- The record of a layer holds the field `layer`: the number of the pull request below and the start commit of the reviewed diff. `check-record.mjs` then says "Not an approval", because the diff against the default branch still holds the layers below. The flag `--layer` checks the record as the review of a layer.
- The status of a layer has the context `review/codex-stack`, not `review/codex`. Neither the record nor the status allows a merge into the default branch. They count after a carry.
- The queue does not review a layer with a green `review/codex-stack` again when the layer below it changes. The label `gate/codex-approved` stays. A layer without that status, such as one from a cloud session, gets the check of `carry-record.mjs` in each queue run. The queue reviews it again when its diff no longer starts at the reviewed commit (for example after a force push of the layer below). When the pull request below it is merged or closed and the base of the layer is still the old branch, the gate refuses the layer, and its label is then `gate/codex-pending`. So change the base before the next queue run. The carry compares the content after the merge of the layer below, and it refuses when the change of the layer is not the same.
- When the base of a layer moves to another pull request, set `gate/codex-pending` again. The queue skips a layer with a green `review/codex-stack`, so it does not see that the diff is now another one. It sees it for a layer that has no such status, such as one that only a cloud session reviewed.
- A layer that cites an R-number which only a lower layer adds gets no record: the specification comes from the default branch. Do not set `gate/codex-pending` on it before the specification is merged. The label stays after the failed check, so each queue run would review the layer again.
- After the merge of the layer below: set the base to the default branch, merge the default branch into the layer, and carry the record. Do this before the next queue run: the queue reviews the old head of a layer again when its base is already the default branch. Do not rebase the layer (`gh stack rebase`, `gh stack sync`): a rebase rewrites the reviewed commit, and the carry refuses.

## Carry a record

A merge of `main` changes the head SHA and voids the record. The change of the pull request is often still the same. `node scripts/process/carry-record.mjs <PR>` tells whether it is. With `--post` it posts a new Codex record for the new head and sets the label. It also sets `review/codex` when Codex ran on the owner's machine and GitHub accepts the status. Codex does not run, so the owner approves no run. The script needs git 2.41 or newer.

The script does the merge again. It takes the diff that Codex reviewed (the start commit is in the status of the gate, or in the record when Codex ran in a cloud session) and merges it with the commit of `main` that the new head holds. The new head must hold the same files, with the same bytes and modes, as this merge. So a conflict that a person or an agent resolved in a code file sends the pull request back to the queue.

`CHANGELOG.md` is the one exception, because each pull request adds its line at the same place. There the new head must hold:

- the text of `main`, without a change outside the section `[Unreleased]`,
- the same added and removed entries as the reviewed diff. Each one is one line that starts with `- `. The second line of a longer entry could move under another entry. A longer entry of `main` must keep its lines together. Blank lines and the group headings (`### Added`, `### Changed`, `### Deprecated`, `### Removed`, `### Fixed`, `### Security`) do not count. Any other `### ` heading that the pull request adds or removes must be the same in both diffs. The script does not compare under which heading an entry stands.

This also holds after a merge without a conflict: git can put an entry under a version that `main` released meanwhile. Then move the entry back to `[Unreleased]`. A pull request that changes a released section on purpose, such as a release, must equal the merge of git.

The script also refuses to move a record when:

- the newest Codex record is not valid, was edited, or says `conflicts`, or it says `fits` with a blocker. A newer review comment that does not parse also stops the script, because it can be a Codex record. An older record never takes the place of a newer one. A comment of a person who is not the owner or a collaborator is ignored.
- the newest gate status of the reviewed commit does not belong to that record, or it does not name the start commit and the rules commit (a status from before this rule names neither). A record from a cloud session has no status. It names both commits and the start of the review itself ("Run it in a cloud session"). Then a gate status that is not older than that start stops the script. A later gate run on the same commit, also one that failed or still runs, replaces the record,
- the gate ran on a commit between the reviewed one and the new head, with any result. This holds also for a record that the secret scan stopped, and for a result of the owner's machine on the commits of another pull request that the branch merged. A run in a cloud session for another pull request leaves no status, so the script does not see it. Three results do not count: one on a commit that `main` holds; for the record of a layer, one on a commit that does not hold the reviewed one, such as a commit of the layer below; and a status that this script set, as long as its carried comment stands above the newest record of the gate,
- another run of the gate posted its record or its failure on this pull request while the review ran, for example in a cloud session and on the owner's machine at the same time. A run in a cloud session leaves only this comment. A review comment from that time that does not parse stops the script too, because it can be such a failure,
- the branch was rewritten after the review started (force push). A later result of the gate can then be on a commit that the branch no longer holds. This holds also for a record with its status on the head,
- the label `gate/codex-pending` is on the pull request: somebody asked for a review, or a review in a cloud session runs or did not finish. This holds also for the proof without `--post`. Remove the label by hand only when the carried record replaces a request and no review started after that request. After a review that did not finish, run the gate again,
- the record is a delta review. It holds only for the commits that it names. Set `gate/codex-pending`: the next review is a full one,
- the label `gate/codex-changes` is on the pull request, or `gate/owner` is on it and the record is an approval. This holds also for a record of the gate on the head,
- a rule file changed on `main` since the review: the review instruction, `.agent/project.conf` or a design file,
- the specification of a requirement that the record cites changed on `main` since the review: a list item or a section that names its R-number. The section "Verification status" does not count, because it only reports. Other changes of the specification do not count, because the new Claude review reads the whole specification,
- the record reviews a layer, and the new head does not hold the merge of the layer below into `main`. The reviewed commit itself is never enough: merge `main` into the branch first,
- the new head does not hold the reviewed commit, or it has more than one merge base with `main`,
- the pull request is closed, has a fork head, or does not target the default branch. For a layer whose head Codex reviewed itself, the script carries nothing and tells the result: exit 4 for an approval, exit 3 for `needs-owner`. It first checks that the same pull request is still below the layer, and that the diff still starts at the reviewed commit.

When the layer below reached `main` with another content than Codex read, the new record names these files in `unverified`. The Claude reviewer of the new head reads them. In a stack of three or more layers, the record does not name a file that only a layer further down touched after the review.

The script does not run (exit 2) when its own files differ from the files of `main`. Run it from a checkout of `main`. A pull request that changes the script then cannot judge itself.

A carried `needs-owner` record stays `needs-owner`. The merge rule does not change: the new head needs green CI and a new Claude record, so one reviewer reads the merged state. The rest of `main` can change under a reviewed pull request, as it can when GitHub merges a branch without an update (`docs/process/ruleset-main.json`, `strict_required_status_checks_policy` is `false`). CI on the new head covers that.

A cloud agent cannot write a commit status: the GitHub proxy of the session refuses it ("not permitted through this proxy", HTTP 403). The script then posts the comment, sets the label and says that the status is missing. That is no failure. Any other refusal, such as a token without the permission, is one (exit 2). For an approval that Codex gave on the owner's machine, the next queue run there adds the status. A `needs-owner` record stays without one, because the queue does not list a pull request that has only `gate/owner`.

A carried record counts when the script proves it again, with or without its status: before the merge, run `carry-record.mjs <PR>` without `--post`. The proof is exit 0 and the words "is on the head" in the output, with the SHA that you merge. Right after a push GitHub can still report the earlier head. The script then stops with exit 2, because the branch is at another commit. The answer holds for `main` as it is now, so a rule or a cited requirement that changed after the carry needs Codex again. This is different for a record that the gate wrote for the head itself: there the script checks the record, its status (for a record from a cloud session its last line), the force pushes and the labels, and a later change of a rule does not void it. With `--post` it then changes a label in one case: a `needs-owner` record whose only gate label is `gate/codex-approved` gets `gate/owner`.

As the last step of a proof, and before its first write, the script reads the pull request, the review comments and the statuses of the head again. It stops with exit 1 when the gate ran meanwhile, also in a cloud session, or when the head, the base or a gate label changed. The answer does not cover a change after that step. It also does not cover a commit on `main` or an edit of a carried comment in the seconds of the run. So run the proof right before the merge, and start no queue run in between.

The gate can also run on the new head while the script writes. Its result counts more. So the script reads the statuses once more after its last write and stops with exit 1 when the gate ran on the owner's machine. A run in a cloud session sets no status, so the script can end with exit 0 there. The next proof reads the label and the comment of that run. When its own status stands on top of that run, it sets `review/codex` to `error`, so the carried status does not hide the run. That status is no result of the gate: when the gate already ended, its result still counts. When the script stops before that, the carried status stays on top, and the queue skips a head with a carried `success`. The proof still tells the truth. When the gate approved the head (exit 0) or gave it to the owner (exit 3), that result counts. In each other case the proof refuses the head (exit 1). Then set `gate/codex-pending`: the queue reviews the head. A review on the owner's machine writes the newest status. A review in a cloud session writes none, so only the proof shows its result. No later call of the script corrects the old status.

A carried comment is only a copy, also with its status. Its proof always starts at the newest record of the gate itself. That record has the status that the owner's machine wrote, or it comes from a cloud session. So the script can carry a record again after a second merge of `main`, and a carried comment alone gives no approval. A carried comment on the head must hold exactly the text that the script writes. Only the footer of the cloud proxy may stand under it. The newest record of the gate and the carried comments above it stop the script when they were edited. GitHub gives the time of an edit in seconds, so an edit in the second of the post does not show there. For the carried comment on the head the comparison of the text finds it. For a record of the gate itself nothing does. A carried comment on an earlier commit proves nothing, so an edit there can only stop the script. When somebody deletes a record of the owner's machine or its first line, the status of that run still stops the script. A comment of a cloud session has no status. When somebody deletes that comment or its first line, an older record can count again.

When another write fails, run the command again before the next push. It finds its own comment, posts no second one, and sets the label when it is missing. It also sets a missing status when Codex ran on the owner's machine and GitHub accepts the status. The script removes only the labels that it read at its start, so a label that somebody sets during the run stays.

Exit codes: 0 the approval can move, did move or is already there. 3 the same for a `needs-owner` record: the owner decides, and Codex does not run again. 4 the pull request still builds on another one, and the approval of this layer is on its head: Codex does not run again, and nothing may merge. 1 the record does not move: read the reason. 2 the script could not run or finish.

## Labels

One `gate/*` label is on a pull request. A person can set a second one to hold an approved pull request: with `gate/codex-changes` or `gate/owner` beside `gate/codex-approved`, the queue does not review it, and `carry-record.mjs` keeps the label. The gate sets both hold labels when the secret scan held a record in a cloud session and GitHub refused the comment about it. With `gate/codex-pending` beside them, the queue reviews the pull request. A new request (`gate-label.sh <PR> codex-pending`) and the result of a review (`codex-gate.sh`) replace every other `gate/*` label. To hold a pull request, set `gate/owner` or `gate/codex-changes` and remove `gate/codex-pending`. The result of a review that already runs also replaces that label, so set it again after the result. When a review in a cloud session did not finish, set `gate/codex-pending` again when the hold ends. The label is no proof. The proof for each record is a new run of `carry-record.mjs <PR>` without `--post` right before the merge ("Carry a record"). A green `review/codex` (`review/codex-stack` for a layer of a stack) alone is no proof: a later run in a cloud session cannot replace it.

| Label | Meaning | Next step |
| --- | --- | --- |
| `gate/codex-pending` | Waits for the Codex gate | `codex-queue.sh` |
| `gate/codex-changes` | Codex found a conflict or a blocker. Beside `gate/owner` it can be a record that the secret scan held | The author fixes or rebuts it. After a held record only the owner acts |
| `gate/codex-approved` | The Codex record is an approval. For a layer of a stack it approves only the layer | The merge rule of `docs/process.md`, section 4. For a layer: merge the layer below, then carry the record |
| `gate/owner` | Codex gave `needs-owner`, the secret scan held the record, or a person holds the pull request | The owner. After a held record the owner reads the PR head before any rerun |

## Exit codes

`codex-gate.sh`: 0 the record is an approval (it prints `layer approval` for a layer of a stack, which allows no merge), 1 the record is posted but is no approval, 2 the gate could not run or finish, so this run gives no approval. An earlier approval stays only when the review did not start. When the review had started, the newest status (`error` or `pending`) stops an earlier approval. In a cloud session a comment does that, or only the gate label when GitHub refuses the comment: `gate/codex-pending`, or `gate/codex-changes` beside `gate/owner` after a hold of the secret scan. So do not remove these labels by hand, except when the gate itself names a label to remove (a held record whose labels GitHub refused). When only the label of an approval could not move, its record is on the pull request, and the same status, comment or label (`gate/codex-pending`) stops it: for an approval, `gate-label.sh` removes `gate/codex-pending` last, after it read the other labels back. One case is left in a cloud session: GitHub removes that label, its answer gets lost, and it refuses the next read and the comment. Then the approval counts although the gate exits 2. It is the approval of this run for this commit, not an older one. `codex-queue.sh`: 0 done or empty, 1 a gate could not run (its label stays for the next run; after a hold of the secret scan it can be `gate/owner`) or the checkout is not at the newest commit of `main`, 64 usage.

## Run it on the owner's machine

By hand, from the main checkout on `main`:

```bash
git pull --ff-only                         # the queue runs only from the newest commit of main
scripts/process/codex-queue.sh --dry-run   # list what it would review
scripts/process/codex-queue.sh
```

A Remote Control session runs the same command. Each `codex exec` call happens inside the script, so the session needs one permission for the script and none for Codex. `.claude/settings.json` of the repository holds the `allow` and `ask` lists of `portadesign/portadesign-mcp`, adapted to npm. Its PreToolUse guard hook (`guard-bash.sh`) and its SessionStart worktree prune are not ported yet:

- `allow`: `codex-gate.sh`, the test commands, `npm ci --ignore-scripts`, `git status`, `git worktree list` and read-only `gh` commands. `git diff`, `git log` and `git fetch` ask first: their options can write a file (`--output=`) or run a command (`--upload-pack=`). There is no rule for a bare `codex exec`. `codex-queue.sh` and `gate-label.sh` ask first in a session; the owner starts the queue (see "Daily run").
- `ask`: `gh pr merge`, `gh release`, `git tag`, a force push, `git reset --hard`, `ssh` and `scp`. These always need the owner.

The scripts call `gh` for the GitHub API and `npm ci` (the `setup` key) for dependencies. Codex itself gets no network.

Optional, for a machine that allows it: every 15 minutes with launchd (macOS). The owner of this repository does not use it; see "Daily run". Save as `~/Library/LaunchAgents/test-kit.codex-queue.plist`, change the path, then `launchctl load` it:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>test-kit.codex-queue</string>
  <key>WorkingDirectory</key><string>/path/to/test-kit</string>
  <key>ProgramArguments</key><array><string>/bin/sh</string><string>-c</string><string>git pull -q --ff-only &amp;&amp; exec scripts/process/codex-queue.sh</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string></dict>
  <key>StartInterval</key><integer>900</integer>
  <key>StandardOutPath</key><string>/tmp/test-kit-codex-queue.log</string>
  <key>StandardErrorPath</key><string>/tmp/test-kit-codex-queue.log</string>
</dict>
</plist>
```

The queue holds a lock (`.git/codex-queue.lock`), so a second run in the same clone reviews nothing. The lock does not stop a run in another clone or in a cloud session. Run the queue in one place at a time. It reviews in one shared worktree, `.claude/worktrees/codex-queue`. After a crash, remove the lock directory by hand.

## Run it in a cloud session

The owner allows Codex in a cloud session (owner decision on #714, 2026-12-30). The session needs an environment that allows the hosts `chatgpt.com` and `auth.openai.com`.

1. Install Codex: `npm install -g --ignore-scripts @openai/codex`.
2. Run `codex login --device-auth` in the background and send the owner the link and the code. The code is valid for 15 minutes, so ask first if the owner can enter it now. The owner enters it. An agent never enters it and never uses an API key.
3. Go to an up-to-date `main`, because the gate refuses other scripts: `git fetch origin main && git checkout --detach origin/main`. Use a clone outside `/tmp`, because the Codex sandbox can write there.
4. Run `scripts/process/codex-queue.sh --dry-run`, then `scripts/process/codex-queue.sh` in the background. One review can take longer than the time limit of a command in the foreground. Leave this checkout alone until the queue ends: the gate stops when its scripts change during a review.

The sign-in of the owner approves the queue runs of that session. It approves no merge.

The sign-in lives in `~/.codex` of that container and ends with it. Never copy `auth.json` to a file of the project, to another session or to a secret of the environment. A new container needs a new code. The known limit of the sandbox also holds here: a test of the PR head can read `auth.json`, and the secret scan is the last check before the post.

Differences from the owner's machine:

- GitHub access of a cloud session refuses a commit status. The gate finds that out with its first status. Then it sets the label `gate/codex-pending`, and `carry-record.mjs` stops for that label while the review runs.
- Such a record counts only when the account of the owner posted it. A record with a status can also come from a collaborator.
- The last line of the record names the start commit, the rules commit and the start time: `in a cloud session (base <SHA>, rules <SHA>, started <time>)`.
- A run that fails, or that the secret scan stops, posts a comment that says so in place of the status `error`. It starts with the marker of a review record and holds no record. So `carry-record.mjs` stops there, and no earlier record counts until the next review. Each failed run posts one such comment. When GitHub refuses this comment, or when SIGKILL or the end of the container stops the gate, only the label `gate/codex-pending` shows the run. Do not remove that label by hand. Run the gate again. After a hold of the secret scan the labels are `gate/owner` and `gate/codex-changes` instead, and the owner reads the PR head first. When GitHub refuses one of them, follow the message of the gate: it names the labels to set and to remove.
- The proof before the merge is `carry-record.mjs <PR>` without `--post`, also when Codex reviewed the head itself. It says "is on the head", and for a record of the gate itself also "from a cloud session, without a status".
- A review in a cloud session never gets the status `review/codex`, also not after a carry on the owner's machine. So a green `review/codex` always comes from a review on the owner's machine.
- A status that the owner's machine set earlier on the same commit stays there, because a cloud session cannot replace it. Do not rely on it. Run `carry-record.mjs <PR>` without `--post`: it also stops at the comment of a failed run.
- `carry-record.mjs` cannot see from the statuses that a cloud session started a review while it writes. The label `gate/codex-pending` shows that review, so the next proof refuses while the label is there. After the review its result counts.
- The lock of the queue works in one clone only. Run the queue in one place and in one clone at a time.

Known limits:

- A cloud session can write any comment, so nothing on GitHub proves that Codex wrote such a record. This holds for each pull request, also for one that never had a review in the cloud. The rule takes the place of the proof: an agent never writes a record of the gate by hand. When this is not enough for a change, the owner asks for a run on the owner's machine.
- When somebody deletes a record or a failure comment of a cloud session, or its first line, nothing shows that it was there. An older record can then count again.

## Daily run

This section describes the run on the owner's machine. A signed-in cloud session needs no steps 3 and 4: it runs the queue itself.

The owner does not use launchd (owner decision, 2026-11-17). One fixed run each day replaces it (issue #489, roadmap #5, gate 4, F3).

1. At 08:30 Europe/Prague, a scheduled cloud reminder wakes the project thread of the factory milestone.
2. The thread lists the work of the queue: the open pull requests with `gate/codex-pending`, and the open pull requests with `gate/codex-approved` whose head has no `review/codex` status `success` or `pending` (`review/codex-stack` for a layer of a stack).
   - The thread leaves out a pull request whose head is in a fork, whose base is neither the default branch nor a layer of a stack, whose newest check runs are not all green (a pending status `owner-paths` or `tier-3-gate` does not count), or that has `gate/codex-changes` or `gate/owner` without `gate/codex-pending`. The queue does not review these.
   - An approved pull request can have a `pending` status from an earlier day. That run did not finish. A cloud session can have reviewed the head since then, and it cannot replace the status. So the thread runs `carry-record.mjs` without `--post`. With exit 1 or 2 it sets `gate/codex-pending`, so the pull request is on the list.
   - A push after an approval voids it. So the thread first tries `carry-record.mjs --post` on each approved pull request that does not also have `gate/codex-pending`. With exit 0, 3 or 4 it needs no review and leaves the list.
   - With exit 3 the label is `gate/owner` from then on. The thread reports once that the pull request waits for the owner.
   - With exit 0 the output can say "no status review/codex". Then the thread names the pull request in a second list, "carried, without a status", in each daily run until it has the status or is merged. A record from a cloud session never gets the status, so its pull request does not go on this list.
   - When no pull request needs a review, the run ends and says so in one line, with the second list. That list alone starts no run on the owner's machine: no rule needs the status, because the proof before the merge replaces it (see "Carry a record"). The next run for a review on the owner's machine adds the status of each approval on it.
3. Otherwise the thread asks the owner in the project thread to approve the run. The owner writes the approval in that thread, for example "ano, spusť codex-queue.sh". A relayed message or a card tap is not enough: the permission check on the owner's machine accepts only the owner's own words in the thread (measured on 2026-12-03).
4. The thread starts a Remote Control session on the owner's machine in the main checkout. The session runs `git pull --ff-only` on `main` and then `scripts/process/codex-queue.sh` once. It pushes nothing and merges nothing. When the queue prints "another run is active", it exits 0 and reviews nothing, so the thread reads the printed line, not the exit code. Either a second run is active, or a killed run left its lock. The thread reports it. The owner first checks that no `codex-queue.sh` process runs, and only then removes the lock directory (see "Run it on the owner's machine"). Removing a live lock lets two runs share one worktree.
5. The thread reports each result in the project thread: the pull request, the verdict, the label and the link to the record.

The run processes every pull request with `gate/codex-pending` and green CI. The label stays, and the next run tries again, when a check is not green, or when the fetch or the setup of the head fails. The thread reports each of these with the line that the queue prints. A retry does not help in some cases, and a person must act. Examples are a head in a fork, or a base that is neither the default branch nor a layer of a stack (the gate never reviews these). A failed first checkout of the shared worktree stops the whole queue without a "label kept" line. A tracked file that Codex changed stops each later review in the shared worktree until a person resets it. For a record that the secret scan held, the owner reads the PR head first.

### What the owner confirms

- The run itself, once a day, in the project thread (step 3).
- The Remote Control session on the machine, when the client asks for it.
- The two permission prompts in that session: `git pull` and `codex-queue.sh`. `.claude/settings.json` allows neither of them, so the session asks. The approval in the thread covers exactly these two commands.

Nothing else. A merge, a ruleset change and a tag stay separate owner decisions.

### When Codex reaches its usage limit

`codex exec` fails, so `codex-gate.sh` sets the status `review/codex` to `error` (a cloud session posts a comment instead), posts no record and exits 2. The queue keeps `gate/codex-pending` on that pull request, prints "the gate could not run on #N (exit 2); label kept" and exits 1. The thread reports the limit and the time the limit ends, when Codex names it. The next daily run reviews the pull request again. Nobody removes the label by hand. Not measured yet: that a usage limit makes `codex exec` exit with a code other than 0. The first run that hits the limit checks it.

### When the owner does not answer

The run waits for the approval until the next scheduled run. It does not start the session without it. The labels stay as they are.

## Not in scope

- The gate does not merge and decides no merge. Tier 3 and security-relevant changes still wait for the owner.
- Tags and releases do not change. The owner pushes tags.
