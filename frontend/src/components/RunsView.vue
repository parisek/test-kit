<script setup>
// Runs (R10.25): the reports of index.json, newest first, with counts, the change against the next older
// row when the two compare, filters and the unexplained trend. Report data is untrusted text: only text nodes.
import { computed, ref, watch } from 'vue';
import { basisText, cellsText, estimateText, runStateWord } from '../state/progress.js';
import { clockTime, localTime } from '../state/time.js';
import { previewPath, previewPosition } from '../state/index-list.js';
import { sameOriginUrl } from '../../../src/report/safe.js';
import { countsOf, durationTrend, filterRows, filtersOf, formatDuration, formatRatio, reportDuration, rowDetail, rowRecord, rowVerdict, runsRows, unexplainedTrend } from '../state/runs-model.js';
import { Button } from './ui/button';
import { Alert, AlertDescription } from './ui/alert';

// `readReport(id)` resolves the parsed report.json of a row, or null when it cannot be read.
// `running` is the running run of the index with its progress entry (R10.24), or null.
const props = defineProps({ index: { type: Object, required: true }, readReport: { type: Function, default: null }, running: { type: Object, default: null } });
const filter = ref('all');
const rows = computed(() => runsRows(props.index.reports));
const filters = computed(() => filtersOf(rows.value));
// A kind filter whose kind left the file after a read again falls back to All.
const active = computed(() => (filters.value.some((item) => item.id === filter.value) ? filter.value : 'all'));
const shown = computed(() => filterRows(rows.value, active.value));
const trend = computed(() => unexplainedTrend(rows.value));
// R10.25: the run time over the same rows needs runs[].durationMs, which index.json does not hold, so the viewer
// reads the report.json of at most those 8 rows. An unavailable row, or a report without a duration, is a gap.
const durations = ref({});
// Reads may finish out of order: only the newest set of reads is applied.
let reads = 0;
watch(trend, async (points) => {
	const read = ++reads;
	const next = {};
	await Promise.all(points.map(async ({ id }) => {
		if (Object.hasOwn(durations.value, id)) { next[id] = durations.value[id]; return; }
		const row = rows.value.find((item) => item.id === id);
		let report = null;
		if (row?.available && props.readReport) {
			try { report = await props.readReport(id); } catch { report = null; }
		}
		next[id] = reportDuration(report);
	}));
	if (read === reads) durations.value = next;
}, { immediate: true });
const runTime = computed(() => durationTrend(trend.value, durations.value));
// DESIGN.md "Kept from 1.x": the thumbnail of a row is the difference image of its worst cell, placed at
// `preview.focus`. The path is checked twice: by the index reader and here, against the page origin and folder (R10.6).
const failed = ref(new Set());
const loaded = ref(new Set());
function thumb(row) {
	if (!row.available || !row.preview || failed.value.has(row.id)) return null;
	const path = previewPath(row.id, row.preview);
	let page = null;
	try { page = globalThis.location?.href ?? null; } catch { page = null; }
	const src = path && page ? sameOriginUrl(path, page) : null;
	return src ? { src, position: previewPosition(row.preview), ratio: formatRatio(row.preview.ratio), alt: `Difference of ${row.preview.targetId} at ${row.preview.viewportId}` } : null;
}
const broken = (row) => { failed.value = new Set([...failed.value, row.id]); };
const imageLoaded = (row) => { loaded.value = new Set([...loaded.value, row.id]); };
</script>

