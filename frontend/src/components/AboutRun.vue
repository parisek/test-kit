<script setup>
// "About this run" of the review screen (R10.90 item 4): the delta, fixed since and slower than usual (R10.43), the lists of
// the results that need no decision, the near misses (R10.44, rules 7 and 8) and the run details. It is there only while it is
// open, so the near misses are read only then. Report data is untrusted: only text nodes, links built by buildRoute.
import { computed, onBeforeUnmount, ref } from 'vue';
import { NEAR_NOTE, nearMisses } from '../../../src/report/near.js';
import { changeLabel, standingNotes } from '../state/card-model.js';
import { deltaLine, evidenceHref, fixedSince, placeText } from '../state/decide-model.js';
import { nearView, newnessNote } from '../state/exceptions-model.js';
import { layerLinks } from '../state/layer-model.js';
import { targetTitle } from '../state/review-model.js';
import { sidecarReader } from '../state/sidecar.js';
import { slowerSentence, slowerView } from '../state/slower-model.js';
import { clockTime } from '../state/time.js';
import ChangeText from './ChangeText.vue';
import ItemNotes from './ItemNotes.vue';
import RunDetails from './RunDetails.vue';
import PartList from './layers/PartList.vue';

const props = defineProps({
	report: { type: Object, required: true }, items: { type: Object, required: true }, source: { type: String, default: null }, reportId: { type: String, default: null },
	adjacent: { type: Boolean, default: false }, index: { type: Object, default: null }, history: { type: Object, default: null }, newest: { type: Boolean, default: false }, testsKnown: { type: Boolean, default: true },
});
const delta = computed(() => deltaLine(props.report.delta, clockTime));
const newness = computed(() => newnessNote(props.report.delta));
const fixed = computed(() => fixedSince(props.report.delta));
const slower = computed(() => slowerView({ index: props.index, history: props.history, reportId: props.reportId, report: props.report, adjacent: props.adjacent }));
const slowerText = computed(() => slowerSentence(slower.value));
const layers = computed(() => (props.adjacent ? layerLinks(props.report, { adjacent: true }) : []));
const evidence = (item) => evidenceHref(item, props.reportId, { report: props.report, adjacent: props.adjacent });
// R9.15: an item that standing known differences explain has its own word.
const lists = computed(() => [
	{ id: 'explained', title: 'Explained', items: props.items.explained, word: (item) => (standingNotes(props.report, item).all ? 'explained (standing)' : 'explained'), status: 'explained' },
	{ id: 'oracle', title: 'Judged by an oracle', items: props.items.oracleItems, word: () => 'oracle', status: 'oracle' },
	{ id: 'unclassified', title: 'Unclassified', items: props.items.unclassifiedItems, word: () => 'unclassified', status: 'unclassified' },
	{ id: 'not-measured', title: 'Not measured', items: props.items.notMeasured, word: (item) => item.word, status: 'incomplete' },
].filter((list) => list.items.length));
const matches = computed(() => { const n = props.items; return [n.match ? `${n.match} ${n.match === 1 ? 'result matches' : 'results match'}` : null, n.matchIncomplete ? `${n.matchIncomplete} ${n.matchIncomplete === 1 ? 'result has' : 'results have'} no difference in a cell that is not complete` : null].filter(Boolean).join('. '); });

const near = ref(null);
let gone = false;
async function loadNear(event) {
	if (!event.target.open || near.value) return;
	near.value = { status: 'loading' };
	const read = sidecarReader(props.source);
	// R10.81: nothing checked the a11y sidecars of an adjacent report.json, so the page asks for none.
	const bounded = (src, options) => (props.adjacent && options.kind === 'contrast' ? Promise.reject(new Error('not served')) : read(src, options));
	const result = await nearMisses(props.report, bounded);
	if (!gone) near.value = { status: 'ready', view: nearView(props.report, result, { served: !props.adjacent }) };
}
onBeforeUnmount(() => { gone = true; });
</script>

