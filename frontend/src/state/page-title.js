// The title of the browser tab (#148, kept from 1.x): the item, the report with its date, and the name of the tool, so
// tabs and history entries differ. Report data is untrusted: the title is text only. Pure (R4.4).
import { LAYER_LABEL } from './layer-model.js';

const MAX = 200;
const text = (value) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, MAX) : null);
const SCREENS = { runs: 'Runs', tests: 'Tests', live: 'Live' };
const REPORT_SCREENS = { report: null, evidence: 'Evidence', exceptions: 'Exceptions' };

/**
 * `view` is the part of the page that shows (App.vue), `route` its route. `report` is the loaded report of a report
 * screen or null, `progress` the progress of the run of Run review or null. `date(iso)` and `clock(iso)` format times.
 */
export function pageTitle({ view, route, report = null, progress = null, date, clock }) {
	const parts = [];
	if (Object.hasOwn(REPORT_SCREENS, view)) {
		parts.push(REPORT_SCREENS[view]);
		if (view === 'evidence') parts.push(text(route.targetId));
		parts.push(report ? text(report.meta?.title) ?? 'Comparison' : text(route.reportId));
		if (typeof report?.meta?.generated === 'string') parts.push(date(report.meta.generated));
	} else if (view === 'run') parts.push(progress ? `Run ${clock(progress.startedAt)}` : `Run ${route.runId}`);
	else if (view === 'component' || view === 'page') parts.push(text(route.id));
	else if (view === 'layer') parts.push(LAYER_LABEL[route.id]);
	else parts.push(SCREENS[view]);
	return [...parts.filter(Boolean), 'test kit'].join(' · ');
}
