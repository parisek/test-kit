<script setup>
// "Show parts" of the Design tab (R10.35, R6.15): the declared parts and what differs in them, in words. The stored records hold
// sizes and no positions, so the parts are a table and not lines on the image. Report data is untrusted: only text nodes.
import { computed, ref } from 'vue';
import { partsView } from '../../state/design-model.js';
import { keepFocus } from './keep-focus.js';
import { Button } from '../ui/button';

defineOptions({ inheritAttrs: false });
const props = defineProps({ data: { type: Object, required: true }, report: { type: Object, required: true }, targetId: { type: String, required: true }, viewportId: { type: String, default: null }, sides: { type: Object, required: true } });
const PART = 50;
const view = computed(() => partsView(props.data, props.report, props.targetId, props.viewportId));
const limit = ref(PART);
const othersLimit = ref(PART);
const table = ref(null);
const list = ref(null);
// A part that matches needs nothing, so it folds into a count (PRODUCT.md V5).
const showMatches = ref(false);
const matches = computed(() => view.value.parts.filter((part) => part.state === 'match').length);
const parts = computed(() => view.value.parts.filter((part) => showMatches.value || part.state !== 'match'));
const shown = computed(() => view.value.rows.slice(0, limit.value));
</script>

<template>
	<p data-parts-sentence>{{ view.sentence }}</p>
	<p class="tk-muted">A part has no line on the image: the report records the size of a part, not its position.</p>
	<ul v-if="parts.length" class="tk-check-rows" data-parts>
		<li v-for="part in parts" :key="part.id" :data-part="part.id"><span class="tk-record">{{ part.id }}</span><span :class="{ 'tk-incomplete': part.state === 'missing', 'tk-muted': part.state === 'match' }">{{ part.word }}</span></li>
	</ul>
	<div v-if="matches" class="tk-filters"><Button :variant="showMatches ? 'secondary' : 'ghost'" size="sm" type="button" :aria-pressed="showMatches ? 'true' : 'false'" data-parts-match @click="showMatches = !showMatches">Show the {{ matches === 1 ? 'part that matches' : `${matches} parts that match` }}</Button></div>
	<div v-if="shown.length" ref="table" class="tk-table-box" tabindex="0" role="region" aria-label="Differences of the parts">
		<table class="tk-atlas tk-steps" data-part-differences>
			<thead><tr><th scope="col">Part</th><th scope="col">Property</th><th scope="col">A · {{ sides.a }}</th><th scope="col">B · {{ sides.b }}</th><th scope="col">Result</th></tr></thead>
			<tbody>
				<tr v-for="(row, i) in shown" :key="i" data-difference>
					<th scope="row" class="tk-record">{{ row.part }}</th>
					<td>{{ row.property }}</td>
					<td class="tk-wrap tk-record">{{ row.a }}</td>
					<td class="tk-wrap tk-record">{{ row.b }}</td>
					<td><span class="tk-verdict" :data-status="row.status"><span class="tk-dot" aria-hidden="true"></span>{{ row.word }}</span></td>
				</tr>
			</tbody>
		</table>
	</div>
	<div v-if="view.rows.length > limit" class="tk-filters"><Button variant="outline" size="sm" type="button" data-parts-more @click="keepFocus($event, () => { limit += PART; }, () => table)">Show {{ Math.min(PART, view.rows.length - limit) }} more</Button></div>
	<p v-if="view.rows.length > PART" class="tk-muted" role="status">Showing {{ shown.length }} of {{ view.rows.length }}.</p>
	<template v-if="view.others.length">
		<p class="tk-muted">{{ view.others.length === 1 ? 'This finding names' : 'These findings name' }} no difference of the table.</p>
		<ul ref="list" class="tk-check-rows" tabindex="-1" data-parts-others>
			<li v-for="finding in view.others.slice(0, othersLimit)" :key="finding.key"><span>{{ finding.message }}</span><span class="tk-verdict" :data-status="finding.status"><span class="tk-dot" aria-hidden="true"></span>{{ finding.word }}</span></li>
		</ul>
		<Button variant="outline" size="sm" v-if="view.others.length > othersLimit" type="button" data-parts-others-more @click="keepFocus($event, () => { othersLimit += PART; }, () => list)">Show {{ Math.min(PART, view.others.length - othersLimit) }} more</Button>
	</template>
	<p v-if="view.decisionsOmitted && view.rows.length" class="tk-muted" data-decisions-omitted>The report leaves out {{ view.decisionsOmitted }} {{ view.decisionsOmitted === 1 ? 'decision' : 'decisions' }} of its items: it is at its limit. A row here can have a decision that does not show.</p>
	<p v-if="view.omitted" class="tk-muted" data-parts-omitted>{{ view.omitted }} more {{ view.omitted === 1 ? 'difference is' : 'differences are' }} not in the stored comparison: it is at its size limit.</p>
</template>
