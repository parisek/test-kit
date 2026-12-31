// Pure parse and build functions of the 2.0 hash (R10.26, R4.4). The hash is untrusted.
// Forms:
//   #runs                     Runs (also the empty hash in the store viewer)
//   #run/<run id>             Run review of a running run
//   #r-<report id>[/<view>[/<target id>/<viewport id>/<artifact>/<finding id>]][?mode=<mode>]
//                             the 1.x finding link of R10.14: overview, findings and info open the
//                             review screen, evidence opens the review screen or the Evidence screen (R10.94)
//   #r-<report id>/exceptions the review screen too (R10.94), `#exceptions` next to an adjacent report.json
//   #tests[?filter=<filter>&viewport=<viewport id>&q=<search>]   the Tests atlas (R10.63)
//   #component/<id>[?tab=<tab>&sort=<sort>], #page/<id>[?tab=<tab>]   also next to an adjacent report.json (R10.60),
//                             with the tab (R10.64, R10.65) and the sort of the tests of a component
//   #layer/<layer id>[?page=<target id>]   a site layer (R10.80, R10.85), also next to an adjacent report.json
//   #live and its forms       R10.17, parsed by the Live page, in every viewer
// Next to an adjacent report.json (R10.23) the report part is absent: the empty hash and the
// 1.x forms without `r-<report id>` open that report, and the store forms (#runs, #run, #tests, #r-) show a notice.
// Ids other than a report id or a run id are checked against the loaded data later, not here.
// A notice never repeats text from the hash.

import { LAYER_IDS } from '../../../src/report/site-layers.js';

export const VIEWS = ['overview', 'evidence', 'findings', 'info', 'exceptions'];
export const ARTIFACTS = ['screenshot', 'html', 'status', 'content', 'behavior', 'lighthouse', 'a11y', 'layout'];
export const MODES = ['side-by-side', 'slider', 'difference', 'blink'];
export const ITEM_SCREENS = ['component', 'page', 'layer'];
// R10.63: the filters of the Tests atlas, `all` first (the default), and the longest search.
export const TEST_FILTERS = ['all', 'not-selected', 'no-design', 'differences', 'slower'];
export const SEARCH_MAX = 100;
// R10.64, R10.65: the tabs of Component and Page, and the sorts of the tests of a component. The first is the default.
export const ITEM_TABS = { component: ['overview', 'tests', 'where'], page: ['structure', 'tests', 'history'] };
export const COMPONENT_SORTS = ['type', 'unstable'];
// The navigation item of each screen (R10.22).
export const NAV_OF = {
	runs: 'runs', run: 'runs', report: 'runs', evidence: 'runs', exceptions: 'runs',
	tests: 'tests', component: 'tests', page: 'tests', layer: 'tests',
	live: 'live',
};

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/;
export const validId = (value) => typeof value === 'string' && ID.test(value);
const PARTS = ['targetId', 'viewportId', 'artifact', 'findingId'];
// The hash never carries a URL (R10.14): a part with ":", "/" or "\" is refused, after the
// characters that a browser drops inside a URL are removed.
const urlLike = (part) => /[:/\\]/.test(part.replace(/[\s\p{Cc}\p{Cf}]/gu, ''));

