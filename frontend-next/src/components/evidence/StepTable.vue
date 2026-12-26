<script setup>
// The step table of behavior evidence (R10.32, DESIGN.md "Step table"): what A gives and B is expected to give, what B
// gave, the result and the time. A step that did not finish says why in words. Report data is untrusted: text nodes, and
// images only from inside the folder of the report.
import { computed, ref } from 'vue';
import { sameOriginUrl } from '../../../../src/report/safe.js';
import { stepRows, stepTime, traceCommands } from '../../state/detail-model.js';

defineOptions({ inheritAttrs: false });
const props = defineProps({ data: { type: Object, required: true }, artifact: { type: Object, default: null }, source: { type: String, required: true }, sides: { type: Object, required: true } });
const PART = 50;
const rows = computed(() => stepRows(props.data, props.artifact?.state));
const showSame = ref(false);
const limit = ref(PART);
const all = computed(() => [...rows.value.open, ...rows.value.skipped, ...(showSame.value ? rows.value.same : [])]);
const sentence = computed(() => [[rows.value.open.length, 'to look at'], [rows.value.skipped.length, 'skipped on both sides'], [rows.value.same.length, 'the same on both sides']]
	.filter(([n]) => n).map(([n, text]) => `${n} ${text}`).join(', '));
const shown = computed(() => all.value.slice(0, limit.value));
const traces = computed(() => traceCommands(props.data));
const image = (side) => (side.image ? sameOriginUrl(side.image, props.source) : null);
const steps = (n) => `${n} ${n === 1 ? 'step' : 'steps'}`;
</script>

<template>
	<p v-if="!data.steps.length" class="tk-muted" data-steps-none>The report has no step to compare.</p>
	<template v-else>
		<p data-steps-sentence>{{ steps(data.steps.length) }}: {{ sentence }}.</p>
		<div v-if="shown.length" class="tk-table-box" tabindex="0" role="region" aria-label="Behavior steps">
			<table class="tk-atlas tk-steps" data-step-table>
				<thead><tr><th scope="col">Step</th><th scope="col">Expected (A · {{ sides.a }})</th><th scope="col">Seen (B · {{ sides.b }})</th><th scope="col">Result</th><th scope="col">Time</th></tr></thead>
				<tbody>
					<tr v-for="row in shown" :key="row.id" :data-step="row.id">
						<th scope="row">{{ row.title }}<span v-if="row.contract" class="tk-kind tk-record tk-muted">{{ row.contract }}</span></th>
						<td v-for="side in ['a', 'b']" :key="side" class="tk-wrap" :data-step-side="side">
							<strong>{{ row[side].word }}</strong>
							<p>{{ row[side].text }}</p>
							<p v-if="row[side].error" class="tk-record tk-muted">{{ row[side].error }}</p>
							<a v-if="image(row[side])" :href="image(row[side])" target="_blank" rel="noreferrer" data-step-image><img :src="image(row[side])" :alt="`${side.toUpperCase()} after the step ${row.title}`" loading="lazy"></a>
							<details v-if="row[side].recorded" class="tk-folded"><summary>Recorded evidence</summary><pre class="tk-pre" tabindex="0" data-step-recorded>{{ row[side].recorded }}</pre></details>
						</td>
						<td :class="{ 'tk-incomplete': !['same', 'different'].includes(row.word) }">{{ row.word }}</td>
						<td class="tk-record"><span class="tk-kind">A {{ stepTime(row.a.ms) }}</span><span class="tk-kind">B {{ stepTime(row.b.ms) }}</span></td>
					</tr>
				</tbody>
			</table>
		</div>
		<div v-if="rows.same.length || all.length > limit" class="tk-filters">
			<button v-if="rows.same.length" type="button" class="tk-filter tk-button" :aria-pressed="showSame ? 'true' : 'false'" data-steps-same @click="showSame = !showSame">Show the {{ steps(rows.same.length) }} without a difference</button>
			<button v-if="all.length > limit" type="button" class="tk-filter tk-button" data-steps-more @click="limit += PART">Show {{ Math.min(PART, all.length - limit) }} more</button>
		</div>
		<p v-if="all.length > PART" class="tk-muted" role="status">Showing {{ shown.length }} of {{ all.length }}.</p>
		<p v-if="rows.skipped.length" class="tk-muted" data-steps-skipped>A skipped step does not prove that the behavior works.</p>
		<p v-if="rows.open.some((row) => row.word === 'did not finish')" class="tk-muted" data-steps-incomplete>A step that did not finish proves nothing. Incomplete is not a verdict.</p>
	</template>
	<section v-if="traces.length" class="tk-detail-part" data-traces>
		<h3>Open the trace</h3>
		<p class="tk-muted">Run the command in the folder of the report.</p>
		<pre v-for="trace in traces" :key="trace.side" class="tk-pre" tabindex="0" :data-trace="trace.side">{{ trace.text }}</pre>
	</section>
</template>