<template>
	<section class="tk-runs" data-screen="runs">
		<h1>Runs</h1>
		<Alert class="mb-4" v-if="index.skipped" role="status" data-skipped><AlertDescription><p>Not listed because of an invalid id: {{ index.skipped }}.</p></AlertDescription></Alert>
		<div class="tk-filters" role="group" aria-label="Filter runs">
			<Button :variant="active === item.id ? 'secondary' : 'ghost'" size="sm" v-for="item in filters" :key="item.id" type="button" class="h-auto min-h-8 max-w-full py-1 whitespace-normal wrap-anywhere" :aria-pressed="active === item.id ? 'true' : 'false'" :data-filter="item.id" @click="filter = item.id">{{ item.label }}</Button>
		</div>
		<p v-if="trend.length > 1" class="tk-trend" data-trend>
			Unexplained over the last {{ trend.length }} comparable runs, oldest first:
			<span v-for="(point, i) in trend" :key="`${i}-${point.id}`">{{ i ? ' · ' : '' }}{{ point.value === null ? 'not measured' : point.value }}</span>
		</p>
		<p v-if="trend.length > 1 && runTime.state === 'ready'" class="tk-trend" data-run-time>
			Run time over the same runs, oldest first, measured on the machine of each run:
			<span v-for="(point, i) in runTime.points" :key="`${i}-${point.id}`">{{ i ? ' · ' : '' }}{{ point.value === null ? 'not measured' : formatDuration(point.value) }}</span>
		</p>
		<p v-else-if="trend.length > 1 && runTime.state === 'none'" class="tk-trend" data-run-time>Run time: no durations recorded.</p>
		<ol v-if="running" class="tk-rows" aria-label="Running run">
			<li :data-running="running.id">
				<a :href="`#run/${running.id}`" class="tk-row">
					<span class="tk-row-title" :title="running.progress.startedAt">Run {{ localTime(running.progress.startedAt) }}</span>
					<span data-run-state>{{ runStateWord(running.progress.view) }}</span>
					<span class="tk-muted">{{ cellsText(running.progress.cells) }}</span>
					<span v-if="running.progress.view === 'running'" class="tk-muted" data-running-estimate>{{ estimateText(running.progress, clockTime) }}<template v-if="basisText(running.progress.estimate)"> ({{ basisText(running.progress.estimate) }})</template></span>
					<span class="tk-record tk-muted">{{ running.id }}</span>
				</a>
			</li>
		</ol>
		<ol class="tk-rows">
			<li v-for="(row, i) in shown" :key="`${i}-${row.id}`" :data-row="row.id" :data-available="row.available ? 'true' : 'false'">
				<!-- DESIGN.md (1.x row, kept): the whole row is a link, and it starts with its thumbnail. -->
				<component :is="row.available ? 'a' : 'div'" class="tk-row" :href="row.available ? `#r-${row.id}` : undefined">
					<span class="tk-row-head">
						<span v-if="thumb(row)" class="tk-thumb" data-thumb><img :src="thumb(row).src" :alt="thumb(row).alt" :style="{ objectPosition: thumb(row).position }" width="64" height="40" loading="lazy" decoding="async" :class="{ loaded: loaded.has(row.id) }" @load="imageLoaded(row)" @error="broken(row)"><span class="tk-record tk-muted">{{ thumb(row).ratio }}</span></span>
						<span class="tk-row-title"><span :class="{ 'tk-record': !row.title }">{{ row.title ?? row.id }}</span><template v-if="!row.available"> <span class="tk-muted">(unavailable)</span></template></span>
					</span>
					<span class="tk-record tk-muted" :title="row.createdAt ?? undefined">{{ localTime(row.createdAt) }}</span>
					<span v-if="rowVerdict(row.summary)" class="tk-verdict" :data-status="rowVerdict(row.summary).name"><span class="tk-dot" aria-hidden="true"></span>{{ rowVerdict(row.summary).word }}</span>
					<span data-counts>
						<template v-if="row.summary">
							<template v-for="(item, i) in countsOf(row.summary)" :key="item.name">{{ i ? ' · ' : '' }}<span class="tk-count" :data-status="item.name" :data-zero="item.value === 0 ? 'true' : undefined">{{ item.value }} {{ item.word }}</span></template>
						</template>
						<template v-else>counts unknown</template>
					</span>
					<span class="tk-muted" data-detail>{{ rowDetail(row) }}</span>
					<span v-if="row.change" class="tk-muted" data-change>{{ row.change }}</span>
					<span v-if="row.title" class="tk-record tk-muted" :title="row.id" data-row-id>{{ rowRecord(row) }}</span>
				</component>
			</li>
		</ol>
		<p v-if="!rows.length" class="tk-muted" data-no-rows>No report yet. A comparison shows here when its report exists.</p>
		<p v-else-if="!shown.length" class="tk-muted" data-no-rows>No run matches this filter.</p>
	</section>
</template>
