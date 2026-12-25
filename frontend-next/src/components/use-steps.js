// The facts that differ for a check, with the behavior steps of its sidecars (R9.24, R10.33, R10.44 rule 8). The steps of a
// check are read once, and another report drops them. Exceptions and Evidence use it, so both give the same facts.
import { computed, reactive, toValue, watch } from 'vue';
import { exceptionFacts, hasSteps, readSteps } from '../../../src/report/exceptions.js';
import { MAX_STEP_FILES, factsView, limitFiles } from '../state/exceptions-model.js';
import { sidecarReader } from '../state/sidecar.js';

/**
 * `report`, `row` and `source` are refs or getters. A row is { check, cells, counts, comparable }. Returns `facts`, null
 * when there is nothing to compare, and `steps`, the state of the reading: { status, unread } or null.
 */
export function useSteps(report, row, source) {
	const read = reactive(new Map());
	async function load(at) {
		if (!at?.comparable || !hasSteps(at.check) || read.has(at.check)) return;
		const from = toValue(report);
		read.set(at.check, { status: 'loading' });
		let state;
		try {
			const result = await readSteps(at.cells, at.check, limitFiles(sidecarReader(toValue(source)), MAX_STEP_FILES));
			state = { status: 'ready', unread: result.unread, facts: exceptionFacts(from, at.cells, result.values) };
		} catch {
			// The facts of the report stay on the page, and no step of a compared cell counts as read.
			state = { status: 'ready', unread: at.counts.failing + at.counts.matching };
		}
		if (toValue(report) === from) read.set(at.check, state);
	}
	watch(() => toValue(report), () => read.clear(), { flush: 'sync' });
	watch([() => toValue(report), () => toValue(row)?.check], () => load(toValue(row)), { immediate: true });
	const steps = computed(() => (toValue(row) ? read.get(toValue(row).check) ?? null : null));
	const facts = computed(() => {
		const at = toValue(row);
		return at?.comparable ? factsView(steps.value?.facts ?? exceptionFacts(toValue(report), at.cells), at.counts, { stepsUnread: steps.value?.unread ?? 0 }) : null;
	});
	return { facts, steps };
}
