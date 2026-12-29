// Pure model of the header path (R10.22, R4.4): the parts from the run down to the current item. Each part is a
// link to its level and is the only way up. Labels come from untrusted data and stay text; links come from buildRoute.
import { LAYER_LABEL } from './layer-model.js';
import { buildRoute } from './route.js';

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
// The names of the evidence types (R10.30).
export const ARTIFACT_LABELS = { screenshot: 'Visual', html: 'HTML', status: 'HTTP', content: 'Content', behavior: 'Behavior', lighthouse: 'Speed', a11y: 'Accessibility', layout: 'Design' };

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
// Only ids matched against the loaded data show (R10.26, R10.21): a report that the index lists (or the adjacent
// report), and an item for which `hasItem(targetId, viewportId)` is true. A component, a page and a layer are a level
// under Tests, or under the run next to an adjacent report, which has no Tests (R10.22, R10.23, R10.60, R10.85).
// `knows(screen, id)` says that the report of the screen holds the component or the page.
export function headerPath(route, { index = null, report = null, progress = null, adjacent = false, time = (iso) => iso, hasItem = () => false, hasArtifact = () => false, knows = () => false } = {}) {
	if (!route) return [];
	const options = { adjacent };
	const top = () => (adjacent ? headerPath({ screen: 'report', view: 'overview' }, { report, adjacent, time }) : [{ label: 'Tests', href: buildRoute({ screen: 'tests' }), record: false, time: null }]);
	// R10.70: the Live page shows "Live" as its path. Next to an adjacent report the path starts at that run (R10.23), and it
	// is the way back to the report.
	if (route.screen === 'live') return [...(adjacent ? top() : []), { label: 'Live', href: '#live', record: false, time: null }];
	if (route.screen === 'run') {
		const href = buildRoute({ screen: 'run', runId: route.runId }, options);
		const started = progress?.startedAt ?? null;
		return href ? [started ? { label: `Run ${time(started)}`, href, record: false, time: started } : { label: route.runId, href, record: true, time: null }] : [];
	}
	if (route.screen === 'layer') {
		return [...top(), { label: LAYER_LABEL[route.id], href: buildRoute({ screen: 'layer', id: route.id }, options), record: false, time: null }];
	}
	if (route.screen === 'component' || route.screen === 'page') {
		const href = knows(route.screen, route.id) ? buildRoute({ screen: route.screen, id: route.id }, options) : null;
		return [...top(), ...(href ? [{ label: route.id, href, record: true, time: null }] : [])];
	}
	if (!['report', 'evidence', 'exceptions'].includes(route.screen)) return [];
	if (adjacent ? !report : !index?.reports?.some((row) => row.id === route.reportId)) return [];
	const parts = [];
	const at = reportTime(route, { index, report, adjacent });
	const runHref = buildRoute({ screen: 'report', reportId: route.reportId, view: 'overview' }, options);
	if (runHref !== null) {
		parts.push(at ? { label: `Run ${time(at)}`, href: runHref || '#', record: false, time: at }
			: { label: adjacent ? 'Run' : route.reportId, href: runHref || '#', record: !adjacent, time: null });
	}
	if (route.screen === 'exceptions') {
		const href = buildRoute({ screen: 'exceptions', reportId: route.reportId }, options);
		if (href) parts.push({ label: 'Exceptions', href, record: false, time: null });
	}
	if (route.screen === 'evidence' && route.targetId && hasItem(route.targetId, route.viewportId)) {
		const item = { screen: 'evidence', reportId: route.reportId, targetId: route.targetId, viewportId: route.viewportId, artifact: route.artifact };
		const href = buildRoute(item, options);
		// The evidence type shows only when the cell has it; else the screen opens another type with a notice.
		const words = [route.targetId, route.viewportId, hasArtifact(route.targetId, route.viewportId, route.artifact) ? ARTIFACT_LABELS[route.artifact] : null].filter(Boolean);
		if (href) parts.push({ label: words.join(' · '), href, record: false, time: null });
	}
	return parts;
}