export const NOTICES = {
	unknown: 'The link names a page that this viewer does not have. Runs opens instead.',
	unknownReport: 'The link names a page that this viewer does not have. The report opens instead.',
	unreadable: 'A part of the link cannot be read.',
	url: 'The link holds a URL. A link part must be an id.',
	report: 'The link names no valid report. Runs opens instead.',
	run: 'The link names no valid run. Runs opens instead.',
	runGone: 'No progress of the run of the link can be read. Runs opens instead.',
	view: 'The link names an unknown view. The run opens instead.',
	parts: 'The link has too many parts. The run opens instead.',
	itemParts: 'The link has too many parts. The item opens without the last ones.',
	artifact: 'The link names an unknown evidence type. The run opens instead.',
	evidenceType: 'The link names an unknown evidence type. The item opens with a type of the report.',
	mode: 'The link names an unknown mode. Side by side opens instead.',
	overlay: 'An overlay has no link in this viewer. Side by side opens instead.',
	item: 'The link names no valid item. Tests opens instead.',
	itemReport: 'The link names no valid item. The report opens instead.',
	layer: 'The link names an unknown layer. Tests opens instead.',
	layerReport: 'The link names an unknown layer. The report opens instead.',
	adjacent: 'This viewer shows one report. It has no run list and no tests. The report opens instead.',
	testsPart: 'The link has a part that Tests does not have. Tests opens instead.',
	filter: 'The link names an unknown filter. Everything shows instead.',
	tab: 'The link names an unknown tab. It is not used.',
	sort: 'The link names an unknown sort. It is not used.',
	search: 'The search of the link is not plain text. It is not used.',
	// R10.14: a typed search goes into the hash, and the hash never carries a URL.
	searchTyped: 'The search cannot hold a colon, a slash, a backslash or a control character. It is not used.',
	query: 'The link has a part that this page does not use. It is not used.',
};

function decode(part) {
	try {
		return decodeURIComponent(part);
	} catch {
		return undefined;
	}
}

function encode(part) {
	try {
		return encodeURIComponent(part);
	} catch {
		return undefined;
	}
}

const route = (screen, fields = {}) => ({
	screen, reportId: null, runId: null, id: null, page: null, view: null, filter: null, viewport: null, q: null, tab: null, sort: null,
	targetId: null, viewportId: null, artifact: null, findingId: null, mode: null, notice: null, ...fields,
});

function queryMode(query) {
	let mode = null;
	for (const pair of query.split('&')) {
		if (pair === '') continue;
		const at = pair.indexOf('=');
		const key = decode(at < 0 ? pair : pair.slice(0, at));
		const value = decode(at < 0 ? '' : pair.slice(at + 1));
		if (key === undefined || value === undefined) return undefined;
		if (key === 'mode') mode = value === '' ? null : value;
	}
	return mode;
}

// The report forms of R10.14. `segments` starts with the view.
function parseReport(reportId, segments, query) {
	const at = { reportId };
	const report = (notice) => route('report', { ...at, view: 'overview', notice });
	const decoded = segments.map(decode);
	const queryParts = query === '' ? [] : query.split(/[&=]/).map(decode);
	// R10.26: a bad part opens the nearest valid level. That is the item, when the link names one before the bad part.
	const problem = (part) => (part === undefined ? NOTICES.unreadable : urlLike(part) ? NOTICES.url : null);
	const bad = decoded.findIndex((part) => problem(part) !== null);
	const badQuery = queryParts.map(problem).find(Boolean) ?? null;
	if (bad === 0) return report(problem(decoded[0]));
	const view = decoded[0] || 'overview';
	if (!VIEWS.includes(view)) return report(NOTICES.view);
	// R10.26, R10.50: a 1.x link of Findings that names a finding opens the evidence of that finding.
	const named = view === 'findings' && Boolean(decoded[PARTS.length]) && (bad < 0 || bad > PARTS.length);
	const evidence = view === 'evidence' || named;
	const place = named || (evidence && bad !== 1 && Boolean(decoded[1]));
	if (!place && bad > 0) return report(problem(decoded[bad]));
	// The path is valid, so a bad query keeps the screen that the path names (R10.26).
	// R10.44: the form of Exceptions has no more parts and no query.
	if (view === 'exceptions') return route('exceptions', { ...at, view, notice: badQuery ?? (decoded.length > 1 || query !== '' ? NOTICES.query : null) });
	if (view !== 'evidence' && view !== 'findings') return route('report', { ...at, view, notice: badQuery });
	if (!place && decoded.length > 1 + PARTS.length) return report(NOTICES.parts);
	const result = route(evidence ? 'evidence' : 'report', { ...at, view: evidence ? 'evidence' : view });
	PARTS.forEach((name, i) => { result[name] = (bad < 0 || i + 1 < bad) && decoded[i + 1] ? decoded[i + 1] : null; });
	if (bad > 0) return { ...result, notice: problem(decoded[bad]) };
	if (decoded.length > 1 + PARTS.length) return { ...result, notice: NOTICES.itemParts };
	if (result.artifact !== null && !ARTIFACTS.includes(result.artifact)) {
		// The nearest valid level is the item, when the link names one (R10.26).
		return result.screen === 'evidence' && result.targetId ? { ...result, artifact: null, notice: NOTICES.evidenceType } : report(NOTICES.artifact);
	}
	if (badQuery) return { ...result, notice: badQuery };
	if (result.artifact !== null && result.artifact !== 'screenshot') return result;
	const mode = queryMode(query);
	if (mode === 'overlay') return { ...result, mode: 'side-by-side', notice: NOTICES.overlay };
	if (mode !== null && !MODES.includes(mode)) return { ...result, mode: 'side-by-side', notice: NOTICES.mode };
	result.mode = mode;
	return result;
}

