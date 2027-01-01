// The facts that differ for a check, with the behavior steps of its sidecars (R9.24, R10.33, R10.44 rule 8). The steps of a
// check are read once for a report, also when a person leaves the check and comes back while the read still runs. Exceptions and Evidence use it, so both give the same facts.
import { computed, reactive, toRaw, toValue, watch } from 'vue';
import { exceptionFacts, hasSteps, readSteps } from '../../../src/report/exceptions.js';
import { MAX_STEP_FILES, factsView, limitFiles } from '../state/exceptions-model.js';
import { sidecarReader } from '../state/sidecar.js';

// The reads of one report, by check. They go with the report.
const reads = new WeakMap();
function readsOf(report) {
	const key = toRaw(report);
	if (!key) return null;
	if (!reads.has(key)) reads.set(key, reactive(new Map()));
	return reads.get(key);
}

/**
 * `report`, `row` and `source` are refs or getters. A row is { check, cells, counts, comparable }. Returns `facts`, null
 * when there is nothing to compare, and `steps`, the state of the reading: { status, unread } or null.
 */
export function useSteps(report, row, source) {
	async function load(at) {
		const from = toValue(report);
		const read = readsOf(from);
		if (!at?.comparable || !hasSteps(at.check) || read.has(at.check)) return;
		read.set(at.check, { status: 'loading' });
		let state;
		try {
			const result = await readSteps(at.cells, at.check, limitFiles(sidecarReader(toValue(source)), MAX_STEP_FILES));
			state = { status: 'ready', unread: result.unread, facts: exceptionFacts(from, at.cells, result.values) };
		} catch {
			// The facts of the report stay on the page, and no step of a compared cell counts as read.
			state = { status: 'ready', unread: at.counts.failing + at.counts.matching };
		}
		read.set(at.check, state);
	}
	watch([() => toValue(report), () => toValue(row)?.check], () => load(toValue(row)), { immediate: true });
	const steps = computed(() => (toValue(row) ? readsOf(toValue(report))?.get(toValue(row).check) ?? null : null));
	const facts = computed(() => {
		const at = toValue(row);
		return at?.comparable ? factsView(steps.value?.facts ?? exceptionFacts(toValue(report), at.cells), at.counts, { stepsUnread: steps.value?.unread ?? 0 }) : null;
	});
	return { facts, steps };
}
