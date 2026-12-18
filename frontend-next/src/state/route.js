// Pure parse and build functions of the 2.0 hash (R10.26, R4.4). The hash is untrusted.
// Forms:
//   #runs                     Runs (also the empty hash in the store viewer)
//   #run/<run id>             Run review of a running run
//   #r-<report id>[/<view>[/<target id>/<viewport id>/<artifact>/<finding id>]][?mode=<mode>]
//                             the 1.x finding link of R10.14: overview, findings and info open the
//                             Finished run, evidence opens the Evidence screen
//   #tests, #component/<id>, #page/<id>, #layer/<id>
//   #live and its forms       R10.17, parsed by the Live page, in every viewer
// Next to an adjacent report.json (R10.23) the report part is absent: the empty hash and the
// 1.x forms without `r-<report id>` open that report, and the store forms other than #live show a notice.
// Ids other than a report id or a run id are checked against the loaded data later, not here.
// A notice never repeats text from the hash.

export const VIEWS = ['overview', 'evidence', 'findings', 'info'];
export const ARTIFACTS = ['screenshot', 'html', 'status', 'content', 'behavior', 'lighthouse'];
export const MODES = ['side-by-side', 'slider', 'difference', 'blink'];
export const ITEM_SCREENS = ['component', 'page', 'layer'];
// The navigation item of each screen (R10.22).
export const NAV_OF = {
	runs: 'runs', run: 'runs', report: 'runs', evidence: 'runs',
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
	runGone: 'The run of the link is not running and has no report yet. Runs opens instead.',
	view: 'The link names an unknown view. The run opens instead.',
	parts: 'The link has too many parts. The run opens instead.',
	artifact: 'The link names an unknown evidence type. The run opens instead.',
	mode: 'The link names an unknown mode. Side by side opens instead.',
	overlay: 'The overlay mode is not in this viewer. Side by side opens instead.',
	item: 'The link names no valid item. Tests opens instead.',
	adjacent: 'This viewer shows one report. It has no run list and no tests. The report opens instead.',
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
	screen, reportId: null, runId: null, id: null, view: null,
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
	if (decoded.includes(undefined) || queryParts.includes(undefined)) return report(NOTICES.unreadable);
	if (decoded.some(urlLike) || queryParts.some(urlLike)) return report(NOTICES.url);
	const view = decoded[0] || 'overview';
	if (!VIEWS.includes(view)) return report(NOTICES.view);
	if (view !== 'evidence' && view !== 'findings') return route('report', { ...at, view });
	if (decoded.length > 1 + PARTS.length) return report(NOTICES.parts);
	const result = route(view === 'evidence' ? 'evidence' : 'report', { ...at, view });
	PARTS.forEach((name, i) => { result[name] = decoded[i + 1] ? decoded[i + 1] : null; });
	if (result.artifact !== null && !ARTIFACTS.includes(result.artifact)) return report(NOTICES.artifact);
	if (result.artifact !== null && result.artifact !== 'screenshot') return result;
	const mode = queryMode(query);
	if (mode === undefined) return report(NOTICES.unreadable);
	if (mode === 'overlay') return { ...result, mode: 'side-by-side', notice: NOTICES.overlay };
	if (mode !== null && !MODES.includes(mode)) return { ...result, mode: 'side-by-side', notice: NOTICES.mode };
	result.mode = mode;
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
	if (adjacent) {
		if (VIEWS.includes(head)) return parseReport(null, segments, query);
		return home(['runs', 'run', 'tests', ...ITEM_SCREENS].includes(head) ? NOTICES.adjacent : NOTICES.unknownReport);
	}
	let result;
	if (head === 'runs' || head === 'tests') {
		if (segments.length !== 1) return home(NOTICES.unknown);
		result = route(head);
	} else if (head === 'run') {
		const id = segments.length === 2 ? decode(segments[1]) : undefined;
		if (!validId(id)) return home(NOTICES.run);
		result = route('run', { runId: id });
	} else if (ITEM_SCREENS.includes(head)) {
		const id = segments.length === 2 ? decode(segments[1]) : undefined;
		if (typeof id !== 'string' || id === '' || id.length > 160 || urlLike(id)) return route('tests', { notice: NOTICES.item });
		result = route(head, { id });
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
		case 'tests': return adjacent ? null : '#tests';
		case 'live': return '#live';
		case 'run': return adjacent || !validId(r.runId) ? null : `#run/${r.runId}`;
		case 'component': case 'page': case 'layer': return adjacent ? null : one(r.screen, r.id);
		case 'report': case 'evidence': break;
		default: return null;
	}
	if (!adjacent && !validId(r.reportId)) return null;
	const view = r.screen === 'evidence' ? 'evidence' : (r.view ?? 'overview');
	if (!VIEWS.includes(view) || (r.screen === 'report' && view === 'evidence')) return null;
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
