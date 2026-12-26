<script setup>
// The evidence of a comparison file (R10.30, R10.32, R10.34): Content, HTTP, Speed, HTML and
// Behavior. It reads the file that the report names, at most 2 MiB, from inside the folder of the report (R10.6), and shows it only when the validator of the package
// accepts it. Every link stays on the page origin. The parent gives a new `key` for another cell or type.
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { comparisonDetail } from '../../../../src/artifacts/schema.js';
import { sameOriginUrl } from '../../../../src/report/safe.js';
import { MAX_DETAIL_BYTES, stateNote } from '../../state/detail-model.js';
import { sidecarReader } from '../../state/sidecar.js';
import ContentChecks from './ContentChecks.vue';
import HtmlLines from './HtmlLines.vue';
import HttpFacts from './HttpFacts.vue';
import LighthouseReports from './LighthouseReports.vue';
import SpeedFacts from './SpeedFacts.vue';
import StepTable from './StepTable.vue';

const props = defineProps({ report: { type: Object, required: true }, targetId: { type: String, required: true }, kind: { type: String, required: true }, label: { type: String, required: true }, artifact: { type: Object, default: null }, source: { type: String, required: true }, sides: { type: Object, required: true } });
const VIEWS = { content: ContentChecks, status: HttpFacts, lighthouse: SpeedFacts, html: HtmlLines, behavior: StepTable };
const note = computed(() => stateNote(props.artifact));
const src = computed(() => (typeof props.artifact?.diff?.src === 'string' ? props.artifact.diff.src : null));
const files = computed(() => [['a', 'A'], ['b', 'B'], ['normalizedA', 'A after the rules'], ['normalizedB', 'B after the rules'], ['diff', 'Comparison']]
	.map(([key, name]) => ({ key, name, href: sameOriginUrl(props.artifact?.[key]?.src, props.source) })).filter((file) => file.href));

const state = ref({ status: 'none' });
let request = 0;
async function load() {
	if (!src.value) return;
	const id = ++request;
	state.value = { status: 'loading' };
	let next;
	try {
		const value = await sidecarReader(props.source)(src.value, { maxBytes: MAX_DETAIL_BYTES, budget: { read: 0, max: MAX_DETAIL_BYTES + 1, over: false } });
		next = { status: 'ready', data: comparisonDetail(props.kind, value) };
	} catch {
		next = { status: 'error' };
	}
	if (id === request) state.value = next;
}
// The button goes away while the file loads: the focus stays in this section, not on the page.
const box = ref(null);
async function again(event) {
	const hadFocus = document.activeElement === event.currentTarget;
	const done = load();
	await nextTick();
	if (hadFocus) box.value?.focus();
	return done;
}
load();
onBeforeUnmount(() => { request += 1; });
</script>

<template>
	<section ref="box" class="tk-detail" tabindex="-1" :aria-label="`${label} evidence`" :data-detail="kind">
		<p v-if="note" class="tk-notice" role="status" data-detail-state>{{ note }}</p>
		<p v-if="state.status === 'none'" class="tk-muted" data-detail-none>The report names no comparison file for this evidence.</p>
		<p v-else-if="state.status === 'loading'" class="tk-muted" role="status" data-detail-loading>Reading the evidence.</p>
		<div v-else-if="state.status === 'error'" class="tk-notice" role="status" data-detail-error>
			<p>The comparison file cannot be read: it is missing, too large or not valid. This is not a verdict.</p>
			<button type="button" class="tk-filter tk-button" data-detail-retry @click="again">Read it again</button>
		</div>
		<component :is="VIEWS[kind]" v-else :data="state.data" :report="report" :target-id="targetId" :artifact="artifact" :source="source" :sides="sides" />
		<LighthouseReports v-if="kind === 'lighthouse'" :artifact="artifact" :source="source" />
		<p v-if="files.length" class="tk-detail-files" data-detail-files><span class="tk-muted">Stored files:</span><a v-for="file in files" :key="file.key" :href="file.href" target="_blank" rel="noreferrer" :data-file="file.key">{{ file.name }}</a></p>
	</section>
</template>
