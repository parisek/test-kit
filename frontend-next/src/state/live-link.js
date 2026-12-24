// Pure parse, check and build functions of the Live page (R10.17 item 5, R10.70, R4.4), the same rules as the 1.x viewer.
// #live/<target id>/<side A>/<side B>/<viewport id>?layout=swap|side-by-side&zoom=fit|50|75|100&show=a|b&sync=on|off&height=viewport|window
// The hash and /live.json are untrusted. The hash never carries a URL (R10.14).
import { validId } from './route.js';

export const LAYOUTS = ['swap', 'side-by-side'];
export const ZOOMS = ['fit', '50', '75', '100'];
export const SHOWS = ['a', 'b'];
export const SYNCS = ['on', 'off'];
export const HEIGHTS = ['viewport', 'window'];
const PROXY_ORIGIN = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/;
const MAX_SIZE = 20000;
// The bound of each list of /live.json. A configuration holds at most 1000 targets (src/config/normalize.js), and `serve --live`
// lists each of them, so no target of a valid file is dropped (R10.17 item 1).
const MAX_LIST = 1000;

// R10.14: a Live hash is `#live`, or starts with `#live/` or `#live?`.
export function isLiveHash(hash) {
	return typeof hash === 'string' && /^#live(?:$|[/?])/.test(hash);
}

function decode(part) {
	try {
		return decodeURIComponent(part);
	} catch {
		return undefined;
	}
}

// Returns null for a hash that is not a Live hash. Otherwise the raw choices: an id that fails
// `validId` becomes `undefined`, so the resolver can say that the link held an unknown part.
export function parseLiveHash(hash) {
	if (!isLiveHash(hash)) return null;
	const body = hash.slice('#live'.length);
	const at = body.indexOf('?');
	const path = at < 0 ? body : body.slice(0, at);
	const query = at < 0 ? '' : body.slice(at + 1);
	const parts = path.split('/').slice(1);
	const id = (index) => {
		if (parts[index] === undefined || parts[index] === '') return null;
		const value = decode(parts[index]);
		return validId(value) ? value : undefined;
	};
	const result = { targetId: id(0), sideA: id(1), sideB: id(2), viewportId: id(3), layout: null, zoom: null, show: null, sync: null, height: null, extra: parts.length > 4 };
	const seen = new Set();
	for (const pair of query ? query.split('&') : []) {
		const eq = pair.indexOf('=');
		const key = decode(eq < 0 ? pair : pair.slice(0, eq));
		const value = decode(eq < 0 ? '' : pair.slice(eq + 1));
		// The key is text of a link: a name that every object inherits ("constructor") is an unknown key too.
		const known = { layout: LAYOUTS, zoom: ZOOMS, show: SHOWS, sync: SYNCS, height: HEIGHTS };
		const allowed = Object.hasOwn(known, key) ? known[key] : null;
		if (!allowed) { result.extra = true; continue; }
		// A repeated key is an unknown part too: the first value stands, so a later one never hides a bad one.
		if (seen.has(key)) { result.extra = true; continue; }
		seen.add(key);
		result[key] = allowed.includes(value) ? value : undefined;
	}
	return result;
}

function validPath(value) {
	return value === null || (typeof value === 'string' && value.length <= 2048 && value.startsWith('/') && !value.startsWith('//') && !/[\\\s\u0000-\u001f\u007f]/.test(value));
}

const size = (value) => Number.isSafeInteger(value) && value > 0 && value <= MAX_SIZE;

// Checks /live.json (R10.18 item 9). Each id passes `validId`; an entry that fails is dropped.
// A side origin must be `http://127.0.0.1:<port>` (R10.17 item 4). It must differ from the viewer
// origin and from every other side, because each proxy is an origin of its own (R10.18 item 2).
// Every side with a repeated origin or a repeated id is dropped.
export function readLiveIndex(input, { viewerOrigin = null } = {}) {
	if (!input || typeof input !== 'object') return null;
	const list = (value) => (Array.isArray(value) ? value.slice(0, MAX_LIST) : []);
	const valid = list(input.sides).filter((side) => side && validId(side.id) && typeof side.origin === 'string' && PROXY_ORIGIN.test(side.origin) && Number(PROXY_ORIGIN.exec(side.origin)[1]) <= 65535);
	const count = new Map();
	for (const side of valid) for (const key of [`o:${side.origin}`, `i:${side.id}`]) count.set(key, (count.get(key) ?? 0) + 1);
	const sides = valid.filter((side) => side.origin !== viewerOrigin && count.get(`o:${side.origin}`) === 1 && count.get(`i:${side.id}`) === 1)
		.map((side) => ({ id: side.id, origin: side.origin }));
	const sideIds = new Set(sides.map((side) => side.id));
	const targets = list(input.targets).filter((target) => target && validId(target.id) && target.paths && typeof target.paths === 'object')
		.map((target) => ({ id: target.id, paths: Object.fromEntries([...sideIds].map((id) => [id, validPath(target.paths[id]) ? target.paths[id] ?? null : null])) }));
	const viewports = list(input.viewports).filter((viewport) => viewport && validId(viewport.id) && size(viewport.width) && size(viewport.height))
		.map(({ id, width, height }) => ({ id, width, height }));
	if (sides.length < 2 || !targets.length || !viewports.length) return { sides, targets, viewports, usable: false };
	return { sides, targets, viewports, usable: true };
}

