<script setup>
// Site layers (R10.80 to R10.86, #579): one fact over all pages of the last finished run, by page (worst first) and by
// cause. The facts come from src/report/site-layers.js, which `query --layer` uses too (R11.33). It lists the exceptions
// and folds the rest. No score and no total of different facts (DESIGN.md, Don'ts).
// Report and sidecar data is untrusted text: only text nodes (R10.86). Links come from buildRoute.
import { computed } from 'vue';
import EmptyStore from './EmptyStore.vue';
import LayerCell from './layers/LayerCell.vue';
import MeasureBar from './layers/MeasureBar.vue';
import PartList from './layers/PartList.vue';
import RatioScale from './layers/RatioScale.vue';
import { LAYER_LABEL, SIDECAR_LAYERS, layerView } from '../state/layer-model.js';
import { buildRoute } from '../state/route.js';
import { clockTime } from '../state/time.js';
import { TYPE_LABEL, unreadNewer } from '../state/tests-model.js';
import { Alert, AlertDescription } from './ui/alert';

// `source` is { reportId, report } of the last finished run, or of the adjacent report.json ('' as its id). `layers` holds
// the sidecars that the page read (state/viewer.js). `running` says that a run is running now (R10.24).
const props = defineProps({
	index: { type: Object, default: null },
	history: { type: Object, default: null },
	route: { type: Object, required: true },
	source: { type: Object, default: null },
	layers: { type: Object, default: null },
	adjacent: { type: Boolean, default: false },
	error: { type: String, default: null },
	running: { type: Boolean, default: false },
});

const id = computed(() => props.route.id);
const loaded = computed(() => props.source !== null || (props.adjacent ? props.error !== null : props.history?.status === 'ready'));
const sidecars = computed(() => {
	if (!SIDECAR_LAYERS.includes(id.value)) return { status: 'ready', values: new Map() };
	return props.layers?.reportId === props.source?.reportId ? props.layers?.[id.value] ?? null : null;
});
// Nothing shows before the data is read: no class and no count (R10.27).
const ready = computed(() => loaded.value && (props.source === null || sidecars.value?.status === 'ready'));
const view = computed(() => (ready.value && props.source ? layerView(props.source.report, {
	id: id.value, page: props.route.page, sidecars: sidecars.value.values, link: { reportId: props.source.reportId, adjacent: props.adjacent },
}) : null));
const unread = computed(() => (!props.adjacent && props.history?.status === 'ready' ? unreadNewer(props.index, props.history.history) : []));
const wholeHref = computed(() => buildRoute({ screen: 'layer', id: id.value }, { adjacent: props.adjacent }));
const pagesText = (n) => `${view.value.atLeast ? 'at least ' : ''}${n} ${n === 1 ? 'page' : 'pages'}`;
const nodesText = (n) => `${view.value.atLeast ? 'at least ' : ''}${n} ${n === 1 ? 'node' : 'nodes'}`;
const notSelectedText = computed(() => view.value.notSelected.map((name) => TYPE_LABEL[name] ?? name).join(', '));
</script>

