// The one action list of the 2.0 viewer (R10.7). Views read `state` and call `dispatch`; they never write state.
import { reactive } from 'vue';
import { NAV_OF, parseRoute } from './route.js';
import { nextTheme, readTheme, writeTheme } from './theme.js';

export const SCREENS = ['tests', 'runs', 'live'];

// The navigation item of a hash (R10.22). Every hash names one: an unknown hash opens the nearest
// valid level with a notice (R10.26).
export function screenOf(hash, options) {
	return NAV_OF[parseRoute(hash, options).screen] ?? null;
}

export function createViewer({ storage, hash = '', adjacent = false } = {}) {
	const route = parseRoute(hash, { adjacent });
	const state = reactive({ theme: readTheme(storage), adjacent, route, screen: NAV_OF[route.screen] ?? null });
	function dispatch(action, value) {
		if (action === 'theme') {
			state.theme = nextTheme(state.theme);
			writeTheme(storage, state.theme);
		} else if (action === 'hash') {
			state.route = parseRoute(value, { adjacent: state.adjacent });
			state.screen = NAV_OF[state.route.screen] ?? null;
		}
	}
	return { state, dispatch };
}
