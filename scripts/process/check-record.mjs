#!/usr/bin/env node
// Check a review record file.
// Usage: check-record.mjs <file> [--sha <head SHA>] [--spec <file>]... [--pattern <regex>] [--tier3-named] [--layer] [--chain] [--dev-dependencies]
// --tier3-named: the owner named this change in a milestone permission (docs/process.md, section 4), so tier 3 does not block.
// --layer: the record is the review of one layer of a stack, and the caller asks about the layer, not about a merge.
// --chain: the caller proved that the records below a delta review end at a full review (review-plan.mjs).
// --dev-dependencies: the caller proved from the diff that only development dependencies change (dev-dependencies.mjs).
// Without --spec, no identifier is checked against a source. Write the base branch's source to a file first
// (git show origin/main:docs/specification.md > base-spec.md), so a change cannot add its own identifier.
// Exit: 0 valid (prints whether it counts as an approval), 1 invalid, 2 usage.
import { readFileSync } from 'node:fs';
import { parseRecord, validateRecord, approvalBlockers, requirementIdsFrom, DEFAULT_REQUIREMENT_PATTERN } from './records.mjs';

const args = process.argv.slice(2);
const valueOptions = ['--sha', '--spec', '--pattern'];
const all = (name) => args.flatMap((value, at) => (value === name && at + 1 < args.length ? [args[at + 1]] : []));
const file = args.find((value, at) => !value.startsWith('--') && !valueOptions.includes(args[at - 1]));
if (!file) { console.error('Usage: check-record.mjs <file> [--sha <head SHA>] [--spec <file>]... [--pattern <regex>] [--tier3-named] [--layer] [--chain] [--dev-dependencies]'); process.exit(2); }

const text = readFileSync(file, 'utf8');
const parsed = parseRecord(text);
if (!parsed.ok) { console.error(parsed.errors.join('\n')); process.exit(1); }
const specs = all('--spec');
const custom = all('--pattern')[0];
const pattern = custom ?? DEFAULT_REQUIREMENT_PATTERN;
const requirementIds = specs.length ? requirementIdsFrom(specs.map((path) => readFileSync(path, 'utf8')).join('\n'), pattern) : undefined;
const result = validateRecord(parsed.record, { headSha: all('--sha')[0], requirementIds, ...(custom ? { idFormat: null } : {}) });
if (!result.ok) { console.error(result.errors.join('\n')); process.exit(1); }
const blockers = approvalBlockers(parsed.record, { tier3Named: args.includes('--tier3-named'), layer: args.includes('--layer'), chain: args.includes('--chain'), devDependencies: args.includes('--dev-dependencies') });
console.log(blockers.length ? `Valid record. Not an approval: ${blockers.join(' ')}` : 'Valid record. Counts as an approval.');
// A carried comment can stand without a status, and a record from a cloud session has none. This script does not see the pull
// request (docs/codex-gate.md, "Carry a record").
if (/^_Carried to .* by `scripts\/process\/carry-record\.mjs`\._\s*$/m.test(text)) console.log('This is a carried record. Run carry-record.mjs <PR> on the head before the merge: it checks the record against the pull request.');
if (/^_Codex review of .* in a cloud session \(base .*\)\._\s*$/m.test(text)) console.log('This record comes from a cloud session, so it has no status. Run carry-record.mjs <PR> on the head before the merge: it checks the record against the pull request.');