// The targets with a path on both picked sides (R10.17 item 1, R5.19).
export function targetsFor(index, sideA, sideB) {
	return index.targets.filter((target) => typeof target.paths[sideA] === 'string' && typeof target.paths[sideB] === 'string');
}

// Fills each omitted or unknown part with the first valid value (R10.17 item 5). Side B defaults
// to the first side that is not side A. `notice` is set when the link held an unknown part.
export function resolveLive(parsed, index) {
	const choice = parsed ?? { targetId: null, sideA: null, sideB: null, viewportId: null, layout: null, zoom: null, show: null, sync: null, height: null, extra: false };
	let unknown = Boolean(choice.extra);
	const pick = (value, options) => {
		if (value !== null && value !== undefined && options.includes(value)) return value;
		if (value !== null) unknown = true;
		return options[0] ?? null;
	};
	const sideIds = index.sides.map((side) => side.id);
	const sideA = pick(choice.sideA, sideIds);
	const sideB = pick(choice.sideB, sideIds.filter((id) => id !== sideA));
	const targetId = pick(choice.targetId, targetsFor(index, sideA, sideB).map((target) => target.id));
	const viewportId = pick(choice.viewportId, index.viewports.map((viewport) => viewport.id));
	const layout = pick(choice.layout, LAYOUTS);
	const zoom = pick(choice.zoom, ZOOMS);
	const show = pick(choice.show, SHOWS);
	const sync = pick(choice.sync, SYNCS);
	const height = pick(choice.height, HEIGHTS);
	return { targetId, sideA, sideB, viewportId, layout, zoom, show, sync, height, notice: unknown ? 'The link held an unknown part. The page shows the first valid choice instead.' : null };
}

// `sync` is the scroll sync of `side-by-side` (#468). An omitted value is `on`. `swap` keeps the value and ignores it.
// `height` is the frame height (#469). An omitted value is `viewport`.
// Two sides without a common target leave the target empty (`#live//a/b/desktop?...`): the link keeps the picked sides, the
// viewport and the view settings, and the parser reads an empty part as an omitted one (R10.17 item 5).
// `path: true` builds the path part only, for a link into the Live page (R10.75): side B may be null and is then left
// out (`#live/<target>/<side A>//<viewport>`), and an id that fails gives null.
export function buildLiveHash({ targetId, sideA, sideB, viewportId, layout, zoom, show, sync = 'on', height = 'viewport' }, { path = false } = {}) {
	if (path) {
		if (![targetId, sideA, viewportId].every(validId) || (sideB !== null && !validId(sideB))) return null;
		return `#live/${encodeURIComponent(targetId)}/${encodeURIComponent(sideA)}/${sideB === null ? '' : encodeURIComponent(sideB)}/${encodeURIComponent(viewportId)}`;
	}
	const ids = [targetId, sideA, sideB, viewportId];
	if (!(targetId === null || validId(targetId)) || !ids.slice(1).every(validId) || !LAYOUTS.includes(layout) || !ZOOMS.includes(zoom) || !SHOWS.includes(show) || !SYNCS.includes(sync) || !HEIGHTS.includes(height)) return '#live';
	return `#live/${ids.map((id) => encodeURIComponent(id ?? '')).join('/')}?layout=${layout}&zoom=${zoom}&show=${show}&sync=${sync}&height=${height}`;
}

// R10.17 item 4: the frame src is the proxy origin of the side plus the target path, or null.
export function frameSource(index, sideId, targetId) {
	const side = index.sides.find((entry) => entry.id === sideId);
	const target = index.targets.find((entry) => entry.id === targetId);
	const path = target?.paths[sideId];
	if (!side || typeof path !== 'string' || !PROXY_ORIGIN.test(side.origin) || !validPath(path)) return null;
	return `${side.origin}${path}`;
}

// R10.17 item 8: the measurement of exactly the shown cell. `--config` stays a placeholder.
// Every value is a checked id, so the text needs no shell quoting.
export function measureCommand({ targetId, sideA, sideB, viewportId }) {
	if (![targetId, sideA, sideB, viewportId].every(validId)) return null;
	return `test-kit before --config FILE --side ${sideA} --target ${targetId} --viewport ${viewportId} && test-kit after --config FILE --side ${sideB} --target ${targetId} --viewport ${viewportId}`;
}

