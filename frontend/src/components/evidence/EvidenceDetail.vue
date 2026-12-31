<script setup>
// The evidence of a comparison file (R10.30, R10.32, R10.34): Content, HTTP, Speed, HTML,
// Behavior and the layout parts of Design. It reads the file that the report names, at most 2 MiB, from inside the folder of the report (R10.6), and shows it only when the validator of the package
// accepts it. Every link stays on the page origin. The parent gives a new `key` for another cell or type.
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { comparisonDetail } from '../../../../src/artifacts/schema.js';
import { findingsFor } from '../../../../src/report/classify.js';
import { sameOriginUrl } from '../../../../src/report/safe.js';
import { findingsOmitted, omittedText } from '../../state/decide-model.js';
import { partRows } from '../../state/design-model.js';
import { targetOf } from '../../state/evidence-model.js';
import { MAX_DETAIL_BYTES, stateNote } from '../../state/detail-model.js';
import { sidecarReader } from '../../state/sidecar.js';
import { keepFocus } from './keep-focus.js';
import ContentChecks from './ContentChecks.vue';
import HtmlLines from './HtmlLines.vue';
import HttpFacts from './HttpFacts.vue';
import LayoutParts from './LayoutParts.vue';
import LighthouseReports from './LighthouseReports.vue';
import SpeedFacts from './SpeedFacts.vue';
import StepTable from './StepTable.vue';
import { Button } from '../ui/button';
import { Alert, AlertDescription } from '../ui/alert';

const props = defineProps({ report: { type: Object, required: true }, targetId: { type: String, required: true }, viewportId: { type: String, default: null }, kind: { type: String, required: true }, label: { type: String, required: true }, artifact: { type: Object, default: null }, source: { type: String, required: true }, sides: { type: Object, required: true } });
const VIEWS = { content: ContentChecks, status: HttpFacts, lighthouse: SpeedFacts, html: HtmlLines, behavior: StepTable, layout: LayoutParts };
const note = computed(() => stateNote(props.artifact));
const src = computed(() => (typeof props.artifact?.diff?.src === 'string' ? props.artifact.diff.src : null));
const files = computed(() => [['a', 'A'], ['b', 'B'], ['normalizedA', 'A after the rules'], ['normalizedB', 'B after the rules'], ['diff', 'Comparison']]
	.map(([key, name]) => ({ key, name, href: sameOriginUrl(props.artifact?.[key]?.src, props.source) })).filter((file) => file.href));

const state = ref({ status: 'none' });
// Without the comparison file, the findings of the layout parts still show from the report (principle 1).
const PART = 50;
const limit = ref(PART);
const findings = computed(() => (props.kind === 'layout' && ['none', 'error'].includes(state.value.status) ? partRows(props.report, findingsFor(props.report, props.targetId, { viewportId: props.viewportId, artifact: 'layout' })) : []));
// R9.13: the report stops the findings at a limit, and the list says so.
const cut = computed(() => (findings.value.length ? omittedText(findingsOmitted(targetOf(props.report, props.targetId), props.viewportId, props.kind)) : null));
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
		<Alert class="mb-4" v-if="note" role="status" data-detail-state><AlertDescription><p>{{ note }}</p></AlertDescription></Alert>
		<p v-if="state.status === 'none'" class="tk-muted" data-detail-none>The report names no comparison file for this evidence.</p>
		<p v-else-if="state.status === 'loading'" class="tk-muted" role="status" data-detail-loading>Reading the evidence.</p>
		<Alert class="mb-4" v-else-if="state.status === 'error'" role="status" data-detail-error>
			<AlertDescription><p>The comparison file cannot be read: it is missing, too large or not valid. This is not a verdict.</p></AlertDescription>
			<Button variant="outline" size="sm" class="col-start-2 mt-2 justify-self-start" type="button" data-detail-retry @click="again">Read it again</Button>
		</Alert>
		<component :is="VIEWS[kind]" v-else :data="state.data" :report="report" :target-id="targetId" :viewport-id="viewportId" :artifact="artifact" :source="source" :sides="sides" />
		<ul v-if="findings.length" class="tk-check-rows" data-detail-findings>
			<li v-for="finding in findings.slice(0, limit)" :key="finding.key"><span>{{ finding.message }}</span><span class="tk-verdict" :data-status="finding.status"><span class="tk-dot" aria-hidden="true"></span>{{ finding.word }}</span></li>
		</ul>
		<Button variant="outline" size="sm" v-if="findings.length > limit" type="button" @click="keepFocus($event, () => { limit += PART; }, () => box)">Show {{ Math.min(PART, findings.length - limit) }} more</Button>
		<p v-if="cut" class="tk-muted" data-findings-omitted>{{ cut }}.</p>
		<LighthouseReports v-if="kind === 'lighthouse'" :artifact="artifact" :source="source" />
		<p v-if="files.length" class="tk-detail-files" data-detail-files><span class="tk-muted">Stored files:</span><a v-for="file in files" :key="file.key" :href="file.href" target="_blank" rel="noreferrer" :data-file="file.key">{{ file.name }}</a></p>
	</section>
</template>
