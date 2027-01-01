// The one action list of the 2.0 viewer (R10.7). Views read `state` and call `dispatch`; they never write state.
import { markRaw, reactive } from 'vue';
import { adaptReport } from '../../../src/report/model.js';
import { parseIndex } from './index-list.js';
import { readProgress } from './progress.js';
import { NAV_OF, NOTICES, parseRoute } from './route.js';
import { runningHistory } from './tests-model.js';
import { readShortcuts, writeShortcuts } from './keys.js';
import { withoutSplit } from './review-model.js';
import { sameData } from './same-data.js';
import { readSidebar, writeSidebar } from './sidebar.js';
import { nextTheme, readTheme, writeTheme } from './theme.js';

// The navigation item of a hash (R10.22). Every hash names one: an unknown hash opens the nearest
// valid level with a notice (R10.26).
export function screenOf(hash, options) {
	return NAV_OF[parseRoute(hash, options).screen] ?? null;
}

// A map by run or report id. It has no prototype: `constructor` is a valid id (R10.13).
const byId = () => Object.create(null);

// The key in `state.reports` of the report that the run watch checked for a run. A report id holds no colon (validId).
export const runReportKey = (runId) => `run:${runId}`;

export function createViewer({ storage, hash = '', result = null, adjacent = false, narrow = false } = {}) {
	const route = parseRoute(hash, { adjacent });
	const state = reactive({
		// PRODUCT.md, WCAG 2.1.4: the single-key shortcuts can be turned off; the choice is a view setting.
		theme: readTheme(storage), shortcuts: readShortcuts(storage), adjacent, hash, route, screen: NAV_OF[route.screen] ?? null,
		// R10.72: the components panel of Live. R10.60: `liveUsable` is true when Live shows frames, so its comparison needs the history.
		sidebar: readSidebar(storage, narrow), liveUsable: false,
		// R10.26: the key of the Evidence result that the history entry of the page names, for a result that no link can name.
		result,
		// R10.23: 'loading', then 'report' (adjacent report.json), 'index', 'none' (No data) or 'error'.
		source: 'loading', sourceError: null, refreshError: null, index: null, report: null,
		// R10.24: the progress of the runs the viewer follows, by run id: { status: 'loading' | 'ready' | 'none',
		// progress, readError }, and the report found for a run, by run id.
		progress: byId(), runReport: byId(), runUnread: byId(),
		// R10.30: the validated reports read for a screen, by report id ('' for the adjacent report.json):
		// { status: 'loading' | 'ready' | 'error', report, error }.
		reports: byId(),
		// R10.10: the URL of the report that the person opened in the form, or null for the adjacent report.json.
		reportUrl: null,
		// R10.92, R10.93: the decisions of the person, by the content of a report: { decisions, splits, copied, ids, runs }. They live in
		// the memory of the page. The content is the key, so Run review and the link of its report share them, and
		// another content of the same file starts without any.
		reviews: new Map(), reviewsLost: byId(),
		// R10.60: the history walk of the test screens: { status: 'loading' | 'ready', key, history, reportsOmitted }.
		// `key` names the index rows it read, so a new index.json reads the history again.
		history: null,
		// R10.81, R10.82: the sidecars read for the site layers of one report: { reportId, <layer id>: { status, values } }.
		layers: null,
	});
	// R10.92: a decision belongs to the content it was made on. A second read of the same content keeps its object, so the
	// decisions stay. A row names the report ids that hold its content. Another content under an id takes the id from the
	// row, and a row without an id is gone: `reviewsLost` names the id until the person decides on the new content.
	const sameContent = (report) => (state.reviews.size ? [...state.reviews.keys()].find((each) => sameData(each, report)) ?? report : report);
	const showReport = (id, report) => {
		for (const [content, row] of [...state.reviews]) {
			if (content === report) { if (!row.ids.includes(id)) state.reviews.set(content, { ...row, ids: [...row.ids, id] }); continue; }
			if (!row.ids.includes(id)) continue;
			const ids = row.ids.filter((each) => each !== id);
			if (ids.length) state.reviews.set(content, { ...row, ids });
			else {
				state.reviews.delete(content);
				if (Object.keys(row.decisions).length) state.reviewsLost[id] = true;
			}
		}
	};
	const readyEntry = (data) => ({ status: 'ready', report: sameContent(markRaw(adaptReport(data))), error: null });
	// The report id of the screen that shows a report: '' for the adjacent report.json.
	const shownId = () => (state.adjacent ? '' : state.route.screen === 'run' ? state.runReport[state.route.runId] ?? null : state.route.reportId ?? null);
	const setRoute = (value) => {
		const from = state.route;
		state.hash = value;
		state.route = parseRoute(value, { adjacent: state.adjacent });
		// R10.24, principle 1: a link of Run review opens the content that Run review showed. The file can have changed, and an
		// earlier read under the report id can hold another run, so the checked content replaces it, an unreadable one too.
		const checked = from.screen === 'run' ? state.reports[runReportKey(from.runId)] : null;
		if (checked && ['report', 'evidence', 'exceptions'].includes(state.route.screen) && state.route.reportId === state.runReport[from.runId]) state.reports[state.route.reportId] = checked;
		state.screen = NAV_OF[state.route.screen] ?? null;
		if (state.route.screen !== 'live') state.liveUsable = false;
	};
	function dispatch(action, value) {
		if (action === 'theme') {
			state.theme = nextTheme(state.theme);
			writeTheme(storage, state.theme);
		} else if (action === 'shortcuts') {
			state.shortcuts = value === true;
			writeShortcuts(storage, state.shortcuts);
		} else if (action === 'sidebar') {
			state.sidebar = !state.sidebar;
			writeSidebar(storage, state.sidebar);
		} else if (action === 'live-usable') {
			state.liveUsable = state.route.screen === 'live';
		} else if (action === 'review') {
			const { report, act, change, decision, split, keep = [], of } = value;
			// `ids`: the report ids that hold this content. `runs`: the runs whose Run review showed it.
			const now = state.reviews.get(report) ?? { decisions: {}, splits: [], copied: false, ids: [shownId()].filter((id) => id !== null), runs: state.route.screen === 'run' ? [state.route.runId] : [] };
			delete state.reviewsLost[shownId()];
			const without = (keys) => Object.fromEntries(Object.entries(now.decisions).filter(([key]) => !keys.includes(key)));
			// The same decision a second time takes the mark away (R10.92). A split and its end change which findings a row names,
			// so the decisions of these rows go. The end of a split can change other splits too, so the screen names the rows to `keep`.
			if (act === 'decide') state.reviews.set(report, { ...now, decisions: now.decisions[change] === decision ? without([change]) : { ...now.decisions, [change]: decision }, copied: false });
			else if (act === 'split') state.reviews.set(report, { ...now, splits: [...now.splits, split], decisions: without([split.key]), copied: false });
			else if (act === 'join') {
				state.reviews.set(report, { ...now, splits: withoutSplit(now.splits, split), decisions: Object.fromEntries(Object.entries(now.decisions).filter(([key]) => keep.includes(key))), copied: false });
			} else if (act === 'copied' && now.decisions === of.decisions && now.splits === of.splits) state.reviews.set(report, { ...now, copied: true });
		} else if (action === 'hash') {
			// The address and the result of its history entry change together, so no screen sees the one without the other.
			const { hash: to, result: key = null } = typeof value === 'string' ? { hash: value } : value;
			state.result = typeof key === 'string' ? key : null;
			setRoute(to);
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
		} else if (action === 'report-gone') {
			// R10.26: a report id that the index does not list as available opens Runs with a notice.
			if (['report', 'evidence', 'exceptions'].includes(state.route.screen) && state.route.reportId === value) {
				state.route = { ...parseRoute('#runs', { adjacent: state.adjacent }), notice: NOTICES.report };
				state.screen = NAV_OF.runs;
			}
		} else if (action === 'evidence-gone') {
			// R10.26: an item that the loaded report does not hold opens the nearest level, the run, with a notice.
			if (state.route.screen === 'evidence') {
				state.route = { ...state.route, screen: 'report', view: 'overview', targetId: null, viewportId: null, artifact: null, findingId: null, mode: null, notice: value };
			}
		} else if (action === 'item-gone') {
			// R10.67: an id that the last finished run does not hold opens Tests with a notice that names the id as text.
			if (state.route.screen === 'component' || state.route.screen === 'page') {
				const word = state.route.screen;
				// An adjacent report.json has no Tests (R10.23): its review screen opens.
				if (state.adjacent) state.route = { ...parseRoute('', { adjacent: true }), notice: `The report has no ${word} “${value}”. The report opens instead.` };
				else state.route = { ...state.route, screen: 'tests', id: null, tab: null, sort: null, filter: null, viewport: null, q: null, notice: `The last finished run has no ${word} “${value}”. Tests opens instead.` };
			}
		} else if (action === 'history-loading') {
			// R10.73: `last` is what Live showed before this walk. Two walks in a row keep what the first one has read.
			const shown = state.history?.status === 'ready' ? state.history : runningHistory(state.history);
			const last = shown ? markRaw({ key: shown.key, history: shown.history }) : null;
			if (state.history?.key !== value.key) state.history = { status: 'loading', ...value, history: [], reportsOmitted: 0, last };
		} else if (action === 'history-part') {
			// R10.73: the newest reports of a walk that still runs. Only Live reads them, so every other screen waits for the walk.
			if (state.history?.read === value.read) state.history.history = markRaw(value.history);
		} else if (action === 'history-read') {
			// Reads may finish out of order: only the walk that started last is applied, also when an older one had the same key. Reports are untrusted and stay raw.
			if (state.history?.read === value.read) state.history = { status: 'ready', key: state.history.key, history: markRaw(value.history), reportsOmitted: value.reportsOmitted };
		} else if (action === 'layer-loading') {
			// Only the sidecars of one report stay in the memory of the page.
			const { reportId, layer, read } = value;
			if (state.layers?.reportId !== reportId) state.layers = { reportId };
			state.layers[layer] = { status: 'loading', read, values: markRaw(new Map()) };
		} else if (action === 'layer-read') {
			// Reads may finish out of order: only the read that started last for a layer is applied. The values are untrusted and stay raw.
			const { layer, read, values, failed = false } = value;
			if (state.layers?.[layer]?.read === read) state.layers[layer] = { status: 'ready', values: markRaw(values), failed };
		} else if (action === 'report-loading') {
			state.reports[value.key] = { status: 'loading', report: null, error: null, read: value.read };
		} else if (action === 'report-read') {
			// A report is untrusted: it shows only after adaptReport validates it (R9.1, R9.28).
			// `read` names the read that started. A read whose entry was replaced since then is late, and is dropped.
			const { key, data, error, read } = value;
			if (read !== undefined && state.reports[key]?.read !== read) return;
			if (error) state.reports[key] = { status: 'error', report: null, error };
			else {
				try {
					state.reports[key] = readyEntry(data);
					showReport(key, state.reports[key].report);
				} catch (problem) {
					state.reports[key] = { status: 'error', report: null, error: problem.message };
				}
			}
		} else if (action === 'run-report') {
			// R10.24: the run watch checked that this content names the run, so Run review shows this content, and not a second
			// read of the file: the file can change between two reads.
			if (value.reportId === null) {
				delete state.runReport[value.runId];
				delete state.runUnread[value.runId];
				delete state.reports[runReportKey(value.runId)];
			} else {
				const key = runReportKey(value.runId);
				try {
					const entry = readyEntry(value.report);
					state.reports[key] = entry;
					// An earlier read under the id can hold another content of the file.
					if (state.reports[value.reportId]?.status === 'ready') state.reports[value.reportId] = entry;
					showReport(value.reportId, entry.report);
					const row = state.reviews.get(entry.report);
					if (row) state.reviews.set(entry.report, { ...row, runs: [...new Set([...row.runs, value.runId])] });
				} catch (problem) {
					state.reports[key] = { status: 'error', report: null, error: problem.message };
				}
				state.runReport[value.runId] = value.reportId;
			}
		} else if (action === 'run-unread') {
			// R10.24: a report newer than the shown one that could not be read, or null.
			if (value.reportId === null) delete state.runUnread[value.runId];
			else state.runUnread[value.runId] = value.reportId;
		} else if (action === 'forget-run') {
			delete state.runUnread[value];
			delete state.progress[value];
			delete state.runReport[value];
			delete state.reports[runReportKey(value)];
		} else if (action === 'source') {
			if (value?.source === 'index') {
				const parsed = parseIndex(value.data);
				if (!parsed.ok) Object.assign(state, { source: 'error', sourceError: parsed.error, index: null });
				else Object.assign(state, { source: 'index', sourceError: null, index: parsed });
			} else if (value?.source === 'report') {
				// The review screen of the report opens directly; the hash forms are the adjacent ones (R10.23).
				Object.assign(state, { source: 'report', sourceError: null, report: value.data, reportUrl: value.url ?? null, adjacent: true });
				dispatch('report-read', { key: '', data: value.data });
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