<template>
	<section class="tk-tests tk-layer" data-screen="layer" :data-layer="id">
		<h1>{{ LAYER_LABEL[id] }}</h1>
		<section v-if="!ready" class="tk-state" data-state="loading" aria-busy="true">
			<span class="sr-only">Loading</span>
			<div v-for="n in 4" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</section>
		<EmptyStore v-else-if="!view && !error && !adjacent" level="h2" :index="index" />
		<section v-else-if="!view" class="tk-state" data-state="empty">
			<h2>No report could be read</h2>
			<p v-if="error" data-error>{{ error }}</p>
		</section>
		<template v-else>
			<p class="tk-muted tk-lead" data-last-finished>One fact over all pages of {{ adjacent ? 'this report' : 'the last finished run' }} (<span class="tk-record" :title="view.generated">{{ clockTime(view.generated) }}</span>). Exceptions only.<template v-if="running"> A run is running now: this shows the last finished run.</template></p>
			<Alert class="mb-4" v-for="item in unread" :key="item.id" role="status" data-unread><AlertDescription><p>The report of <span v-if="item.createdAt" class="tk-record" :title="item.createdAt">{{ clockTime(item.createdAt) }}</span><span v-else class="tk-record">{{ item.id }}</span> could not be read. This shows an older run.</p></AlertDescription></Alert>
			<Alert class="mb-4" v-if="view.pageUnknown" role="status" data-page-unknown><AlertDescription><p>The report has no page of that name. The whole layer shows instead.</p></AlertDescription></Alert>
			<Alert class="mb-4" role="note" v-if="view.pageId" data-page-filter><AlertDescription><p>Only the page <span class="tk-record">{{ view.pageId }}</span>. <a :href="wholeHref" class="tk-text-link">Show all pages</a></p></AlertDescription></Alert>
			<Alert class="mb-4" v-if="view.message" role="status" :data-message="view.state"><AlertDescription><p>{{ view.message }}</p></AlertDescription></Alert>
			<Alert class="mb-4" v-if="view.noPage" role="status" data-no-page><AlertDescription><p>{{ view.pageId ? 'This page has no data of this layer.' : 'No page of this run has data of this layer, so it says nothing about the pages.' }}</p></AlertDescription></Alert>
			<Alert class="mb-4" v-if="view.notServed" role="status" data-not-served><AlertDescription><p>The contrast data is not served in this view. Open the store viewer.</p></AlertDescription></Alert>
			<Alert class="mb-4" v-if="view.notRead" role="status" data-not-read><AlertDescription><p>{{ view.notRead }}</p></AlertDescription></Alert>
			<Alert class="mb-4" v-if="view.omitted" role="status" data-nodes-omitted><AlertDescription><p>{{ view.omitted }}</p></AlertDescription></Alert>
			<Alert class="mb-4" v-if="view.notRecorded" role="status" data-not-recorded><AlertDescription><p>{{ view.notRecorded }}</p></AlertDescription></Alert>
			<p v-if="view.siteFiles" data-site-files><span class="tk-muted">Site files:</span> {{ view.siteFiles.changed }}, {{ view.siteFiles.absent }}. This line is for the whole run.</p>
			<p v-for="line in view.counts" :key="line.id" :data-count="line.id"><span class="tk-muted">{{ line.label }}:</span> {{ line.text }}. {{ view.pageId ? 'This line is for this page.' : 'This line is for the whole run.' }}</p>

			<template v-if="view.byPage.length">
				<h2>By page</h2>
				<p v-if="id === 'speed'" class="tk-muted" data-measured-note>Measured on this machine. Bar: range of the samples. Solid line: median. Dashed line: budget of the report.</p>
				<PartList :items="view.byPage" data-by-page>
					<template #default="{ item }">
						<a v-if="item.href" :href="item.href" class="tk-record tk-text-link" :data-page-row="item.targetId">{{ item.targetId }} · {{ item.viewportId }}</a>
						<span v-else class="tk-record" :data-page-row="item.targetId">{{ item.targetId }} · {{ item.viewportId }}</span>
						<span v-if="item.view"><LayerCell :view="item.view" /></span>
						<span v-if="item.text">{{ item.text }}</span>
						<span v-for="note in item.notes" :key="note" class="tk-muted">{{ note }}</span>
						<span v-for="check in item.checks" :key="check.id" class="tk-muted" :title="check.id">{{ check.title }}</span>
						<div v-if="item.facts" class="tk-measures">
							<p v-if="item.apart" class="tk-muted" data-apart>{{ item.apart }}</p>
							<MeasureBar v-for="measure in item.facts.metrics" :key="measure.metric" :measure="measure" :apart="item.apart !== null" />
							<p v-if="item.facts.lcpElement" class="tk-muted" data-lcp-element>LCP element: <span class="tk-record">{{ item.facts.lcpElement.selector }}</span><template v-if="item.facts.lcpElement.label"> “{{ item.facts.lcpElement.label }}”</template></p>
						</div>
					</template>
				</PartList>
			</template>

			<template v-if="view.byCause.length">
				<h2>By cause</h2>
				<PartList :items="view.byCause" data-by-cause>
					<template #default="{ item }">
						<span :class="{ 'tk-record': id === 'contrast' }" data-cause>{{ item.title }}</span>
						<span v-if="item.checkId" class="tk-record tk-muted">{{ item.checkId }}</span>
						<span v-if="item.origin" class="tk-record" data-origin>{{ item.origin }}</span>
						<span data-pages>{{ item.nodes === null ? '' : `${nodesText(item.nodes)} on ` }}{{ pagesText(item.pages) }}</span>
						<template v-if="id === 'contrast'">
							<RatioScale :ratio="item.lowestRatio" :limit="item.expected" />
							<span class="tk-muted" data-ratio>{{ item.lowestRatio === null ? 'ratio not recorded' : `lowest ratio ${item.lowestRatio}:1` }}, {{ item.expected === null ? 'limit not recorded' : `limit ${item.expected}:1` }}</span>
						</template>
						<span v-for="element in item.elements.slice(0, 5)" :key="`${element.selector} ${element.label}`" class="tk-muted" data-cause-element>LCP element <span class="tk-record">{{ element.selector }}</span><template v-if="element.label"> “{{ element.label }}”</template></span>
						<span v-if="item.elements.length > 5" class="tk-muted">and {{ item.elements.length - 5 }} more LCP elements</span>
					</template>
				</PartList>
			</template>

			<template v-if="view.uncomputed.length">
				<h2>axe could not compute the ratio</h2>
				<p class="tk-muted">These nodes are never a pass. Look at each one.</p>
				<PartList :items="view.uncomputed" data-uncomputed>
					<template #default="{ item }">
						<a v-if="item.href" :href="item.href" class="tk-record tk-text-link" data-uncomputed-row>{{ item.targetId }} · {{ item.viewportId }}</a>
						<span v-else class="tk-record" data-uncomputed-row>{{ item.targetId }} · {{ item.viewportId }}</span>
						<span class="tk-record">{{ item.selector ?? 'selector not recorded' }}</span>
						<span v-if="item.foreground || item.background" class="tk-record tk-muted">{{ item.foreground ?? 'unknown' }} on {{ item.background ?? 'unknown' }}</span>
					</template>
				</PartList>
			</template>

			<p v-if="view.folded" data-folded>{{ view.folded }}<template v-if="!adjacent"> <a href="#tests" class="tk-text-link">Tests</a> lists every page.</template></p>
			<!-- R10.80: the folded line says where its pages are. Next to an adjacent report there is no Tests, so they are here. -->
			<details v-if="view.foldedPages.length" class="tk-folded" data-folded-pages>
				<summary>Show {{ view.foldedPages.length === 1 ? 'this page' : 'these pages' }}</summary>
				<PartList :items="view.foldedPages">
					<template #default="{ item }">
						<a v-if="item.href" :href="item.href" class="tk-record tk-text-link">{{ item.targetId }}</a>
						<span v-else class="tk-record">{{ item.targetId }}</span>
					</template>
				</PartList>
			</details>
			<p v-if="view.notSelected.length" class="tk-muted" data-not-selected>Not selected in this run: {{ notSelectedText }}.</p>
			<p v-if="view.indexNote" class="tk-muted" data-index-note>A pass of the check robots-noindex says “no noindex in the HTML”, not “indexable”.</p>
		</template>
	</section>
</template>
