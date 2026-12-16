// The one action list of the 2.0 viewer (R10.7). Views read `state` and call `dispatch`; they never write state.
import { reactive } from 'vue';
import { nextTheme, readTheme, writeTheme } from './theme.js';

export const SCREENS = ['tests', 'runs', 'live'];

export function screenOf(hash) {
	const id = typeof hash === 'string' ? hash.replace(/^#/, '') : '';
	return SCREENS.includes(id) ? id : 'runs';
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
