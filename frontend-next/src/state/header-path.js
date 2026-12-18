// Pure model of the header path (R10.22, R4.4): the parts from the run down to the current item. Each part is a
// link to its level and is the only way up. Labels come from untrusted data and stay text; links come from buildRoute.
import { buildRoute } from './route.js';

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
// The names of the evidence types (R10.30).
export const ARTIFACT_LABELS = { screenshot: 'Visual', html: 'HTML', status: 'HTTP', content: 'Content', behavior: 'Behavior', lighthouse: 'Speed' };

// The time a report was made: its row of index.json, or `meta.generated` of an adjacent report.json (R10.13).
function reportTime(route, { index, report, adjacent }) {
	if (adjacent) {
		const value = report?.meta?.generated;
		return typeof value === 'string' && ISO.test(value) ? value : null;
	}
	return index?.reports?.find((row) => row.id === route.reportId)?.createdAt ?? null;
}

/**
 * The parts of the path, top first: [{ label, href, record, time }]. `record` marks a label that is an id (record
 * style); `time` is the ISO time of a label that names one. `time(iso)` formats a local clock time. An empty list
 * means the screen is a level of the navigation itself.
 */
export function headerPath(route, { index = null, report = null, progress = null, adjacent = false, time = (iso) => iso } = {}) {
	if (!route) return [];
	const options = { adjacent };
	if (route.screen === 'run') {
		const href = buildRoute({ screen: 'run', runId: route.runId }, options);
		const started = progress?.startedAt ?? null;
		return href ? [started ? { label: `Run ${time(started)}`, href, record: false, time: started } : { label: route.runId, href, record: true, time: null }] : [];
	}
	if (['component', 'page', 'layer'].includes(route.screen)) {
		const href = buildRoute({ screen: route.screen, id: route.id }, options);
		return href ? [{ label: route.id, href, record: true, time: null }] : [];
	}
	if (route.screen !== 'report' && route.screen !== 'evidence') return [];
	const parts = [];
	const at = reportTime(route, { index, report, adjacent });
	const runHref = buildRoute({ screen: 'report', reportId: route.reportId, view: 'overview' }, options);
	if (runHref !== null) {
		parts.push(at ? { label: `Run ${time(at)}`, href: runHref || '#', record: false, time: at }
			: { label: adjacent ? 'Run' : route.reportId, href: runHref || '#', record: !adjacent, time: null });
	}
	if (route.screen === 'evidence' && route.targetId) {
		const item = { screen: 'evidence', reportId: route.reportId, targetId: route.targetId, viewportId: route.viewportId, artifact: route.artifact };
		const href = buildRoute(item, options);
		const words = [route.targetId, route.viewportId, ARTIFACT_LABELS[route.artifact]].filter(Boolean);
		if (href) parts.push({ label: words.join(' · '), href, record: false, time: null });
	}
	return parts;
}
