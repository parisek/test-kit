// Follows running runs (R10.24): reads each progress file again while its state is running or stalled, and waits for
// the report of a run of `after`. Timers, the clock and the reads are parameters, so the order is testable. Every
// state change goes through `dispatch` (R10.7).
import { pollDelay, progressPath, readProgress, reportNamesOther, reportNamesRun, reportWaitDelay, reportsSince, writesReport } from './progress.js';
import { validId } from './route.js';

/**
 * `get(path)` resolves { status, text }. `readReport(id)` resolves a parsed report.json or null. `reloadIndex()`
 * reads index.json again and dispatches it. `visible()` tells whether the page is visible.
 */
export function createRunWatch({ state, dispatch, get, readReport, reloadIndex, now = Date.now, visible = () => true,
	setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (handle) => clearTimeout(handle) }) {
	const runs = new Map();

	const schedule = (watch, fn, ms) => {
		clearTimer(watch.timer);
		watch.timer = setTimer(fn, ms);
	};
	async function readOnce(id) {
		const watch = runs.get(id);
		if (!watch || !visible()) return;
		const token = ++watch.token;
		let message;
		try {
			const response = await get(progressPath(id));
			message = response.status === 404 ? { runId: id, text: null, now: now() }
				: response.status >= 200 && response.status < 300 ? { runId: id, text: response.text, now: now() }
					: { runId: id, failed: true };
		} catch {
			message = { runId: id, failed: true };
		}
		// A run no longer followed, or a newer read, wins.
		if (runs.get(id) !== watch || token !== watch.token) return;
		dispatch('progress', message);
		const entry = state.progress[id];
		const view = entry?.progress?.view ?? null;
		// A failed read tries again at the slow pace; a missing or invalid file stops the reads.
		const delay = message.failed ? pollDelay('stalled') : pollDelay(view);
		if (delay !== null) schedule(watch, () => readOnce(id), delay);
		else if ((view === 'complete' || view === 'partial') && writesReport(entry.progress)) waitForReport(id);
	}
	// R10.24: a comparison that fails writes `failed` after the capture ended, so the wait reads the file again too. Only a
	// valid file with that state ends the wait. A failed read, or a file that is missing or invalid, changes nothing: the
	// report can still come. It is also true when the page is hidden or a newer read took over: those start the wait again
	// themselves.
	async function comparisonFailed(id) {
		const watch = runs.get(id);
		if (!watch || !visible()) return true;
		const { token } = watch;
		let text = null;
		try {
			const response = await get(progressPath(id));
			if (response.status >= 200 && response.status < 300) text = response.text;
		} catch { /* The wait goes on. */ }
		if (runs.get(id) !== watch || token !== watch.token) return true;
		if (readProgress(text, id, now())?.view !== 'failed') return false;
		dispatch('progress', { runId: id, text, now: now() });
		return true;
	}
	// `again` checks although a report was found, which stays until another one is found: 'newer' reads only the reports
	// newer than the found one, 'all' reads the found one too.
	async function waitForReport(id, again = null) {
		const watch = runs.get(id);
		if (!watch || !visible() || (state.runReport[id] && !again)) return;
		watch.waitStart ??= now();
		const token = ++watch.token;
		const { startedAt } = state.progress[id]?.progress ?? {};
		const check = async () => {
			// The newest report that could not be read: it can be of this run, so Run review says so over an older one.
			let unread = null;
			const say = () => { if ((state.runUnread[id] ?? null) !== unread) dispatch('run-unread', { runId: id, reportId: unread }); return true; };
			for (const row of reportsSince(state.index?.reports, startedAt, watch.rejected)) {
				if (again === 'newer' && row.id === state.runReport[id]) return say();
				// The index lists it without a file (`path` null): never the result, but a gap that Run review names.
				if (!row.available) { unread ??= row.id; continue; }
				let report = null;
				try { report = await readReport(row.id); } catch { report = null; }
				if (runs.get(id) !== watch || token !== watch.token) return true;
				if (reportNamesRun(report, id)) { dispatch('run-report', { runId: id, reportId: row.id, report }); return say(); }
				// A report of another run is never the result. One that cannot be read, or that names no run, is tried again.
				if (reportNamesOther(report, id)) watch.rejected.add(row.id);
				else unread ??= row.id;
			}
			// The shown report stays: it is not newer than itself, and its own line says that it cannot be read.
			if (unread === state.runReport[id]) unread = null;
			say();
			return false;
		};
		if (await check()) return;
		// The found report was read again and names another run now: it is not the result of this run.
		if (watch.rejected.has(state.runReport[id])) dispatch('run-report', { runId: id, reportId: null });
		const delay = reportWaitDelay(now() - watch.waitStart);
		schedule(watch, async () => {
			if (runs.get(id) !== watch) return;
			await reloadIndex();
			// The person can leave the run and open it again during the read: the new watch has its own reads.
			if (runs.get(id) !== watch) return;
			if (!(await comparisonFailed(id))) await waitForReport(id);
		}, delay);
	}

	// Each index read asks again. A check that still reads goes on, so a report that reads slower than the time between two
	// index reads arrives too.
	async function checkAgain(id, again) {
		const watch = runs.get(id);
		if (!watch || !state.runReport[id] || watch.again) return;
		watch.again = true;
		try { await waitForReport(id, again); } finally { watch.again = false; }
	}

	return {
		// Follow exactly these run ids. A run that leaves the list stops and its data is forgotten.
		track(ids) {
			const wanted = new Set(ids.filter(validId));
			for (const [id, watch] of runs) {
				if (wanted.has(id)) continue;
				clearTimer(watch.timer);
				runs.delete(id);
				dispatch('forget-run', id);
			}
			for (const id of wanted) {
				if (runs.has(id)) continue;
				runs.set(id, { timer: null, token: 0, waitStart: null, rejected: new Set(), again: false });
				readOnce(id);
			}
		},
		// R10.24: the index no longer lists the report found for the run: forget it and wait for the next one.
		reportGone(id) {
			const watch = runs.get(id);
			if (!watch || !state.runReport[id]) return;
			dispatch('run-report', { runId: id, reportId: null });
			watch.waitStart = null;
			waitForReport(id);
		},
		// The report names the run but is not valid: read and check it again.
		reportInvalid(id) {
			checkAgain(id, 'all');
		},
		// The index was read again: a newer report of the run, or one that could not be read before, is the result (R10.24).
		indexRead(id) {
			checkAgain(id, 'newer');
		},
		// R10.24: the reads stop while the page is hidden and start again when it is visible.
		visibility() {
			for (const [id, watch] of runs) {
				clearTimer(watch.timer);
				watch.token++;
				if (!visible()) continue;
				const view = state.progress[id]?.progress?.view ?? null;
				if (state.progress[id]?.status === 'ready' && pollDelay(view) === null) {
					if ((view === 'complete' || view === 'partial') && writesReport(state.progress[id].progress)) waitForReport(id);
				} else readOnce(id);
			}
		},
		stop() {
			for (const watch of runs.values()) clearTimer(watch.timer);
			runs.clear();
		},
	};
}
