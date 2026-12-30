<script setup>
// The accessibility evidence of a cell (R10.30, R6.47, R6.48): the findings of axe by rule, the results that need a look, and
// the contrast texts on the ratio scale. The contrast data sits in the stored result of side B, which only the store viewer
// serves (R10.81). Report data is untrusted: only text nodes. The parent gives a new `key` for another cell.
import { computed, nextTick, onBeforeUnmount, ref } from 'vue';
import { a11yRules, contrastText, contrastView } from '../../state/a11y-model.js';
import { MAX_DETAIL_BYTES, stateNote } from '../../state/detail-model.js';
import { sidecarReader } from '../../state/sidecar.js';
import RatioScale from '../layers/RatioScale.vue';
import { Button } from '../ui/button';
import { Alert, AlertDescription } from '../ui/alert';

const props = defineProps({ report: { type: Object, required: true }, targetId: { type: String, required: true }, viewportId: { type: String, required: true }, artifact: { type: Object, default: null }, source: { type: String, required: true }, adjacent: { type: Boolean, default: false } });
const PART = 20;
const note = computed(() => stateNote(props.artifact));
const groups = computed(() => a11yRules(props.report, props.targetId, props.viewportId));
const sections = computed(() => [
	{ id: 'gap', title: 'Not checked', note: 'These checks did not run. This is not a pass.', groups: groups.value.gap },
	{ id: 'rules', title: 'Rules that failed', groups: groups.value.rules },
	{ id: 'review', title: 'Needs a look', note: 'axe could not decide these, did not check a part of the page, or the stored list is cut. They are never a pass.', groups: groups.value.review },
].filter((section) => section.groups.length));
// A finding without a viewport shows under Checks, so this part does not deny it.
const elsewhere = computed(() => props.report.findings.some((row) => row.targetId === props.targetId && row.viewportId == null && row.artifact === 'a11y'));
const src = computed(() => (typeof props.artifact?.evidence?.src === 'string' ? props.artifact.evidence.src : null));

const state = ref({ status: 'none' });
const limits = ref({ below: PART, undecided: PART });
const lists = computed(() => (state.value.view ? [
	{ id: 'below', title: 'Texts below the limit', rows: state.value.view.below },
	{ id: 'undecided', title: 'Undecided or without a ratio', rows: state.value.view.undecided },
].filter((list) => list.rows.length) : []));
let request = 0;
async function load() {
	if (!src.value) return;
	if (props.adjacent) { state.value = { status: 'not-served' }; return; }
	const id = ++request;
	state.value = { status: 'loading' };
	let next;
	try {
		const value = await sidecarReader(props.source)(src.value, { maxBytes: MAX_DETAIL_BYTES, budget: { read: 0, max: MAX_DETAIL_BYTES + 1, over: false } });
		next = { status: 'ready', view: contrastView(value) };
	} catch {
		next = { status: 'error' };
	}
	if (id === request) state.value = next;
}
// A button can go away with its action: the focus then stays in the contrast part, not on the page.
const box = ref(null);
async function keepFocus(event, action) {
	const button = event.currentTarget;
	const hadFocus = document.activeElement === button;
	action();
	await nextTick();
	if (hadFocus && !button.isConnected) box.value?.focus();
}
load();
onBeforeUnmount(() => { request += 1; });
</script>

