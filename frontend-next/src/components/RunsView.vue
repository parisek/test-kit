<script setup>
// Runs (R10.25): the reports of index.json, newest first, with counts, the change against the previous
// comparable row, filters and the unexplained trend. Report data is untrusted text: only text nodes.
import { computed, ref } from 'vue';
import { filterRows, filtersOf, runsRows, unexplainedTrend } from '../state/runs-model.js';

const props = defineProps({ index: { type: Object, required: true } });
const filter = ref('all');
const rows = computed(() => runsRows(props.index.reports));
const filters = computed(() => filtersOf(rows.value));
const shown = computed(() => filterRows(rows.value, filter.value));
const trend = computed(() => unexplainedTrend(rows.value));

const localTime = (iso) => {
	if (!iso) return 'time unknown';
	const date = new Date(iso);
	return Number.isNaN(date.getTime()) ? 'time unknown' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
};
const counts = (summary) => (summary
	? `${summary.unexplained} unexplained · ${summary.explained} explained · ${summary.match} match${summary.incomplete ? ` · ${summary.incomplete} incomplete` : ''}`
	: 'counts unknown');
</script>

<template>
	<section class="tk-runs" data-screen="runs">
		<h1>Runs</h1>
		<div class="tk-filters" role="group" aria-label="Filter runs">
			<button v-for="item in filters" :key="item.id" type="button" class="tk-filter" :aria-pressed="filter === item.id ? 'true' : 'false'" :data-filter="item.id" @click="filter = item.id">{{ item.label }}</button>
		</div>
		<p v-if="trend.length > 1" class="tk-trend" data-trend>
			Unexplained over the last {{ trend.length }} comparable runs, oldest first:
			<span v-for="(point, i) in trend" :key="point.id">{{ i ? ' · ' : '' }}{{ point.value === null ? 'unknown' : point.value }}</span>
		</p>
		<ol class="tk-rows">
			<li v-for="row in shown" :key="row.id" class="tk-row" :data-row="row.id" :data-available="row.available ? 'true' : 'false'">
				<a v-if="row.available" :href="`#r-${row.id}`" class="tk-row-title">{{ row.title ?? row.id }}</a>
				<span v-else class="tk-row-title">{{ row.title ?? row.id }} <span class="tk-muted">(unavailable)</span></span>
				<span class="tk-muted" :title="row.createdAt ?? undefined">{{ localTime(row.createdAt) }}</span>
				<span data-counts>{{ counts(row.summary) }}</span>
				<span v-if="row.change" class="tk-muted" data-change>{{ row.change }}</span>
			</li>
		</ol>
		<p v-if="!shown.length" class="tk-muted" data-no-rows>No run matches this filter.</p>
	</section>
</template>
