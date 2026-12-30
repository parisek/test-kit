<script setup>
// Run review of a run (R10.24, R10.27): the progress block while the run runs, the states run failed and run seems
// stalled, and the wait for the report of the run. During a run no report exists, so no result shows (owner decision
// of 2026-12-15); once it is listed, the slot holds the review screen (R10.90). Report data and the progress file are untrusted: only text nodes.
import { computed, nextTick, ref, watch } from 'vue';
import { basisText, cellText, cellsText, estimateText, runStateWord, sinceUpdate, usualCellMs, writesReport } from '../state/progress.js';
import { formatDuration } from '../state/runs-model.js';
import { clockTime, localTime } from '../state/time.js';
import { Alert, AlertDescription } from './ui/alert';

// `entry` is the progress entry of the run (state.progress), `reportId` the report found for it, `now` the clock.
const props = defineProps({
	runId: { type: String, required: true },
	entry: { type: Object, default: null },
	reportId: { type: String, default: null },
	// A report newer than `reportId` that could not be read (R10.24).
	unread: { type: String, default: null },
	reportInvalid: { type: Boolean, default: false },
	// The earlier reports of this run with decisions that are not copied: { id, listed }, `listed` null when no link opens it.
	earlier: { type: Array, default: () => [] },
	now: { type: Function, default: () => Date.now() },
});
const progress = computed(() => (props.entry?.status === 'ready' ? props.entry.progress : null));
const view = computed(() => progress.value?.view ?? null);
const ended = computed(() => view.value === 'complete' || view.value === 'partial');
const usual = computed(() => usualCellMs(progress.value));
// Where a failed run stopped: the cell of the file, else the last cell this page saw (R10.27).
// The last cell seen counts only when no cell ended after it, so it never names a cell that already ended.
const stopCell = computed(() => {
	if (progress.value?.current) return cellText(progress.value.current);
	const last = props.entry?.lastCell;
	return last && progress.value && last.done === progress.value.cells.done ? cellText(last.cell) : null;
});
// The page never changes the report under the person without saying so (docs/viewer-workflow.md, "Rules for every path").
const notice = ref(null);
const gone = ref(false);
let shown = props.reportId;
watch(() => props.reportId, (id) => {
	gone.value = id === null;
	notice.value = id !== null && shown !== null && id !== shown ? 'This run has another report now, and the page shows it.' : null;
	if (id !== null) shown = id;
});
// A change of the report can remove the part in focus (a link, the result, a dialog of the result). When nothing else
// took the focus, the heading of the run takes it, never the page.
const root = ref(null);
const heading = ref(null);
watch(() => [props.reportId, props.reportInvalid], async () => {
	const active = document.activeElement;
	if (!root.value?.contains(active) && !active?.closest('[role=dialog]')) return;
	await nextTick();
	// A dialog that closes gives its focus back in a timer that starts before this one.
	setTimeout(() => { if (document.activeElement === document.body) heading.value?.focus(); }, 0);
});
</script>

