// The issue template for agent tasks asks for the four facts of issue #488 (roadmap #5, milestone 1.7).
// Reads repository files only: no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const template = read('.github/ISSUE_TEMPLATE/agent_task.yml');

// The fields of a GitHub issue form: each `- type:` block with its id and its required flag.
function fields(text) {
	return text.split(/\n  - type: /).slice(1).map((block) => ({
		type: block.split('\n')[0].trim(),
		id: /\n    id: (\S+)/.exec(block)?.[1],
		required: /\n      required: true/.test(block),
	}));
}

test('the template asks for the requirement, the acceptance example, the tier and the allowed files', () => {
	const required = fields(template).filter((f) => f.required).map((f) => f.id);
	for (const id of ['requirement', 'acceptance', 'tier', 'allowed_files']) assert.ok(required.includes(id), `${id} is not required`);
});

test('the tier is one of the three tiers of the vision', () => {
	const tier = template.slice(template.indexOf('id: tier'));
	assert.match(tier, /options:\n\s+- "1"\n\s+- "2"\n\s+- "3"\n/);
});

test('the queue label lives in the project configuration', () => {
	assert.match(read('.agent/project.conf'), /^queue_label = agent\/ok$/m);
});
