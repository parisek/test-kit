<script setup>
// Where a check of the shown result fails and what is different there (R10.33; DESIGN.md "Where it happens grid", "What
// is different table"). The parent keys it by result. Report and sidecar data is untrusted: only text nodes, and links
// built by buildRoute.
import { computed, nextTick, ref, watch } from 'vue';
import CountParts from './CountParts.vue';
import DifferentFacts from './DifferentFacts.vue';
import PartList from './layers/PartList.vue';
import { openChecks, whereView } from '../state/cell-model.js';
import { countParts } from '../state/exceptions-model.js';
import { useSteps } from './use-steps.js';
import { Button } from './ui/button';

const PART = 50;
const props = defineProps({ report: { type: Object, required: true }, item: { type: Object, required: true }, toDecide: { type: Array, required: true }, source: { type: String, default: null }, reportId: { type: String, default: null }, adjacent: { type: Boolean, default: false },
	// The check of the open change: the section starts with it.
	check: { type: String, default: null } });
// A click on a cell: the Evidence screen then puts its result in focus, also when the link cannot name it.
defineEmits(['follow']);
const checks = computed(() => openChecks(props.report, props.item));
const picked = ref(props.check);
const current = computed(() => checks.value.find((row) => row.check === picked.value) ?? checks.value[0]);
const limit = ref(PART);
const pick = (check) => { picked.value = check; limit.value = PART; };
watch(() => props.check, pick);
const box = ref(null);
// The last part takes the button away: the focus then moves to the table, not to the page.
async function more(event) {
	const button = event.currentTarget;
	const hadFocus = document.activeElement === button;
	limit.value += PART;
	await nextTick();
	if (hadFocus && !button.isConnected) box.value?.focus();
}
const view = computed(() => whereView(props.report, current.value.check, { targetId: props.item.targetId, reportId: props.reportId, toDecide: props.toDecide, adjacent: props.adjacent }));
const { facts, steps } = useSteps(() => props.report, view, () => props.source);
const count = (n) => `${n} ${n === 1 ? 'finding' : 'findings'}`;
</script>

<template>
	<section class="tk-where" aria-labelledby="tk-where-title" data-where>
		<h2 id="tk-where-title">Where it fails</h2>
		<template v-if="checks.length > 1">
			<p class="tk-muted" data-where-checks-note>{{ checks.length }} checks have an unexplained finding in this result. Select one.</p>
			<PartList :items="checks" data-where-checks>
				<template #default="{ item: row }">
					<Button :variant="row.check === current.check ? 'secondary' : 'ghost'" size="sm" type="button" class="h-auto min-h-8 max-w-full py-1 whitespace-normal wrap-anywhere" :aria-pressed="row.check === current.check ? 'true' : 'false'" :data-where-check="row.check" @click="pick(row.check)">{{ row.name }}</Button>
					<span class="tk-muted">{{ count(row.findings) }}</span>
				</template>
			</PartList>
		</template>
		<p data-where-sentence><strong>{{ current.name }}</strong><template v-if="current.name !== current.check">{{ ' ' }}<span class="tk-record tk-muted">{{ current.check }}</span></template>. {{ view.sentence }}.</p>
		<p class="tk-muted" data-where-counts><CountParts :parts="countParts(view)" /></p>
		<p v-if="view.change" class="tk-muted" data-where-change>Against the previous run: {{ view.change }}. New and changed describe the result of the cell. The report does not say which check did it.</p>
		<template v-if="view.rows.length">
			<div ref="box" class="tk-table-box" tabindex="0" role="region" aria-label="Cells of the check, by viewport">
				<table class="tk-atlas" data-where-grid>
					<thead><tr><th scope="col">Item</th><th v-for="column in view.columns" :key="column ?? ''" scope="col">{{ column ?? 'whole item' }}</th></tr></thead>
					<tbody>
						<tr v-for="row in view.rows.slice(0, limit)" :key="row.targetId" :data-where-row="row.targetId" :aria-current="row.current ? 'true' : undefined">
							<th scope="row">{{ row.title }}<span v-if="row.current" class="tk-muted"> (this item)</span></th>
							<td v-for="(cell, i) in row.cells" :key="i">
								<component :is="cell.href ? 'a' : 'span'" v-if="cell" :href="cell.href ?? undefined" class="tk-cell" :data-where-cell="cell.word" @click="cell.href && $emit('follow', cell, $event)"><span class="tk-verdict" :data-status="cell.status"><span class="tk-dot" aria-hidden="true"></span>{{ cell.word }}</span></component>
								<span v-else class="tk-muted" title="The report has no instance of the check here">—</span>
							</td>
						</tr>
					</tbody>
				</table>
			</div>
			<p class="tk-muted" role="status" data-where-order>The items with the most failing cells come first<template v-if="view.rows[0].current && view.rows[0].failing">, after this item</template>.<template v-if="!view.rows.some((row) => row.current)"> The report has no cell of this check for this item.</template> Showing {{ Math.min(limit, view.rows.length) }} of {{ view.rows.length }}.</p>
			<Button variant="outline" size="sm" v-if="view.rows.length > limit" type="button" data-where-more @click="more">Show {{ Math.min(PART, view.rows.length - limit) }} more</Button>
		</template>
		<p v-else class="tk-muted" data-where-none>The report has no measured cell of this check.</p>
		<template v-if="view.loose.length">
			<h3>Outside the measured cells</h3>
			<PartList :key="view.check" :items="view.loose" data-where-outside>
				<template #default="{ item: at }">
					<span>{{ at.title }} · <span class="tk-record">{{ at.place }}</span></span>
					<span class="tk-muted">{{ at.state }}</span>
					<span v-if="at.message">{{ at.message }}</span>
					<a v-if="at.href" :href="at.href" class="tk-text-link">Open evidence</a>
				</template>
			</PartList>
		</template>
		<h3>What is different where it fails</h3>
		<DifferentFacts :facts="facts" :steps="steps"><p class="tk-muted" data-nothing-to-compare>Not in this report: the check needs a cell that fails and a cell that matches.</p></DifferentFacts>
	</section>
</template>