// R10.63: `#tests?filter=&viewport=&q=`. A value that fails its rule is dropped with a notice; the rest stays.
// The viewport is checked against `meta.viewports` of the last finished run later, as every id (R10.26).
function parseTests(query) {
	const result = route('tests');
	for (const pair of query === '' ? [] : query.split('&')) {
		if (pair === '') continue;
		const at = pair.indexOf('=');
		const key = decode(at < 0 ? pair : pair.slice(0, at));
		const value = decode(at < 0 ? '' : pair.slice(at + 1));
		if (key === undefined || value === undefined) { result.notice = NOTICES.unreadable; continue; }
		if (urlLike(key) || urlLike(value)) { result.notice = NOTICES.url; continue; }
		if (key === 'filter') {
			if (TEST_FILTERS.includes(value)) result.filter = value === 'all' ? null : value;
			else result.notice = NOTICES.filter;
		} else if (key === 'viewport') {
			if (value === '') continue;
			if (validId(value)) result.viewport = value;
			else result.notice = NOTICES.unreadable;
		} else if (key === 'q') {
			// The search is plain text: no control or format character, at most 100 characters.
			const text = value.slice(0, SEARCH_MAX);
			if (/[\p{Cc}\p{Cf}]/u.test(text)) result.notice = NOTICES.search;
			else result.q = text.trim() === '' ? null : text;
		} else {
			result.notice = NOTICES.query;
		}
	}
	return result;
}

// R10.85: `#layer/<layer id>?page=<target id>`. The layer id is checked against its list. The page is matched against
// the report later, as every id (R10.26).
function parseLayer(segments, query, adjacent) {
	const id = segments.length === 2 ? decode(segments[1]) : undefined;
	if (!LAYER_IDS.includes(id)) return adjacent ? route('report', { view: 'overview', notice: NOTICES.layerReport }) : route('tests', { notice: NOTICES.layer });
	const result = route('layer', { id });
	for (const pair of query.split('&')) {
		if (pair === '') continue;
		const at = pair.indexOf('=');
		const key = decode(at < 0 ? pair : pair.slice(0, at));
		const value = decode(at < 0 ? '' : pair.slice(at + 1));
		if (key === undefined || value === undefined) result.notice = NOTICES.unreadable;
		else if (urlLike(key) || urlLike(value)) result.notice = NOTICES.url;
		else if (key !== 'page') result.notice = NOTICES.query;
		else if (value.length > 160) result.notice = NOTICES.unreadable;
		else if (value !== '') result.page = value;
	}
	return result;
}

