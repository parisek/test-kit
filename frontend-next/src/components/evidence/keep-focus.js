import { nextTick } from 'vue';

// Runs the action of a button that can go away with it. The focus then moves to `box`, not to the page.
export async function keepFocus(event, action, box) {
	const button = event.currentTarget;
	const hadFocus = document.activeElement === button;
	action();
	await nextTick();
	if (hadFocus && !button.isConnected) box()?.focus();
}
