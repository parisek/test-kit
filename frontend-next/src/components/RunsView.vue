<script setup>
// Runs (R10.25): the reports of index.json, newest first, with counts, the change against the next older
// row when the two compare, filters and the unexplained trend. Report data is untrusted text: only text nodes.
import { computed, ref } from 'vue';
import { countsOf, filterRows, filtersOf, rowVerdict, runsRows, unexplainedTrend } from '../state/runs-model.js';

const props = defineProps({ index: { type: Object, required: true } });
const filter = ref('all');
const rows = computed(() => runsRows(props.index.reports));
const filters = computed(() => filtersOf(rows.value));
// A kind filter whose kind left the file after a read again falls back to All.
const active = computed(() => (filters.value.some((item) => item.id === filter.value) ? filter.value : 'all'));
const shown = computed(() => filterRows(rows.value, active.value));
const trend = computed(() => unexplainedTrend(rows.value));

const localTime = (iso) => {
	if (!iso) return 'time unknown';
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? 'time unknown' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};
</script>

<template>
	<section class="tk-runs" data-screen="runs">
		<h1>Runs</h1>
		<p v-if="index.skipped" class="tk-notice" role="status" data-skipped>Not listed because of an invalid id: {{ index.skipped }}.</p>
		<div class="tk-filters" role="group" aria-label="Filter runs">
			<button v-for="item in filters" :key="item.id" type="button" class="tk-filter" :aria-pressed="active === item.id ? 'true' : 'false'" :data-filter="item.id" @click="filter = item.id">{{ item.label }}</button>
		</div>
		<p v-if="trend.length > 1" class="tk-trend" data-trend>
			Unexplained over the last {{ trend.length }} comparable runs, oldest first:
			<span v-for="(point, i) in trend" :key="`${i}-${point.id}`">{{ i ? ' · ' : '' }}{{ point.value === null ? 'unknown' : point.value }}</span>
		</p>
		<ol class="tk-rows">
			<li v-for="(row, i) in shown" :key="`${i}-${row.id}`" class="tk-row" :data-row="row.id" :data-available="row.available ? 'true' : 'false'">
				<a v-if="row.available" :href="`#r-${row.id}`" class="tk-row-title" :class="{ 'tk-record': !row.title }">{{ row.title ?? row.id }}</a>
				<span v-else class="tk-row-title"><span :class="{ 'tk-record': !row.title }">{{ row.title ?? row.id }}</span> <span class="tk-muted">(unavailable)</span></span>
				<span class="tk-record tk-muted" :title="row.createdAt ?? undefined">{{ localTime(row.createdAt) }}</span>
				<span v-if="rowVerdict(row.summary)" class="tk-verdict" :data-status="rowVerdict(row.summary).name"><span class="tk-dot" aria-hidden="true"></span>{{ rowVerdict(row.summary).word }}</span>
				<span data-counts>
					<template v-if="row.summary">
						<span v-for="(item, i) in countsOf(row.summary)" :key="item.name" class="tk-count" :data-status="item.name" :data-zero="item.value === 0 ? 'true' : undefined">{{ i ? ' · ' : '' }}{{ item.value }} {{ item.word }}</span>
					</template>
					<template v-else>counts unknown</template>
				</span>
				<span v-if="row.change" class="tk-muted" data-change>{{ row.change }}</span>
			</li>
		</ol>
		<p v-if="!rows.length" class="tk-muted" data-no-rows>No report yet. A comparison shows here when its report exists.</p>
		<p v-else-if="!shown.length" class="tk-muted" data-no-rows>No run matches this filter.</p>
	</section>
</template>