// R10.64, R10.65: the query of `#component/<id>` and `#page/<id>`. A value that fails its list is dropped with a notice.
// The default gives null. Next to an adjacent report.json there is no sort: Least stable compares the runs of a history.
function parseItem(screen, id, query, adjacent) {
	const result = route(screen, { id });
	const lists = { tab: ITEM_TABS[screen], ...(screen === 'component' && !adjacent ? { sort: COMPONENT_SORTS } : {}) };
	for (const pair of query.split('&')) {
		if (pair === '') continue;
		const at = pair.indexOf('=');
		const key = decode(at < 0 ? pair : pair.slice(0, at));
		const value = decode(at < 0 ? '' : pair.slice(at + 1));
		if (key === undefined || value === undefined) result.notice = NOTICES.unreadable;
		else if (urlLike(key) || urlLike(value)) result.notice = NOTICES.url;
		else if (!Object.hasOwn(lists, key)) result.notice = NOTICES.query;
		else if (lists[key].includes(value)) result[key] = value === lists[key][0] ? null : value;
		else result.notice = NOTICES[key];
	}
	return result;
}

// Returns the route of a hash. Every hash gives a route: an unknown or undecodable part gives a
// notice and the nearest valid level (R10.26).
export function parseRoute(hash, options) {
	const adjacent = options?.adjacent === true;
	const body = typeof hash === 'string' ? hash.replace(/^#/, '') : '';
	const home = (notice = null) => (adjacent ? route('report', { view: 'overview', notice }) : route('runs', { notice }));
	if (body === '') return home();
	// #live is the Live page in every viewer, also next to an adjacent report.json (R10.14, R10.17).
	if (/^live(?:$|[/?])/.test(body)) return route('live');
	const cut = body.indexOf('?');
	const path = cut < 0 ? body : body.slice(0, cut);
	const query = cut < 0 ? '' : body.slice(cut + 1);
	const segments = path.split('/');
	if (segments.length > 1 && segments[segments.length - 1] === '') segments.pop();
	if (segments[0].startsWith('r-')) {
		if (adjacent) return home(NOTICES.adjacent);
		const id = decode(segments[0].slice(2));
		if (!validId(id)) return home(NOTICES.report);
		return parseReport(id, segments.slice(1), query);
	}
	// Each part is decoded before use (R10.14).
	const head = decode(segments[0]);
	if (head === undefined) return home(NOTICES.unreadable);
	if (head === 'layer') return parseLayer(segments, query, adjacent);
	if (adjacent && !ITEM_SCREENS.includes(head)) {
		if (VIEWS.includes(head)) return parseReport(null, segments, query);
		return home(['runs', 'run', 'tests'].includes(head) ? NOTICES.adjacent : NOTICES.unknownReport);
	}
	let result;
	if (head === 'tests') {
		// Tests is the nearest valid level (R10.26).
		if (segments.length !== 1) return route('tests', { notice: NOTICES.testsPart });
		return parseTests(query);
	}
	if (head === 'runs') {
		if (segments.length !== 1) return home(NOTICES.unknown);
		result = route(head);
	} else if (head === 'run') {
		const id = segments.length === 2 ? decode(segments[1]) : undefined;
		if (!validId(id)) return home(NOTICES.run);
		result = route('run', { runId: id });
	} else if (ITEM_SCREENS.includes(head)) {
		const id = segments.length === 2 ? decode(segments[1]) : undefined;
		if (typeof id !== 'string' || id === '' || id.length > 160 || urlLike(id)) return adjacent ? home(NOTICES.itemReport) : route('tests', { notice: NOTICES.item });
		return parseItem(head, id, query, adjacent);
	} else {
		return home(NOTICES.unknown);
	}
	// These forms take no query. Its keys and values are still checked, as in every form (R10.14, R10.26).
	if (query !== '') {
		const queryParts = query.split(/[&=]/).map(decode);
		if (queryParts.includes(undefined)) result.notice = NOTICES.unreadable;
		else if (queryParts.some(urlLike)) result.notice = NOTICES.url;
	}
	return result;
}

// Builds the hash of a route. Returns null when the route cannot form a valid link.
export function buildRoute(value, options) {
	const adjacent = options?.adjacent === true;
	const r = value ?? {};
	const one = (name, id) => {
		const part = typeof id === 'string' && id !== '' && !urlLike(id) ? encode(id) : undefined;
		return part === undefined ? null : `#${name}/${part}`;
	};
	switch (r.screen) {
		case 'runs': return adjacent ? null : '#runs';
		case 'tests': {
			if (adjacent) return null;
			const parts = [];
			if (r.filter && r.filter !== 'all') {
				if (!TEST_FILTERS.includes(r.filter)) return null;
				parts.push(`filter=${r.filter}`);
			}
			if (r.viewport) {
				if (!validId(r.viewport)) return null;
				parts.push(`viewport=${encode(r.viewport)}`);
			}
			if (typeof r.q === 'string' && r.q.trim() !== '') {
				const q = encode(r.q.slice(0, SEARCH_MAX));
				if (q === undefined || urlLike(r.q) || /[\p{Cc}\p{Cf}]/u.test(r.q)) return null;
				parts.push(`q=${q}`);
			}
			return parts.length ? `#tests?${parts.join('&')}` : '#tests';
		}
		case 'live': return '#live';
		case 'run': return adjacent || !validId(r.runId) ? null : `#run/${r.runId}`;
		// R10.60: Component and Page open next to an adjacent report.json too, with the same form.
		case 'component': case 'page': {
			const base = one(r.screen, r.id);
			const parts = [];
			for (const [key, list] of [['tab', ITEM_TABS[r.screen]], ['sort', r.screen === 'component' && !adjacent ? COMPONENT_SORTS : []]]) {
				const value = r[key] ?? null;
				if (value === null || value === list[0]) continue;
				if (!list.includes(value)) return null;
				parts.push(`${key}=${value}`);
			}
			return base === null || parts.length === 0 ? base : `${base}?${parts.join('&')}`;
		}
		case 'layer': {
			if (!LAYER_IDS.includes(r.id)) return null;
			if ((r.page ?? null) === null) return `#layer/${r.id}`;
			const page = typeof r.page === 'string' && r.page !== '' && r.page.length <= 160 && !urlLike(r.page) ? encode(r.page) : undefined;
			return page === undefined ? null : `#layer/${r.id}?page=${page}`;
		}
		case 'report': case 'evidence': case 'exceptions': break;
		default: return null;
	}
	if (!adjacent && !validId(r.reportId)) return null;
	const view = r.screen === 'report' ? (r.view ?? 'overview') : r.screen;
	if (!VIEWS.includes(view) || (r.screen === 'report' && ['evidence', 'exceptions'].includes(view))) return null;
	const parts = [];
	if (view === 'evidence' || view === 'findings') {
		const values = PARTS.map((name) => r[name] ?? null);
		if (values.some((part) => part !== null && (typeof part !== 'string' || part === '' || urlLike(part)))) return null;
		if (values[2] !== null && !ARTIFACTS.includes(values[2])) return null;
		parts.push(view, ...values);
	} else if (view !== 'overview') {
		parts.push(view);
	}
	while (parts.length && parts[parts.length - 1] === null) parts.pop();
	const segments = parts.map((part) => (part === null ? '' : encode(part)));
	if (segments.includes(undefined)) return null;
	if (!adjacent) segments.unshift(`r-${r.reportId}`);
	let hash = `#${segments.join('/')}`;
	const mode = r.mode ?? null;
	const scoped = view === 'evidence' || view === 'findings';
	if (mode !== null && scoped && ((r.artifact ?? null) === null || r.artifact === 'screenshot')) {
		if (!MODES.includes(mode)) return null;
		hash += `?mode=${mode}`;
	}
	return hash === '#' ? '' : hash;
}