<template>
	<section class="tk-detail" aria-label="Accessibility evidence" data-detail="a11y">
		<Alert class="mb-4" v-if="note" role="status" data-detail-state><AlertDescription><p>{{ note }}</p></AlertDescription></Alert>
		<p v-else-if="!sections.length" data-a11y-none>{{ elsewhere ? 'The findings of these checks name no viewport. They are under Checks.' : artifact.result?.violations === false ? 'The checks that ran found no violation. Automatic checks find only a part of the problems of a page.' : 'The report lists no finding of these checks. It does not say that the page has no violation.' }}</p>
		<section v-for="section in sections" :key="section.id" class="tk-detail-part" :data-a11y="section.id">
			<h2>{{ section.title }}</h2>
			<p v-if="section.note" class="tk-muted">{{ section.note }}</p>
			<ul class="tk-check-rows">
				<li v-for="group in section.groups" :key="group.key" data-a11y-rule>
					<span>{{ group.message }}</span>
					<span v-if="group.place" class="tk-record" data-a11y-place>{{ group.place }}</span>
					<span v-if="group.check" class="tk-muted" data-a11y-check>{{ group.check }}</span>
					<span v-if="group.reason" class="tk-muted">{{ group.reason }}</span>
					<span v-if="group.facts" class="tk-muted">{{ group.facts }}</span>
					<span class="tk-verdict" :data-status="group.status"><span class="tk-dot" aria-hidden="true"></span>{{ group.word }}</span>
					<details v-if="group.nodes.length" class="tk-folded">
						<summary>Elements<span class="sr-only"> of {{ group.rule ?? group.message }}</span>: {{ group.nodes.length }}<template v-if="group.elements > group.nodes.length"> of {{ group.elements }}</template></summary>
						<ul class="tk-lines">
							<li v-for="(node, i) in group.nodes" :key="i"><span v-if="group.mixed" class="tk-verdict" :data-status="node.explained ? 'explained' : 'unexplained'"><span class="tk-dot" aria-hidden="true"></span>{{ node.explained ? 'explained · allowlist entry' : 'unexplained' }}</span> <span v-if="node.selector" class="tk-record">{{ node.selector }}</span><pre v-if="node.html" class="tk-pre" tabindex="0" role="region" :aria-label="`HTML of element ${i + 1}`">{{ node.html }}</pre></li>
						</ul>
						<p v-if="group.help" class="tk-muted">About the rule: <span class="tk-record">{{ group.help }}</span></p>
					</details>
				</li>
			</ul>
		</section>
		<section v-if="src" ref="box" class="tk-detail-part" tabindex="-1" aria-label="Contrast" data-contrast>
			<h2>Contrast</h2>
			<p v-if="state.status === 'not-served'" class="tk-muted" data-contrast-not-served>The contrast data is not served in this view. Open the store viewer.</p>
			<p v-else-if="state.status === 'loading'" class="tk-muted" role="status" data-detail-loading>Reading the contrast data.</p>
			<Alert class="mb-4" v-else-if="state.status === 'error'" role="status" data-detail-error>
				<AlertDescription><p>The stored result cannot be read: it is missing, too large or not valid. A published history does not serve it, the store viewer does. This is not a verdict.</p></AlertDescription>
				<Button variant="outline" size="sm" class="col-start-2 mt-2 justify-self-start" type="button" data-detail-retry @click="keepFocus($event, load)">Read it again</Button>
			</Alert>
			<p v-else-if="!state.view" class="tk-muted" data-contrast-none>The stored result records no contrast data. This is not a pass.</p>
			<template v-else>
				<p data-contrast-sentence>{{ state.view.sentence }}</p>
				<p v-if="state.view.omitted" class="tk-muted" data-contrast-omitted>{{ state.view.omitted }} more {{ state.view.omitted === 1 ? 'text is' : 'texts are' }} not shown: past the bound of the capture, or not valid. Each count is a lower bound.</p>
				<template v-for="list in lists" :key="list.id">
					<h3>{{ list.title }}</h3>
					<p v-if="list.id === 'undecided'" class="tk-muted">These texts are never a pass. Look at each one.</p>
					<ul class="tk-check-rows" :data-contrast-list="list.id">
						<li v-for="(node, i) in list.rows.slice(0, limits[list.id])" :key="i"><RatioScale v-if="node.ratio !== null" :ratio="node.ratio" :limit="node.expected" /><span class="tk-record">{{ contrastText(node) }}</span><span class="tk-record tk-muted">{{ node.selector }}</span></li>
					</ul>
					<Button variant="outline" size="sm" v-if="list.rows.length > limits[list.id]" type="button" :data-contrast-more="list.id" @click="keepFocus($event, () => { limits[list.id] += PART; })">Show {{ Math.min(PART, list.rows.length - limits[list.id]) }} more</Button>
				</template>
			</template>
		</section>
	</section>
</template>
