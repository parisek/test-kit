// The one action list of the 2.0 viewer (R10.7). Views read `state` and call `dispatch`; they never write state.
import { reactive } from 'vue';
import { nextTheme, readTheme, writeTheme } from './theme.js';

export const SCREENS = ['tests', 'runs', 'live'];

// An empty hash opens Runs. Any other hash that this build does not know yet names no screen (null):
// the navigation marks no item, and the page shows the state "not built yet" (R10.26).
export function screenOf(hash) {
	const id = typeof hash === 'string' ? hash.replace(/^#/, '') : '';
	if (id === '') return 'runs';
	return SCREENS.includes(id) ? id : null;
}

export function createViewer({ storage, hash = '' } = {}) {
	const state = reactive({ theme: readTheme(storage), screen: screenOf(hash) });
	function dispatch(action, value) {
		if (action === 'theme') {
			state.theme = nextTheme(state.theme);
			writeTheme(storage, state.theme);
		} else if (action === 'hash') {
			state.screen = screenOf(value);
		}
	}
	return { state, dispatch };
}
