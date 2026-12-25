<script setup>
// Exceptions of one report (R10.44, #576): one row for each check with an unexplained result, the narrowest first. The
// check in focus shows where it fails and what is different there (R9.24); the near misses (R9.26) are read when a person
// opens them. The context column holds the decision group of the item in focus and Collected. Keys j and k move between
// the exceptions (R10.29); keys 1 to 4 act on the item in focus (R10.40). Report and sidecar data is untrusted: only text
// nodes, and links built by buildRoute.
import { computed, inject, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { EXCEPTIONS_NOTE, exceptionFacts, hasSteps, readSteps } from '../../../src/report/exceptions.js';
import { NEAR_NOTE, nearMisses } from '../../../src/report/near.js';
import CollectedTray from './CollectedTray.vue';
import CountParts from './CountParts.vue';
import DecidePanel from './DecidePanel.vue';
import KeyHelp from './KeyHelp.vue';
import PartList from './layers/PartList.vue';
import { evidenceRoute, placeText } from '../state/decide-model.js';
import { MAX_STEP_FILES, changeText, countParts, exceptionRows, factsView, itemKey, limitFiles, nearView, newnessNote, placeView } from '../state/exceptions-model.js';
import { singleKey } from '../state/keys.js';
import { buildRoute } from '../state/route.js';
import { sidecarReader } from '../state/sidecar.js';

const props = defineProps({ route: { type: Object, required: true }, entry: { type: Object, default: null }, source: { type: String, default: null }, adjacent: { type: Boolean, default: false } });
const shortcuts = inject('shortcuts', ref(true));
const collected = inject('collected', ref([]));
const report = computed(() => (props.entry?.status === 'ready' ? props.entry.report : null));
const model = computed(() => (report.value ? exceptionRows(report.value) : null));
const newness = computed(() => newnessNote(report.value?.delta));
const runHref = computed(() => buildRoute({ screen: 'report', reportId: props.route.reportId, view: 'overview' }, { adjacent: props.adjacent }) || '#');
const evidence = (item) => buildRoute(evidenceRoute(item, props.route.reportId), { adjacent: props.adjacent });

// The check in focus and its item in focus. The focus is not part of the hash (R10.44, rule 6).
const focusCheck = ref(null);
const focusPlace = ref(0);
const current = computed(() => Math.max(0, model.value?.rows.findIndex((row) => row.check === focusCheck.value) ?? 0));
const row = computed(() => model.value?.rows[current.value] ?? null);
const place = computed(() => row.value?.places[focusPlace.value] ?? row.value?.places[0] ?? null);
const list = ref(null);
const rowList = ref(null);
const panel = ref(null);
const select = (check) => {
	if (row.value?.check !== check) focusPlace.value = 0;
	focusCheck.value = check;
};
const placesOf = (item) => item.places.map((entry, index) => ({ ...placeView(report.value, item, entry), index, item: entry.item, href: evidence(entry.item) }));
const places = computed(() => (row.value ? placesOf(row.value) : []));
const toGroup = async (index) => {
	focusPlace.value = index;
	await nextTick();
	panel.value?.focus();
};

// R10.44 rule 8: the steps of a behavior check come from its sidecars, read once for a check when it comes into focus.
const steps = reactive(new Map());
async function loadSteps(check) {
	const at = model.value?.rows.find((item) => item.check === check);
	if (!at || !at.comparable || !hasSteps(check) || steps.has(check)) return;
	const from = report.value;
	steps.set(check, { status: 'loading' });
	let state;
	try {
		const result = await readSteps(at.cells, check, limitFiles(sidecarReader(props.source), MAX_STEP_FILES));
		state = { status: 'ready', unread: result.unread, facts: exceptionFacts(from, at.cells, result.values) };
	} catch {
		// The facts of the report stay on the page, and no step of a compared cell counts as read.
		state = { status: 'ready', unread: at.counts.failing + at.counts.matching };
	}
	if (report.value === from) steps.set(check, state);
}
const stepState = computed(() => (row.value ? steps.get(row.value.check) ?? null : null));
const facts = computed(() => (row.value?.comparable ? factsView(stepState.value?.facts ?? exceptionFacts(report.value, row.value.cells), row.value.counts, { stepsUnread: stepState.value?.unread ?? 0 }) : null));

// Rule 7: the near misses are read when a person opens their part.
const near = ref(null);
const nearOpen = ref(false);
async function loadNear() {
	if (!nearOpen.value || near.value || !report.value) return;
	const from = report.value;
	near.value = { status: 'loading' };
	const read = sidecarReader(props.source);
	// R10.81: nothing checked the a11y sidecars of an adjacent report.json, so the page asks for none.
	const bounded = (src, options) => (props.adjacent && options.kind === 'contrast' ? Promise.reject(new Error('not served')) : read(src, options));
	const result = await nearMisses(from, bounded);
	if (report.value === from) near.value = { status: 'ready', view: nearView(from, result, { served: !props.adjacent }) };
}
// Another read of the report drops what was read for the earlier one.
watch(report, () => { steps.clear(); near.value = null; }, { flush: 'sync' });
watch([report, nearOpen], loadNear);
watch([report, () => row.value?.check], ([, check]) => { if (check) loadSteps(check); }, { immediate: true });

const buttons = () => [...(list.value?.querySelectorAll('[data-exception]') ?? [])];
async function move(step) {
	const rows = model.value?.rows ?? [];
	if (!rows.length || !list.value) return;
	const inList = list.value.contains(document.activeElement);
	const index = inList ? Math.min(rows.length - 1, Math.max(0, current.value + step)) : current.value;
	select(rows[index].check);
	await rowList.value.reveal(index);
	buttons()[index]?.focus();
}
function onKey(event) {
	// A key inside a dialog (the key help) belongs to the dialog.
	if (!shortcuts.value || event.defaultPrevented || event.target?.closest?.('[role=dialog]')) return;
	const key = singleKey(event);
	if (key === 'j' || key === 'k') {
		event.preventDefault();
		move(key === 'j' ? 1 : -1);
	} else if (['1', '2', '3', '4'].includes(key) && (document.activeElement?.closest?.('[data-place]') || panel.value?.holds(document.activeElement))) {
		// R10.29: a key acts only on the item in focus: its row, or its decision group.
		if (panel.value?.key(key)) event.preventDefault();
	}
}
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<template>
	<section class="tk-finished tk-exceptions" data-screen="exceptions">
		<div v-if="!entry || entry.status === 'loading'" class="tk-state" aria-busy="true" data-state="loading">
			<span class="sr-only">Loading</span>
			<div v-for="n in 3" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</div>
		<div v-else-if="entry.status === 'error'" class="tk-state" data-state="error">
			<h1>The report cannot be read</h1>
			<p>{{ entry.error }}</p>
		</div>
		<div v-else class="tk-columns">
			<div class="tk-main-column">
				<h1>Exceptions</h1>
				<p class="tk-sentence" data-exceptions-sentence>
					<template v-if="model.rows.length"><span class="tk-count" data-status="unexplained">{{ model.rows.length }}</span> {{ model.rows.length === 1 ? 'check has' : 'checks have' }} an unexplained result.</template>
					<template v-else>This report has no unexplained exception.</template>
					{{ ' ' }}<span class="tk-count" data-status="incomplete" :data-zero="model.notMeasured === 0 ? 'true' : undefined">{{ model.notMeasured }}</span> {{ model.notMeasured === 1 ? 'result was' : 'results were' }} not measured. <a :href="runHref" class="tk-text-link" data-finished-run>{{ model.notMeasured ? 'Finished run lists them' : 'Open Finished run' }}</a>.
				</p>
				<!-- Rule 5: what the report says of the previous run, also without a row. -->
				<p v-if="newness.state === 'complete' && model.rows.length" class="tk-muted" data-newness="complete">New and changed come from the previous run: the result of the cell is new or changed, and the report does not say which check did it.</p>
				<p v-else-if="newness.state === 'incompatible'" class="tk-muted" data-newness="incompatible">What is new is not known: {{ newness.text }}</p>
				<p v-else-if="newness.state === 'none'" class="tk-muted" data-newness="none">What is new is not in this report. <code>after --delta</code> or <code>diff --since</code> adds the change against the previous run.</p>
				<template v-if="model.rows.length">
					<p class="tk-muted" data-order>Order: the narrowest first (the smallest part of the cells that fail or match), <template v-if="newness.state === 'complete'">then a check with a new result, then one with a changed result, </template>then the most failing cells, then screenshot, html, status and the order of the checks in the report. A check with nothing to compare comes after the others.</p>
					<div class="tk-position"><p class="tk-muted" role="status" data-position>{{ current + 1 }} of {{ model.rows.length }} {{ model.rows.length === 1 ? 'check' : 'checks' }} to decide<template v-if="shortcuts"> · keys j and k move between the checks, 1 to 4 act when the focus is on an item under Where it fails or in Decide</template></p><KeyHelp /></div>
					<div ref="list">
						<PartList ref="rowList" :items="model.rows" data-exceptions>
							<template #default="{ item }">
								<div class="tk-exception" :data-check="item.check">
									<h2><button type="button" class="tk-exception-button" :aria-expanded="item === row" data-exception @click="select(item.check)">{{ item.name }}</button></h2>
									<span v-if="item.name !== item.check" class="tk-record tk-muted">{{ item.check }}</span>
									<span class="tk-verdict" data-status="unexplained"><span class="tk-dot" aria-hidden="true"></span>unexplained</span>
									<p data-share>{{ item.sentence }}.</p>
									<p class="tk-muted" data-counts><CountParts :parts="countParts(item)" /></p>
									<p v-if="changeText(report.delta, item)" class="tk-muted" data-change>Against the previous run: {{ changeText(report.delta, item) }}</p>
									<div v-if="item === row" class="tk-exception-detail" data-detail>
										<h3>Where it fails</h3>
										<PartList :key="item.check" :items="places" data-places>
											<template #default="{ item: at }">
												<div class="tk-place" :data-place="itemKey(at.item)" :aria-current="at.index === focusPlace ? 'true' : undefined" role="group" :aria-label="`${at.item.title}, ${placeText(at.item)}`" @focusin="focusPlace = at.index">
													<span>{{ at.item.title }} · <span class="tk-record">{{ placeText(at.item) }}</span></span>
													<span class="tk-muted">{{ [at.findings, at.note].filter(Boolean).join(' · ') }}</span>
													<a v-if="at.href" :href="at.href" class="tk-text-link" data-open-evidence>Open evidence</a>
													<button type="button" class="tk-filter tk-button" :aria-label="`Decide, ${at.item.title}, ${placeText(at.item)}`" data-to-group @click="toGroup(at.index)">Decide</button>
													<p v-for="(message, i) in at.messages" :key="i" class="tk-muted" data-message>{{ message }}</p>
													<p v-if="at.more" class="tk-muted" data-more-messages>{{ at.more }}</p>
												</div>
											</template>
										</PartList>
										<p v-if="item.counts.explained" class="tk-muted" data-explained-cells><span class="tk-count" data-status="explained">{{ item.counts.explained }}</span> {{ item.counts.explained === 1 ? 'cell is' : 'cells are' }} explained. <a :href="runHref" class="tk-text-link">Finished run</a> lists their items: under Explained, or under To decide when the item also has an unexplained result.</p>

										<h3>What is different where it fails</h3>
										<template v-if="facts">
											<p class="tk-muted" data-correlation>{{ EXCEPTIONS_NOTE }}</p>
											<p v-if="stepState?.status === 'loading'" class="tk-muted" role="status" data-steps="loading">Reading the behavior steps.</p>
											<p v-else-if="stepState?.unread" class="tk-notice" role="status" data-steps="unread">The steps of {{ stepState.unread }} {{ stepState.unread === 1 ? 'cell' : 'cells' }} were not read, so these facts can differ from the answer of the query for this check.</p>
											<dl v-if="facts.facts.length" class="tk-facts" data-facts>
												<template v-for="fact in facts.facts" :key="fact.name">
													<dt :data-fact="fact.name">{{ fact.label }}</dt>
													<dd>
														<p v-for="(value, i) in fact.values" :key="i"><span :class="value.recorded ? 'tk-record' : 'tk-muted'">{{ value.text }}</span> <span class="tk-muted"><CountParts :parts="value.counts" /></span></p>
														<p v-if="fact.omitted" class="tk-muted">{{ fact.omitted }}</p>
													</dd>
												</template>
											</dl>
											<p v-else class="tk-muted" data-facts-none>No fact of the report differs between the failing and the matching cells.</p>
											<p v-if="facts.same" class="tk-muted" data-facts-same>The same in both groups: {{ facts.same }}.</p>
											<p v-if="facts.empty" class="tk-muted" data-facts-empty>No value in the compared cells, so nothing to say: {{ facts.empty }}.</p>
										</template>
										<p v-else class="tk-muted" data-nothing-to-compare>There is nothing to compare: the check needs a cell that fails and a cell that matches.</p>
									</div>
								</div>
							</template>
						</PartList>
					</div>
				</template>
				<p v-if="model.folded" class="tk-muted" data-folded><span class="tk-count" data-status="explained">{{ model.folded }}</span> {{ model.folded === 1 ? 'check has explained results and needs' : 'checks have explained results and need' }} no decision. <a :href="runHref">Finished run</a> lists their items: under Explained, or under To decide when the item also has an unexplained result.</p>

				<details class="tk-near" data-near @toggle="nearOpen = $event.target.open">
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
			<aside class="tk-context" aria-label="Decision" data-context>
				<DecidePanel v-if="place" :key="`${row.check} ${itemKey(place.item)}`" ref="panel" :report="report" :item="place.item" :note="places[focusPlace]?.others ?? null" :source="source" :report-id="route.reportId" :adjacent="adjacent" />
				<CollectedTray :entries="collected" />
			</aside>
		</div>
	</section>
</template>
