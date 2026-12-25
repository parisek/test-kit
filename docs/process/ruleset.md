# The ruleset on `main`

`docs/process/ruleset-main.json` holds the repository ruleset for the default branch (issue #485, roadmap #5, milestone 1.7). The owner applies it. The cloud agent cannot change repository settings.

## What it enforces

- A change reaches `main` only through a pull request. A direct push is refused.
- The pull request merges only as a squash merge. This is the rule "squash-merged" in `AGENTS.md`.
- These checks must pass on the head of the pull request: `Node 22`, `Node 24` and `Local screenshot pipeline` (workflow `CI`), `conventional-pr-title` (workflow `Lint PR Title`), `test-integrity` (workflow `Test integrity`), `owner-paths` (workflow `Owner paths`), and `pr-fields-check` and `tier-3-gate` (workflow `PR fields`). A pull request that touches a rule file or says Tier 3 merges only after the owner label `owner-approved`. `pr-fields-check` skips a Dependabot pull request; GitHub counts a skipped job as passed.
- `Local screenshot pipeline` passes only when the viewer job and every part of the integration checks pass (`.github/workflows/ci.yml`, `scripts/process/integration-checks.mjs`).
- Each check must come from GitHub Actions (`integration_id` 15368). A commit status with the same name from another source does not count.
- No force push and no deletion of `main`.
- The list of bypass actors is empty. The rule applies to the owner too.

## What it leaves alone

- No approving review is required (`required_approving_review_count` is 0). The project has one human account, and GitHub does not let the author approve their own pull request. The review rule of `docs/vision.md` ("Review and merge") stays a rule of the process (`docs/process-skills.md`).
- `strict_required_status_checks_policy` is false. A pull request need not be up to date with `main` before it merges. A true value makes each pull request rebase after every merge.
- `review-gate` is not required. It is advisory (`docs/process-skills.md`, "Trade-off of the advisory gate").
- Tags are not in scope. The release tags stay with the owner.

## Apply it

The ruleset exists since 2026-11-30 (id 28393962). Do not POST the file again: a POST creates a second ruleset. To change it, on the owner's machine, from the repository root, find the id and replace the ruleset:

```bash
gh api repos/parisek/test-kit/rulesets --jq '.[] | select(.name == "main") | .id'
gh api -X PUT repos/parisek/test-kit/rulesets/<id> --input docs/process/ruleset-main.json
```

Only for a new repository with no ruleset: `gh api -X POST repos/<owner>/<repo>/rulesets --input docs/process/ruleset-main.json`.

The same settings are in the web interface: Settings, Rules, Rulesets, New branch ruleset.

Optional, and outside the ruleset: Settings, General, Pull Requests. Clear "Allow merge commits" and "Allow rebase merging". Then the merge button offers only a squash merge.

## Check it

```bash
gh api repos/parisek/test-kit/rules/branches/main --jq '.[].type'
```

The output lists `deletion`, `non_fast_forward`, `pull_request` and `required_status_checks`.

The acceptance of issue #485:

- A direct push to `main` is refused. GitHub answers the push with "push declined due to repository rule violations".
- A pull request with a red required check cannot merge. The merge box shows the failing check as required.

## Effect on automation

- `dependabot-merge` merges through the API with `merge_method=squash` and only after the checks are green. The ruleset blocks it only through a required check. An action pin touches `.github/workflows/`, so `owner-paths` fails on it until the owner sets `owner-approved`. The script reads only the newest run of each check name, so the older failed run does not block the merge after the label. The label does not start `dependabot-merge`; the next daily sweep (or a manual run) merges. Do not re-run the old failed job of `owner-paths` or `tier-3-gate`: the re-run is the newest run and fails again. Remove and set the label again instead.
- The `Release` workflow runs on a tag and does not push to `main`.
- The test `tests/unit/ruleset-main.test.js` fails when a required check name no longer matches a job name in `.github/workflows/`.
