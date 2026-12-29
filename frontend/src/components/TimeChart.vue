<script setup>
// Time chart (DESIGN.md "Time chart", R10.62): the time of one row over the reports of the history, oldest at the left,
// with a mark on each run where the row became slower than usual, and one sentence. A gap is never 0 (principle 1).
// The test screens read no steps, so the sentence says that the steps are not in the report.
import { computed } from 'vue';
import { formatDuration } from '../state/runs-model.js';

const props = defineProps({
	chart: { type: Object, required: true },
	// The local clock time of a report, or null.
	timeOf: { type: Function, default: () => null },
	label: { type: String, default: 'Time chart' },
});
const runOf = (point) => { const time = props.timeOf(point.reportId); return time ? `Run ${time}` : 'Run'; };
const nameOf = (point) => `${runOf(point)}: ${point.ms === null ? point.word : formatDuration(point.ms)}${point.changed ? ', slower than usual from this run' : ''}`;
const sentence = computed(() => {
	const { changed, measured, judged } = props.chart;
	if (!measured) return 'No run of the history has a time for it. The steps are not in the report.';
	const from = changed ? `${runOf(changed)} took ${formatDuration(changed.ms)} against a median of ${formatDuration(changed.median)}, slower than usual (marked).`
		: judged ? 'No run became slower than usual.' : 'No run has a median yet, so no change is marked.';
	return `${from} The steps are not in the report.`;
});
</script>

<template>
	<div class="tk-chart-box" data-time-chart>
		<ol v-if="chart.measured" class="tk-chart" :aria-label="label">
			<li v-for="(point, i) in chart.points" :key="`${point.reportId}-${i}`" :title="nameOf(point)" :data-point="point.state" :data-changed="point.changed ? 'true' : undefined">
				<span class="tk-chart-bar" :style="point.ms === null ? undefined : { height: `${point.share}%` }" aria-hidden="true"></span><span class="sr-only">{{ nameOf(point) }}</span>
			</li>
		</ol>
		<p v-if="chart.measured" class="tk-muted" data-chart-scale>Time of the last {{ chart.points.length }} {{ chart.points.length === 1 ? 'run' : 'runs' }}, oldest first. The first time is {{ formatDuration(chart.first) }}, the last {{ formatDuration(chart.last) }}, the tallest bar {{ formatDuration(chart.max) }}.<template v-if="chart.other"> A dashed place is a run without a time that compares with the last finished run.</template></p>
		<p class="tk-muted" data-chart-sentence>{{ sentence }}</p>
	</div>
</template>
