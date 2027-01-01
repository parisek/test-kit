// R10.96: each stock component compiles and mounts, also one that no screen uses yet.
import { flushPromises, mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { h } from 'vue';

const files = import.meta.glob('./ui/*/*.vue', { eager: true });
const kits = import.meta.glob('./ui/*/index.ts', { eager: true });
const PARENT = { Dialog: 'dialog/Dialog', Collapsible: 'collapsible/Collapsible', ToggleGroupI: 'toggle-group/ToggleGroup' };
// A progress bar has no slot.
const NO_TEXT = ['Progress'];
const parentOf = (name) => Object.entries(PARENT).find(([part]) => name.startsWith(part) && name !== part)?.[1];

describe('Stock components (R10.96)', () => {
	it('exports each component from the index of its folder', () => {
		expect(Object.keys(files).length).toBeGreaterThan(20);
		for (const path of Object.keys(files)) {
			const [, , folder, file] = path.split('/');
			expect(kits[`./ui/${folder}/index.ts`][file.replace('.vue', '')], path).toBe(files[path].default);
		}
	});
	it.each(Object.keys(files))('mounts %s', async (path) => {
		const name = path.split('/').at(-1).replace('.vue', '');
		const props = { ToggleGroupItem: { value: 'a' }, ToggleGroup: { type: 'single' } }[name];
		const own = () => h(files[path].default, props, () => 'Text');
		const parent = parentOf(name);
		const problems = [];
		const wrapper = mount({ render: () => (parent ? h(files[`./ui/${parent}.vue`].default, { open: true, type: 'single' }, () => (name === 'DialogTitle' || name === 'DialogDescription' ? h(files['./ui/dialog/DialogContent.vue'].default, null, own) : own())) : own()) }, { attachTo: document.body, global: { config: { errorHandler: (error) => problems.push(error) } } });
		// A dialog renders its content one tick later.
		await flushPromises();
		expect(problems).toEqual([]);
		if (!NO_TEXT.includes(name)) expect(document.body.textContent).toContain('Text');
		wrapper.unmount();
	});
});
