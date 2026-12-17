import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import App from './App.vue';

describe('App frame (R10.22, R10.28)', () => {
	it('shows the navigation Tests, Runs, Live and the theme toggle', () => {
		const wrapper = mount(App, { attachTo: document.body });
		expect(wrapper.findAll('nav a').map((a) => a.text())).toEqual(['Tests', 'Runs', 'Live']);
		expect(wrapper.find('[data-theme-toggle]').attributes('aria-label')).toBe('Dark theme');
		expect(wrapper.find('[data-state=not-built]').exists()).toBe(true);
		wrapper.unmount();
	});
	it('shows a notice for an unknown hash and marks the nearest navigation item (R10.26)', async () => {
		window.location.hash = '#bogus';
		const wrapper = mount(App, { attachTo: document.body });
		expect(wrapper.find('[data-notice]').text()).toMatch(/Runs opens instead/);
		expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Runs');
		window.location.hash = '#component/card';
		window.dispatchEvent(new HashChangeEvent('hashchange'));
		await wrapper.vm.$nextTick();
		expect(wrapper.find('[data-notice]').exists()).toBe(false);
		expect(wrapper.find('nav a[aria-current=page]').text()).toBe('Tests');
		wrapper.unmount();
		window.location.hash = '';
	});
	it('switches the theme', async () => {
		const wrapper = mount(App, { attachTo: document.body });
		await wrapper.find('[data-theme-toggle]').trigger('click');
		expect(document.documentElement.classList.contains('dark')).toBe(true);
		expect(wrapper.find('[data-theme-toggle]').attributes('aria-label')).toBe('Light theme');
		wrapper.unmount();
	});
});