<template>
	<section ref="root" class="tk-review" data-screen="run" :data-run-state="view ?? entry?.status ?? 'loading'">
		<h1 ref="heading" tabindex="-1">Run <span v-if="progress" :title="progress.startedAt">{{ localTime(progress.startedAt) }}</span></h1>
		<p class="tk-record tk-muted">{{ runId }}</p>
		<Alert class="mb-4" v-if="entry?.status === 'loading' && entry.readError" role="status" data-read-error><AlertDescription><p>The progress of this run cannot be read yet. The viewer tries again.</p></AlertDescription></Alert>
		<div v-if="!entry || entry.status === 'loading'" class="tk-state" aria-busy="true" data-state="loading">
			<span class="sr-only">Loading</span>
			<div v-for="n in 2" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</div>
		<div v-else-if="entry.status === 'none'" class="tk-state" data-state="no-progress">
			<p>No progress of this run can be read. The run has no valid <code>progress.json</code> in the store.</p>
			<p><a href="#runs">Runs</a></p>
		</div>
		<template v-else>
			<Alert class="mb-4" v-if="entry.readError" role="status" data-read-error><AlertDescription><p>The progress could not be read again. It shows the last progress read.</p></AlertDescription></Alert>
			<div v-if="view === 'failed'" class="tk-state" role="status" data-state="run-failed">
				<h2>Run failed</h2>
				<p v-if="progress.cells.total > 0 && progress.cells.done === progress.cells.total">Every cell ended. The command stopped after the last cell.</p>
				<p v-else-if="stopCell">The run stopped at {{ stopCell }}.</p>
				<p v-else>The run stopped after {{ progress.cells.done }} of {{ progress.cells.total }} cells. The progress file does not record the last cell.</p>
				<p v-if="progress.cells.failed <= progress.cells.done">Captured: {{ progress.cells.done - progress.cells.failed }} of {{ progress.cells.total }} cells{{ progress.cells.failed ? `, ${progress.cells.failed} failed` : '' }}.</p>
				<p v-else>The cells captured are unknown: the progress file counts more failed cells than ended cells.</p>
				<p>No comparison was made. The output of the command in the terminal says why. Fix the cause and start the command again.</p>
			</div>
			<div v-else-if="view === 'stalled'" class="tk-state" data-state="stalled">
				<h2 role="status">Run seems stalled</h2>
				<p>No progress for {{ sinceUpdate(progress, now()) }}, since <span :title="progress.updatedAt">{{ localTime(progress.updatedAt) }}</span>.</p>
				<p v-if="cellText(progress.current)">Last step: {{ cellText(progress.current) }}.<template v-if="usual !== null"> A cell usually takes about {{ formatDuration(usual) }} (estimate).</template></p>
				<p>The run may still continue. To stop it, press Ctrl+C in the terminal that runs it.</p>
			</div>
			<dl class="tk-progress" data-progress>
				<dt>State</dt><dd data-progress-state>{{ runStateWord(view) }}</dd>
				<dt>Cells</dt><dd data-progress-cells>{{ cellsText(progress.cells) }}</dd>
				<template v-if="!ended && view !== 'failed'">
					<dt>Running</dt><dd data-progress-current>{{ cellText(progress.current) ?? 'no cell' }}</dd>
					<dt v-if="view === 'running'">Time left</dt><dd v-if="view === 'running'" data-progress-estimate>{{ estimateText(progress, clockTime) }}</dd>
				</template>
			</dl>
			<template v-if="!ended && view !== 'failed'">
				<p v-if="basisText(progress.estimate)" class="tk-muted" data-progress-basis>{{ basisText(progress.estimate) }}</p>
				<p v-if="view === 'running'" class="tk-muted" data-progress-stop>Stop with Ctrl+C in the terminal.</p>
			</template>
			<!-- One live region: a screen reader hears when the results arrive. -->
			<div v-if="view !== 'failed'" role="status">
				<p v-if="!writesReport(progress)" class="tk-muted" data-report-wait="none">This command writes no report.</p>
				<p v-else-if="reportId" data-report-wait="found">{{ reportInvalid ? 'The report of this run is listed, but it cannot be read:' : 'The report of this run is ready:' }} <a :href="`#r-${reportId}`" class="tk-record">{{ reportId }}</a></p>
				<p v-else-if="ended" class="tk-muted" data-report-wait="waiting"><template v-if="gone">The report shown before is no longer available for this run. </template>Waiting for the report of this run. It shows here when the comparison ends. <a href="#runs">Runs</a></p>
				<p v-else class="tk-muted" data-report-wait="running">Results arrive when the comparison ends.</p>
				<Alert class="my-4" role="note" v-if="reportId && unread" data-report-unread><AlertDescription><p>A newer report is listed, but it cannot be read: <span class="tk-record">{{ unread }}</span>. It can be a report of this run. The viewer tries again.</p></AlertDescription></Alert>
			</div>
			<div role="status">
				<Alert class="my-4" role="presentation" v-if="notice" data-report-changed><AlertDescription><p>{{ notice }}</p></AlertDescription></Alert>
				<!-- A decision belongs to the content it was made on (R10.92), so it stays with the earlier report. -->
				<Alert v-for="each in earlier" :key="each.id" class="my-4" role="presentation" data-earlier-decisions><AlertDescription><p><template v-if="each.listed">You decided on an earlier report of this run, and the decisions are not copied: <a :href="`#r-${each.listed}`" class="tk-record">{{ each.listed }}</a></template><template v-else>The decisions on the earlier report <span class="tk-record">{{ each.id }}</span> are gone: the store no longer lists it.</template></p></AlertDescription></Alert>
			</div>
			<slot v-if="reportId && view !== 'failed'"></slot>
		</template>
	</section>
</template>
