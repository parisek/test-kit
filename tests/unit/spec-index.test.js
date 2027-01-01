// The part of the specification that a reviewer gets (docs/process.md, section 4, reviewer rule 1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { requirementBlocks } from '../../scripts/process/carry-record.mjs';
import { requirementIdsFrom } from '../../scripts/process/records.mjs';
import { focusText, idsIn, indexText, specBlocks } from '../../scripts/process/spec-index.mjs';

const spec = '# Spec\n\n## 1. Rules\n\n- R1.1 One. More.\n  - a clause\n\n- R1.10 Ten, see R1.1.\n- A note.\n\n## 2. Verification status\n\n| R1.1 | done |\n';
const full = readFileSync(new URL('../../docs/specification.md', import.meta.url), 'utf8');

test('the blocks cover every line once, with the line numbers of the file', () => {
	for (const text of [spec, full]) {
		const blocks = specBlocks(text);
		assert.equal(blocks[0].start, 1);
		blocks.slice(1).forEach((block, at) => assert.equal(block.start, blocks[at].end + 1));
		assert.equal(blocks.map((block) => block.text).join('\n'), text);
	}
});

test('the index names each requirement and each heading with its lines', () => {
	const index = indexText(spec);
	assert.match(index, /^5-7 R1\.1 One\. More\.$/m);
	assert.match(index, /^8 R1\.10 Ten, see R1\.1\.$/m);
	assert.match(index, /^3-4 ## 1\. Rules$/m);
	assert.doesNotMatch(index, /A note/);
	const real = indexText(full);
	for (const id of requirementIdsFrom(full)) assert.equal(real.includes(` ${id} `), true, id);
	assert.ok(real.length < full.length / 4, `${real.length} of ${full.length}`);
});

test('idsIn finds only identifiers that the specification defines', () => {
	const ids = requirementIdsFrom(spec);
	assert.deepEqual(idsIn('+ // R1.1, R1.10 and R9.9, not XR1.1 or R1.1.5', ids), ['R1.1', 'R1.10']);
	assert.deepEqual(idsIn('nothing', ids), []);
});

test('the focus holds each block that names an affected requirement, with the lines of the file', () => {
	const focus = focusText(spec, ['R1.1']);
	assert.match(focus, /^5: - R1\.1 One\. More\.\n6: {3}- a clause$/m);
	// Another requirement that refers to it can contradict it.
	assert.match(focus, /^8: - R1\.10 Ten, see R1\.1\.$/m);
	assert.doesNotMatch(focus, /done/);
	assert.match(focusText(spec, []), /names no requirement/);
	// The same blocks as the ones that the carry compares.
	const numbered = focusText(full, ['R9.15']).split('\n').filter((line) => /^\d+: /.test(line)).map((line) => line.replace(/^\d+: /, ''));
	assert.deepEqual(numbered.filter((line) => line.trim()), requirementBlocks(full, ['R9.15']).join('\n').split('\n').filter((line) => line.trim()));
});