// R10.18 item 6: a valid scroll ratio is a finite number from 0 to 1.
export function validRatio(value) {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

// R10.17 item 3: one scale factor for each frame, at most 1.
export function scaleFactor(zoom, paneWidth, viewportWidth) {
	if (zoom !== 'fit') return Number(zoom) / 100;
	if (!(paneWidth > 0) || !(viewportWidth > 0)) return 1;
	return Math.min(1, paneWidth / viewportWidth);
}

// R10.17 item 3 (#469): the height of the frame in CSS px, which is the viewport height that the page sees.
// `viewport` is the height of the viewport. `window` fills the window height less WINDOW_MARGIN, at the
// current scale, and is never less than the viewport height and never more than MAX_SIZE.
export const WINDOW_MARGIN = 48;
export function frameHeight(height, viewportHeight, windowHeight, factor) {
	if (!size(viewportHeight)) return 0;
	if (height !== 'window' || !(windowHeight > WINDOW_MARGIN) || !(factor > 0) || !Number.isFinite(windowHeight) || !Number.isFinite(factor)) return viewportHeight;
	return Math.min(MAX_SIZE, Math.max(viewportHeight, Math.floor((windowHeight - WINDOW_MARGIN) / factor)));
}

// R10.17 item 2 (#468): the scroll sync of `side-by-side`. A frame that the viewer scrolls sends
// scroll messages back, many of them on a page with `scroll-behavior: smooth`. `guard[side]` holds
// the ratio that the viewer sent to that side, the time it was sent and the time until which the viewer
// ignores the messages of that side. The guard first waits SYNC_HOLD_MS for an answer. Each message
// that the guard ignores moves the end to SYNC_SETTLE_MS after it, so a smooth scroll stays guarded
// while it runs. The guard never lasts longer than SYNC_MAX_MS. Without the guard the two frames move
// each other in a loop. `dist` is the distance of the frame from the target, from the ratio of the
// frame before the post (`ratios`) and then from each message. An echo only comes closer to the target,
// or stops short of it where the page rounds the scroll position. `moved` is set when a message goes
// further from the target than the one before: only a person's scroll does that.
export const SYNC_HOLD_MS = 500;
export const SYNC_SETTLE_MS = 150;
export const SYNC_MAX_MS = 1500;
const AWAY = 0.001;
export function syncStep(guard, from, value, now, ratios = {}) {
	if (!SHOWS.includes(from) || !validRatio(value) || !Number.isFinite(now)) return { guard, post: null };
	const to = from === 'a' ? 'b' : 'a';
	const held = guard[from];
	if (held && now < held.until) {
		const until = Math.min(held.at + SYNC_MAX_MS, now + SYNC_SETTLE_MS);
		const dist = Math.abs(value - held.target);
		const moved = held.moved || dist > held.dist + AWAY;
		return { guard: { ...guard, [from]: { ...held, until, last: value, dist, moved } }, post: null };
	}
	const dist = validRatio(ratios[to]) ? Math.abs(ratios[to] - value) : 1;
	return { guard: { ...guard, [from]: null, [to]: { target: value, at: now, until: now + SYNC_HOLD_MS, dist, moved: false } }, post: { side: to, ratio: value } };
}

// When a guard ends, the person may have scrolled that frame while the guard ignored it. If a message
// of that frame went further from the target (`moved`), and its last ratio differs from the other frame
// by more than SYNC_TOLERANCE, the other frame follows once. A frame that sent nothing (a page that
// cannot scroll, or whose script does not answer), or that stopped short of the target because the
// page rounds its scroll position, never pulls the other frame.
export const SYNC_TOLERANCE = 0.01;
export function syncSettle(guard, ratios, now) {
	let next = guard;
	let post = null;
	for (const side of SHOWS) {
		const held = next[side];
		if (!held || now < held.until) continue;
		next = { ...next, [side]: null };
		const other = side === 'a' ? 'b' : 'a';
		const last = held.last;
		if (!post && held.moved && validRatio(last) && validRatio(ratios[other]) && Math.abs(last - ratios[other]) > SYNC_TOLERANCE) {
			post = { side: other, ratio: last };
			next = { ...next, [other]: { target: last, at: now, until: now + SYNC_HOLD_MS, dist: 1, moved: false } };
		}
	}
	return { guard: next, post };
}

// R10.75: "Open in Live" of Evidence and Page. The Live link of one cell of a report: side A is the side of the run
// of `pair.aRunId`, side B the side of the run of `pair.bRunId`. When the two are the same side (a pair of `before`
// and `after`), or the report is a subject report, side B is left out and the Live page takes the first side that is
// not side A (R10.17 item 5). A design side is not offered (R5.5): the browser side of that pair is then side A, and a
// pair of two design sides has no link. Returns null when an id fails `validId`.
export function liveLinkOf(report, targetId, viewportId) {
	const runOf = (runId) => (typeof runId === 'string' ? report?.runs?.find((run) => run.id === runId) ?? null : null);
	const isDesign = (run) => run?.settings?.sides?.[run.side]?.kind === 'design';
	const runs = report?.pair ? [runOf(report.pair.aRunId), runOf(report.pair.bRunId)] : [runOf(report?.subject?.runId)];
	const sides = runs.filter((run) => !isDesign(run)).map((run) => run?.side ?? null);
	const [sideA, sideB = null] = sides;
	// A side that the report does not name in a usable form gives no link: Live must not show another side in its place.
	if (!sides.length || !sides.every(validId)) return null;
	return buildLiveHash({ targetId, sideA, sideB: sideB !== sideA ? sideB : null, viewportId }, { path: true });
}
