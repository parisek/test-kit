<script setup>
// The Evidence screen (R10.30): one item of one report with its viewport row, the evidence type tabs and the evidence
// of the selected type. Report data is untrusted: only text nodes, and links built by buildRoute from the route.
import { computed, watch } from 'vue';
import { artifactIndex } from '../../../src/report/classify.js';
import { liveLinkOf } from '../state/live-link.js';
import { EVIDENCE_NOTICES, EVIDENCE_TYPES, availabilityText, cellFacts, allowlistRows, evidenceTabsWithClass, checkList, resolveItem, sideNames, viewportRow } from '../state/evidence-model.js';
import { MODE_LIST } from '../state/compare-model.js';
import { buildRoute } from '../state/route.js';
import { titleOf } from '../state/title.js';
import AllowlistRows from './AllowlistRows.vue';
import ScreenshotComparison from './evidence/ScreenshotComparison.vue';

// `entry` is the read of the report (state.reports), `source` the URL of its report.json.
const props = defineProps({ route: { type: Object, required: true }, entry: { type: Object, default: null }, source: { type: String, required: true }, adjacent: { type: Boolean, default: false } });
const emit = defineEmits(['gone']);
const report = computed(() => (props.entry?.status === 'ready' ? props.entry.report : null));
const item = computed(() => (report.value ? resolveItem(report.value, props.route) : null));
watch(item, (value) => { if (value?.missing) emit('gone', EVIDENCE_NOTICES[value.notice]); }, { immediate: true });
const row = computed(() => (item.value?.target ? viewportRow(report.value, item.value.target) : []));
const tabs = computed(() => (item.value?.target ? evidenceTabsWithClass(report.value, item.value.target, item.value.viewportId) : []));
const sides = computed(() => sideNames(report.value));
// R10.75: "Open in Live" for the shown cell, built from ids of the report.
const liveHref = computed(() => (item.value?.target ? liveLinkOf(report.value, item.value.target.id, item.value.viewportId) : null));
// R10.27: why a cell has its state: the diagnostic of a failed cell and the availability of A and B.
const facts = computed(() => (item.value?.target ? cellFacts(item.value.target, item.value.viewportId) : { error: null, availability: null }));
// A subject report (one run) has no B side to name (as in 1.x).
const availability = computed(() => availabilityText(facts.value.availability, Boolean(report.value?.subject)));
// R10.30: the check list of the item, below the tabs: findings of an absolute check outside the evidence types.
const checks = computed(() => (item.value?.target ? checkList(report.value, item.value.target.id, item.value.viewportId ?? null) : []));
const allowed = computed(() => (item.value?.target ? allowlistRows(report.value, item.value.target.id) : []));
const link = (viewportId, artifact, mode = null) => buildRoute({ screen: 'evidence', reportId: props.route.reportId, targetId: item.value.target.id, viewportId, artifact, mode }, { adjacent: props.adjacent }) ?? '#';
// R10.31: each mode is a link, so the hash holds it (R10.26) and a shared link opens the same mode.
const modes = computed(() => (item.value?.artifact === 'screenshot' ? MODE_LIST.map((mode) => ({ ...mode, href: link(item.value.viewportId, 'screenshot', mode.id === 'side-by-side' ? null : mode.id) })) : []));
const title = computed(() => titleOf(item.value?.target));
// R10.60: next to an adjacent report.json, which has no Tests, the Component or the Page of the item opens from here.
const itemHref = computed(() => (props.adjacent && ['component', 'page'].includes(item.value?.target?.kind) ? buildRoute({ screen: item.value.target.kind, id: item.value.target.id }) : null));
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
			<p v-for="notice in item.notices" :key="notice" class="tk-notice" role="status" data-notice>{{ EVIDENCE_NOTICES[notice] }}</p>
			<h1>{{ title }}</h1>
			<p v-if="item.target.path" class="tk-record tk-muted">{{ item.target.path }}</p>
			<p v-if="itemHref"><a :href="itemHref" class="tk-layer-link" data-item-link>Open the {{ item.target.kind }}</a></p>
			<p v-if="liveHref" class="tk-open-live"><a :href="liveHref" data-open-live>Open in Live</a></p>
			<nav class="tk-viewports" aria-label="Viewports" data-viewports>
				<template v-for="cell in row" :key="cell.id">
					<a v-if="cell.present" :href="link(cell.id, item.artifact)" class="tk-filter" :aria-current="cell.id === item.viewportId ? 'true' : undefined" :data-viewport="cell.id">
						<span class="tk-verdict" :data-status="cell.cls ?? 'none'"><span class="tk-dot" aria-hidden="true"></span>{{ cell.id }} · {{ cell.word }}</span>
					</a>
					<!-- A viewport of the report that the item has no cell for: shown, not a link (principle 1). -->
					<span v-else class="tk-filter tk-filter-static" :data-viewport="cell.id" data-absent><span class="tk-verdict" data-status="none"><span class="tk-dot" aria-hidden="true"></span>{{ cell.id }} · {{ cell.word }}</span></span>
				</template>
			</nav>
			<p v-if="availability" class="tk-record tk-muted" data-availability>{{ availability }}</p>
			<p v-if="facts.error" class="tk-notice" role="status" data-cell-error>{{ facts.error }}</p>
			<nav v-if="tabs.length" class="tk-tabs" aria-label="Evidence type" data-tabs>
				<a v-for="tab in tabs" :key="tab.id" :href="link(item.viewportId, tab.id)" class="tk-tab" :aria-current="tab.id === item.artifact ? 'true' : undefined" :data-tab="tab.id">{{ tab.label }}<span v-if="tab.word" class="tk-verdict" :data-status="tab.cls ?? 'none'">&nbsp;·&nbsp;<span class="tk-dot" aria-hidden="true"></span>{{ tab.word }}</span></a>
			</nav>
			<p v-else class="tk-muted" data-no-evidence>This cell has no evidence in this report.</p>
			<section v-if="checks.length || allowed.length" class="tk-checks" aria-labelledby="tk-checks-title" data-check-list>
				<h2 id="tk-checks-title">Checks</h2>
				<ul v-if="checks.length" class="tk-check-rows">
					<li v-for="finding in checks" :key="finding.key" data-check-finding>
						<span>{{ finding.message }}</span>
						<span class="tk-record tk-muted">{{ [finding.check, finding.where, finding.place].filter(Boolean).join(' · ') }}</span>
						<span class="tk-verdict" :data-status="finding.explained ? 'explained' : 'unexplained'"><span class="tk-dot" aria-hidden="true"></span>{{ finding.word }}</span>
					</li>
				</ul>
				<AllowlistRows v-if="allowed.length" :items="allowed" />
			</section>
			<p v-if="tabs.length" class="tk-muted" data-checks-note>Only the checks set up in the config run. Nothing runs by default.</p>
			<p class="tk-muted" data-later>Not built yet on this screen: the Accessibility and Design tabs, the cell warning line, the note line of an "Explained (standing)" class, the short count of a tab, the parts of the check list besides the findings and the allowlist (the state line of each lint or accessibility result, the "no finding" sentence, the overrides and the other checks of the catalog), the run strip and the decision group. They arrive in later steps of the 2.0 viewer; the 1.x viewer shows the whole check list today.</p>
			<ScreenshotComparison v-if="item.artifact === 'screenshot'" :screenshot="selected" :source="source" :item="title" :viewport-id="item.viewportId" :sides="sides" :limit="report.meta?.matchBelow ?? null" :mode="route.mode" :modes="modes" />
			<div v-else-if="item.artifact" class="tk-state" data-state="not-built">
				<p>The {{ label(item.artifact) }} evidence of the 2.0 viewer is not built yet. It arrives in a later step of this wave; the 1.x viewer shows it today.</p>
			</div>
		</template>
	</section>
</template>
