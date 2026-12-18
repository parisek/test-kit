<script setup>
// The Evidence screen (R10.30): one item of one report with its viewport row, the evidence type tabs and the evidence
// of the selected type. Report data is untrusted: only text nodes, and links built by buildRoute from the route.
import { computed, watch } from 'vue';
import { artifactIndex } from '../../../src/report/classify.js';
import { EVIDENCE_NOTICES, EVIDENCE_TYPES, evidenceTabsWithClass, resolveItem, sideNames, viewportRow } from '../state/evidence-model.js';
import { buildRoute } from '../state/route.js';
import ScreenshotSideBySide from './evidence/ScreenshotSideBySide.vue';

// `entry` is the read of the report (state.reports), `source` the URL of its report.json.
const props = defineProps({ route: { type: Object, required: true }, entry: { type: Object, default: null }, source: { type: String, required: true }, adjacent: { type: Boolean, default: false } });
const emit = defineEmits(['gone']);
const report = computed(() => (props.entry?.status === 'ready' ? props.entry.report : null));
const item = computed(() => (report.value ? resolveItem(report.value, props.route) : null));
watch(item, (value) => { if (value?.missing) emit('gone', EVIDENCE_NOTICES[value.notice]); }, { immediate: true });
const row = computed(() => (item.value?.target ? viewportRow(report.value, item.value.target) : []));
const tabs = computed(() => (item.value?.target ? evidenceTabsWithClass(report.value, item.value.target, item.value.viewportId) : []));
const sides = computed(() => sideNames(report.value));
// R10.31: the modes other than Side by side come in a later step; a link with one says so (principle 9).
const MODE_NAMES = { slider: 'Slider', difference: 'Difference', blink: 'Blink' };
const modeNotice = computed(() => (item.value?.artifact === 'screenshot' && MODE_NAMES[props.route.mode] ? `The ${MODE_NAMES[props.route.mode]} mode is not built yet. Side by side opens instead.` : null));
const link = (viewportId, artifact) => buildRoute({ screen: 'evidence', reportId: props.route.reportId, targetId: item.value.target.id, viewportId, artifact }, { adjacent: props.adjacent }) ?? '#';
const title = computed(() => item.value?.target?.title ?? item.value?.target?.id ?? '');
const selected = computed(() => (item.value?.artifact ? artifactIndex(item.value.target, item.value.viewportId, item.value.artifact) : null));
const label = (id) => EVIDENCE_TYPES.find((type) => type.id === id)?.label ?? id;
</script>

<template>
	<section class="tk-evidence" data-screen="evidence">
		<div v-if="!entry || entry.status === 'loading'" class="tk-state" aria-busy="true" data-state="loading">
			<span class="sr-only">Loading</span>
			<div v-for="n in 3" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</div>
		<div v-else-if="entry.status === 'error'" class="tk-state" data-state="error">
			<h1>The report cannot be read</h1>
			<p>{{ entry.error }}</p>
		</div>
		<template v-else-if="item && !item.missing">
			<p v-if="item.notice" class="tk-notice" role="status" data-notice>{{ EVIDENCE_NOTICES[item.notice] }}</p>
			<p v-if="modeNotice" class="tk-notice" role="status" data-mode-notice>{{ modeNotice }}</p>
			<h1>{{ title }}</h1>
			<p v-if="item.target.path" class="tk-record tk-muted">{{ item.target.path }}</p>
			<nav class="tk-viewports" aria-label="Viewports" data-viewports>
				<a v-for="cell in row" :key="cell.id" :href="link(cell.id, item.artifact)" class="tk-filter" :aria-current="cell.id === item.viewportId ? 'true' : undefined" :data-viewport="cell.id">
					<span class="tk-verdict" :data-status="cell.cls ?? 'none'"><span class="tk-dot" aria-hidden="true"></span>{{ cell.id }} · {{ cell.word }}</span>
				</a>
			</nav>
			<nav v-if="tabs.length" class="tk-tabs" aria-label="Evidence type" data-tabs>
				<a v-for="tab in tabs" :key="tab.id" :href="link(item.viewportId, tab.id)" class="tk-tab" :aria-current="tab.id === item.artifact ? 'true' : undefined" :data-tab="tab.id">{{ tab.label }}<span v-if="tab.word" class="tk-verdict" :data-status="tab.cls ?? 'none'">&nbsp;·&nbsp;<span class="tk-dot" aria-hidden="true"></span>{{ tab.word }}</span></a>
			</nav>
			<p v-else class="tk-muted" data-no-evidence>This cell has no evidence in this report.</p>
			<p v-if="tabs.length" class="tk-muted" data-checks-note>Only the checks set up in the config run. Nothing runs by default.</p>
			<p class="tk-muted" data-later>Not built yet on this screen: the Accessibility and Design tabs, the cell warning line, the note line of an "Explained (standing)" class, the modes Slider, Difference and Blink, zoom, changed areas, "What changed", sync scroll, the short count of a tab, the check list of the item, the run strip and the decision group. They arrive in later steps of the 2.0 viewer; the 1.x viewer shows the check list today.</p>
			<ScreenshotSideBySide v-if="item.artifact === 'screenshot'" :screenshot="selected" :source="source" :item="title" :viewport-id="item.viewportId" :sides="sides" :limit="report.meta?.matchBelow ?? null" />
			<div v-else-if="item.artifact" class="tk-state" data-state="not-built">
				<p>The {{ label(item.artifact) }} evidence of the 2.0 viewer is not built yet. It arrives in a later step of this wave; the 1.x viewer shows it today.</p>
			</div>
		</template>
	</section>
</template>