<template>
	<div class="bg-card grid gap-6 rounded-xl border p-4 wrap-anywhere lg:grid-cols-[minmax(0,1fr)_22rem] lg:p-6 [&_h2]:text-base [&_h2]:font-semibold [&_section]:min-w-0" data-about-run>
		<div class="flex min-w-0 flex-col gap-6">
			<section data-previous>
				<h2>Against the previous run</h2>
				<p v-if="delta" data-delta>{{ delta }}</p>
				<p v-else-if="newness.state === 'incompatible'" class="tk-muted" data-newness="incompatible">What is new is not known: {{ newness.text }}</p>
				<p v-else class="tk-muted" data-no-delta>Not in this report. <code>after --delta</code> or <code>diff --since</code> adds the change against the previous run.</p>
				<template v-if="fixed.items.length || fixed.omitted">
					<h3 class="mt-4 font-medium">Fixed since</h3>
					<PartList :items="fixed.items" data-fixed>
						<template #default="{ item }">
							<span>{{ targetTitle(report, item.targetId) }} · <span class="tk-record">{{ placeText(item) }}</span></span>
							<span v-if="item.baselineChanged" class="tk-muted">the baseline changed: run A is new</span>
							<a v-if="evidence(item)" :href="evidence(item)" class="tk-text-link" data-fixed-evidence>Open evidence</a>
						</template>
					</PartList>
					<p v-if="fixed.omitted" class="tk-muted" data-fixed-omitted>The delta counts {{ fixed.omitted }} more fixed {{ fixed.omitted === 1 ? 'result' : 'results' }} that the report does not list.</p>
				</template>
				<p v-else-if="report.delta?.state === 'complete'" class="tk-muted" data-fixed-none>Fixed since: nothing.</p>
			</section>
			<section v-for="list in lists" :key="list.id" :data-about-list="list.id">
				<h2>{{ list.title }} <span class="text-muted-foreground font-normal">{{ list.items.length }}</span></h2>
				<PartList :items="list.items">
					<template #default="{ item }">
						<span>{{ item.title }} · <span class="tk-record">{{ placeText(item) }}</span></span>
						<span class="tk-verdict" :data-status="list.status"><span class="tk-dot" aria-hidden="true"></span>{{ list.word(item) }}</span>
						<span v-if="item.change" class="tk-muted"><ChangeText :change="changeLabel(report, item)" /></span>
						<a v-if="evidence(item)" :href="evidence(item)" class="tk-text-link">Open evidence</a>
						<ItemNotes :report="report" :item="item" />
					</template>
				</PartList>
			</section>
			<p v-if="matches" class="tk-muted" data-folded>{{ matches }}.<template v-if="!adjacent && newest">{{ ' ' }}<a href="#tests" data-folded-tests>Open Tests</a> to see them by component.</template><template v-else-if="adjacent || testsKnown">{{ ' ' }}The viewport row of an item on its Evidence shows them.</template></p>
			<details class="tk-near" data-near @toggle="loadNear">
				<summary>Near misses</summary>
				<p v-if="near?.status !== 'ready'" class="tk-muted" role="status" data-near-loading>Reading the near misses.</p>
				<template v-else>
					<p class="tk-muted" data-near-note>Results that pass with 10% or less of their limit left. {{ NEAR_NOTE }}</p>
					<PartList v-if="near.view.items.length" :items="near.view.items" data-near-items>
						<template #default="{ item }">
							<span>{{ item.title }} · <span class="tk-record">{{ item.viewportId }}</span></span>
							<span class="tk-muted">{{ item.kind }}</span>
							<span v-if="item.subject" class="tk-record">{{ item.subject }}</span>
							<span>{{ item.text }}</span>
							<a v-if="evidence(item)" :href="evidence(item)" class="tk-text-link">Open evidence</a>
						</template>
					</PartList>
					<p v-if="near.view.itemsOmitted" class="tk-muted" data-near-items-omitted>{{ near.view.itemsOmitted }}</p>
					<dl class="tk-facts" data-near-kinds>
						<template v-for="kind in near.view.kinds" :key="kind.kind">
							<dt>{{ kind.label }}</dt>
							<dd :data-near-kind="kind.kind" :data-near-state="kind.state"><p>{{ kind.text }}</p><p v-if="kind.next" class="tk-muted">{{ kind.next }}</p></dd>
						</template>
					</dl>
					<p v-if="near.view.cellsOmitted" class="tk-muted" data-near-omitted>{{ near.view.cellsOmitted }}</p>
				</template>
			</details>
		</div>
		<div class="flex min-w-0 flex-col gap-6">
			<section v-if="adjacent" aria-labelledby="tk-run-layers" data-run-layers>
				<h2 id="tk-run-layers">Site layers</h2>
				<ul v-if="layers.length" class="tk-list">
					<li v-for="layer in layers" :key="layer.id"><a :href="layer.href" :data-run-layer="layer.id">{{ layer.label }}</a></li>
				</ul>
				<p v-else class="tk-muted" data-run-layers-none>Not selected in this run.</p>
			</section>
			<section aria-labelledby="tk-slower" data-slower>
				<h2 id="tk-slower">Slower than usual</h2>
				<p v-if="slower.loading" class="tk-muted" aria-busy="true">Reading the older reports</p>
				<p v-else-if="slower.note" class="tk-muted" data-slower-note>{{ slower.note }}</p>
				<template v-else>
					<ul v-if="slower.items.length" class="tk-list" data-slower-list>
						<li v-for="item in slower.items" :key="item.targetId"><span>{{ item.title }}</span><span class="tk-muted">{{ item.text }}</span></li>
					</ul>
					<p v-if="slowerText" class="tk-muted" data-slower-rest>{{ slowerText }}</p>
					<p class="tk-muted">Against the median of the last 8 comparable reports, measured on the machine of each run. A change of time is not a finding.</p>
				</template>
			</section>
			<RunDetails :report="report" />
		</div>
	</div>
</template>
