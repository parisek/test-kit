// "Slower than usual" of a finished run (R10.43, R10.62, R4.4): the components and pages of one report whose time is
// above the median of the comparable older reports. The rule is `timeFacts` of src/report/atlas.js, which Tests and
// `tests --atlas` use too. A change of time is never a class, a finding or a verdict.
import { historyIds, timeFacts } from '../../../src/report/atlas.js';
import { historyItems, timeText } from './tests-model.js';
import { titleOf } from './title.js';

// R10.62: whether the history walk (the newest 10 reports) holds the report. Outside it there is no median, so the
// page reads no history file for it.
export const inHistory = (index, reportId) => historyIds(historyItems(index)).some((item) => item.id === reportId);

/**
 * The facts of the part. `note` says why there is no list; `items` are the slower rows, the largest change first.
 * A row without a time or without a median is counted, so "none is slower" never covers a row that has no answer
 * (principle 1). `history` is `state.history`. `report` is the report that the screen shows: its times come from this
 * content, never from the history's own read of the file, because the file can change between two reads (R10.24).
 */
export function slowerView({ index, history, reportId, report, adjacent = false }) {
	const none = (note, loading = false) => ({ note, loading, items: [], compared: 0, noTime: 0, noMedian: 0, medianRuns: 0 });
	if (adjacent) return none('needs the store of the project');
	if (!inHistory(index, reportId)) return none('no median: not in the last 10 reports');
	if (history?.status !== 'ready') return none(null, true);
	const at = history.history.findIndex((item) => item.reportId === reportId);
	// The walk stops at its byte limit (R10.60), so a report among the newest 10 can be missing from it.
	if (at < 0) return none('no median: the history read stopped at its size limit before this report');
	if (!report) return none(null, true);
	const reports = history.history.map((item, i) => (i === at ? { ...item, report, gap: false } : item));
	const view = none(null);
	for (const entry of report.entries) {
		// A row of R10.62 is a component or a page, as in Tests; `@project` has no time.
		if (entry.id === '@project' || !['component', 'page'].includes(entry.kind)) continue;
		const time = timeFacts(reports, at, entry.id);
		if (time.ms === null) view.noTime += 1;
		else if (time.median === null) { view.noMedian += 1; view.medianRuns = Math.max(view.medianRuns, time.medianOf); }
		else {
			view.compared += 1;
			if (time.slower) view.items.push({ targetId: entry.id, title: titleOf(entry), text: timeText(time), over: time.ms / Math.max(time.median, 1) });
		}
	}
	view.items.sort((a, b) => b.over - a.over);
	return view;
}

// The sentence under the list: what was compared, and what has no answer.
export function slowerSentence(view) {
	const count = (n, word) => `${n} ${n === 1 ? 'item' : 'items'} ${word}`;
	return [
		view.compared && !view.items.length ? `None is slower, of ${count(view.compared, 'with a median')}` : null,
		view.noMedian ? `${count(view.noMedian, 'with no median yet')} (${view.medianRuns} ${view.medianRuns === 1 ? 'run' : 'runs'})` : null,
		view.noTime ? `${count(view.noTime, 'not measured')}` : null,
	].filter(Boolean).join(' · ') || (view.items.length ? null : 'No component or page in this report');
}
