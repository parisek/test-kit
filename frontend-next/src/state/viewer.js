// The one action list of the 2.0 viewer (R10.7). Views read `state` and call `dispatch`; they never write state.
import { reactive } from 'vue';
import { parseIndex } from './index-list.js';
import { readProgress } from './progress.js';
import { NAV_OF, NOTICES, parseRoute } from './route.js';
import { nextTheme, readTheme, writeTheme } from './theme.js';

// The navigation item of a hash (R10.22). Every hash names one: an unknown hash opens the nearest
// valid level with a notice (R10.26).
export function screenOf(hash, options) {
	return NAV_OF[parseRoute(hash, options).screen] ?? null;
}

export function createViewer({ storage, hash = '', adjacent = false } = {}) {
	const route = parseRoute(hash, { adjacent });
	const state = reactive({
		theme: readTheme(storage), adjacent, hash, route, screen: NAV_OF[route.screen] ?? null,
		// R10.23: 'loading', then 'report' (adjacent report.json), 'index', 'none' (No data) or 'error'.
		source: 'loading', sourceError: null, refreshError: null, index: null, report: null,
		// R10.24: the progress of the runs the viewer follows, by run id: { status: 'loading' | 'ready' | 'none',
		// progress, readError }, and the report found for a run, by run id.
		progress: {}, runReport: {},
	});
	const setRoute = (value) => {
		state.hash = value;
		state.route = parseRoute(value, { adjacent: state.adjacent });
		state.screen = NAV_OF[state.route.screen] ?? null;
	};
	function dispatch(action, value) {
		if (action === 'theme') {
			state.theme = nextTheme(state.theme);
			writeTheme(storage, state.theme);
		} else if (action === 'hash') {
			setRoute(value);
		} else if (action === 'refresh') {
			// R10.25: a read again of index.json. A failure keeps the last list and is a notice.
			const parsed = value?.source === 'index' ? parseIndex(value.data) : null;
			if (parsed?.ok) Object.assign(state, { source: 'index', sourceError: null, refreshError: null, index: parsed });
			else state.refreshError = parsed ? parsed.error : (value?.path ? `${value.path}: ${value.message}` : 'the source changed');
		} else if (action === 'progress') {
			// R10.24: a read of a progress file. `text` null means the file is missing; a failed read keeps the last progress.
			const { runId, text, now, failed } = value;
			const last = state.progress[runId];
			if (failed) state.progress[runId] = { ...(last ?? { status: 'loading', progress: null, lastCell: null }), readError: true };
			else {
				const progress = text === null ? null : readProgress(text, runId, now);
				// The writer clears `current` at its last write (R6.44), so the last cell seen is kept for "where it stopped" (R10.27).
				state.progress[runId] = { status: progress ? 'ready' : 'none', progress, readError: false, lastCell: progress?.current ? { cell: progress.current, done: progress.cells.done } : (last?.lastCell ?? null) };
			}
		} else if (action === 'run-gone') {
			// R10.26: a #run/<run id> with no readable progress opens Runs with a notice. The hash stays, so a reload tries again.
			if (state.route.screen === 'run' && state.route.runId === value) {
				state.route = { ...parseRoute('#runs', { adjacent: state.adjacent }), notice: NOTICES.runGone };
				state.screen = NAV_OF.runs;
			}
		} else if (action === 'run-report') {
			state.runReport[value.runId] = value.reportId;
		} else if (action === 'forget-run') {
			delete state.progress[value];
			delete state.runReport[value];
		} else if (action === 'source') {
			if (value?.source === 'index') {
				const parsed = parseIndex(value.data);
				if (!parsed.ok) Object.assign(state, { source: 'error', sourceError: parsed.error, index: null });
				else Object.assign(state, { source: 'index', sourceError: null, index: parsed });
			} else if (value?.source === 'report') {
				// The Finished run of the report opens directly; the hash forms are the adjacent ones (R10.23).
				Object.assign(state, { source: 'report', sourceError: null, report: value.data, adjacent: true });
				setRoute(state.hash);
			} else if (value?.source === 'none') {
				Object.assign(state, { source: 'none', sourceError: null });
			} else {
				Object.assign(state, { source: 'error', sourceError: value?.path ? `${value.path}: ${value.message}` : (value?.message ?? 'The data cannot be read.') });
			}
		}
	}
	return { state, dispatch };
}
