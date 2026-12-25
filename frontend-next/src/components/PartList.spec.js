import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it } from 'vitest';
import PartList from './layers/PartList.vue';

let list;
afterEach(() => list.unmount());

describe('A long list in parts', () => {
	it('moves the focus to the first new row when the last part takes the button away', async () => {
		list = mount(PartList, { attachTo: document.body, props: { items: Array.from({ length: 120 }, (_, i) => i) }, slots: { default: '<template #default="{ item }"><span>row {{ item }}</span></template>' } });
		const press = async () => { const button = list.find('[data-more]'); button.element.focus(); await button.trigger('click'); return button.element; };
		expect(list.find('[data-part]').text()).toBe('Showing 50 of 120');
		const button = await press();
		expect(document.activeElement).toBe(button);
		await press();
		expect(list.find('[data-more]').exists()).toBe(false);
		expect(list.find('[data-part]').text()).toBe('Showing 120 of 120');
		expect(document.activeElement.textContent).toBe('row 100');
	});
});
