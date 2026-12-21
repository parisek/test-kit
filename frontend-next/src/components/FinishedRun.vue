<script setup>
// Finished run (R10.43, #576, step 1): the run sentence and the delta line, the items to decide (unexplained), the
// explained items, the scopes that were not measured, the folded line of the matching scopes and "fixed since".
// Keys j and k move between the items to decide (R10.29). Report data is untrusted: only text nodes, and links
// built by buildRoute.
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { changeWord, deltaLine, fixedSince, placeText, runItems, runSentence } from '../state/decide-model.js';
import { singleKey } from '../state/keys.js';
import { headerLine } from '../../../src/report/scope.js';
import { buildRoute } from '../state/route.js';
import KeyHelp from './KeyHelp.vue';
import { clockTime } from '../state/time.js';

const props = defineProps({ route: { type: Object, required: true }, entry: { type: Object, default: null }, adjacent: { type: Boolean, default: false } });
const shortcuts = inject('shortcuts', ref(true));
const report = computed(() => (props.entry?.status === 'ready' ? props.entry.report : null));
const items = computed(() => (report.value ? runItems(report.value) : null));
const sentence = computed(() => (items.value ? runSentence(items.value) : ''));
const delta = computed(() => deltaLine(report.value?.delta, clockTime));
const fixed = computed(() => fixedSince(report.value?.delta));
const title = computed(() => report.value?.meta?.title ?? 'Finished run');
// R10.21: the 1.x report header line (scope, noFixture, capture warnings) is the run sentence area of Finished run.
const scopeText = computed(() => (report.value ? headerLine(report.value) : null));
const sinceIso = computed(() => (typeof report.value?.delta?.since?.generated === 'string' ? report.value.delta.since.generated : undefined));
const titleOf = (targetId) => report.value?.entries?.find((target) => target.id === targetId)?.title ?? targetId;
// "Open evidence": the evidence of the scope. A scope at target scope opens the item (its check list comes later).
const evidence = (item) => buildRoute({
	screen: 'evidence', reportId: props.route.reportId, targetId: item.targetId,
	viewportId: item.viewportId, artifact: item.viewportId ? item.artifact : null,
}, { adjacent: props.adjacent }) ?? null;
const keyOf = (item) => `${item.targetId}\u0000${item.viewportId ?? ''}\u0000${item.artifact}`;

// R10.29: the item in focus of the list to decide. j and k move the focus; the page says "1 of N to decide".
const current = ref(0);
const cards = ref([]);
const move = async (step) => {
	const count = items.value?.toDecide.length ?? 0;
	if (!count) return;
	const inList = cards.value.some((card) => card?.contains(document.activeElement));
	current.value = inList ? Math.min(count - 1, Math.max(0, current.value + step)) : current.value;
	await nextTick();
	cards.value[current.value]?.focus();
};
const onKey = (event) => {
	// A key inside a dialog (the key help) belongs to the dialog.
	if (!shortcuts.value || event.defaultPrevented || event.target?.closest?.('[role=dialog]')) return;
	const key = singleKey(event);
	if (key !== 'j' && key !== 'k') return;
	event.preventDefault();
	move(key === 'j' ? 1 : -1);
};
const focused = (index) => { current.value = index; };
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<template>
	<section class="tk-finished" data-screen="report">
		<div v-if="!entry || entry.status === 'loading'" class="tk-state" aria-busy="true" data-state="loading">
			<span class="sr-only">Loading</span>
			<div v-for="n in 3" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</div>
		<div v-else-if="entry.status === 'error'" class="tk-state" data-state="error">
			<h1>The report cannot be read</h1>
			<p>{{ entry.error }}</p>
		</div>
		<template v-else-if="items">
			<div class="tk-columns">
			<div class="tk-main-column">
			<h1>{{ title }}</h1>
			<p class="tk-sentence" data-run-sentence>{{ sentence }}</p>
			<p v-if="scopeText" class="tk-muted" data-scope-line>{{ scopeText }}</p>
			<p v-if="delta" class="tk-muted" :title="sinceIso" data-delta>{{ delta }}</p>

			<h2 id="tk-to-decide">To decide</h2>
			<template v-if="items.toDecide.length">
				<div class="tk-position"><p class="tk-muted" role="status" data-position>{{ current + 1 }} of {{ items.toDecide.length }} to decide<template v-if="shortcuts"> · keys j and k</template></p><KeyHelp /></div>
				<ol class="tk-cards" aria-labelledby="tk-to-decide" data-to-decide>
					<li v-for="(item, i) in items.toDecide" :key="keyOf(item)">
						<article :ref="(el) => { cards[i] = el; }" class="tk-card" tabindex="0" :aria-current="i === current ? 'true' : undefined" :aria-label="`${item.title}, ${placeText(item)}, unexplained`" data-card @focusin="focused(i)">
							<h3>{{ item.title }}</h3>
							<p class="tk-record">{{ placeText(item) }}</p>
							<span class="tk-verdict" data-status="unexplained"><span class="tk-dot" aria-hidden="true"></span>unexplained</span>
							<p v-if="item.change || changeWord(report.delta, item)" class="tk-muted" data-change>{{ [item.change, changeWord(report.delta, item)].filter(Boolean).join(' · ') }}</p>
							<a v-if="evidence(item)" class="tk-filter" :href="evidence(item)" data-open-evidence>Open evidence</a>
						</article>
					</li>
				</ol>
			</template>
			<p v-else class="tk-muted" data-none-to-decide>Nothing to decide: no scope of this report is unexplained.</p>

			<template v-if="items.explained.length">
				<h2>Explained</h2>
				<ul class="tk-list" data-explained>
					<li v-for="item in items.explained" :key="keyOf(item)">
						<span>{{ item.title }} · <span class="tk-record">{{ placeText(item) }}</span></span>
						<span class="tk-verdict" data-status="explained"><span class="tk-dot" aria-hidden="true"></span>explained</span>
						<span v-if="item.change" class="tk-muted">{{ item.change }}</span>
						<a v-if="evidence(item)" :href="evidence(item)">Open evidence</a>
					</li>
				</ul>
			</template>

			<template v-if="items.notMeasured.length">
				<h2>Not measured</h2>
				<ul class="tk-list" data-not-measured>
					<li v-for="item in items.notMeasured" :key="keyOf(item)">
						<span>{{ item.title }} · <span class="tk-record">{{ placeText(item) }}</span></span>
						<span class="tk-muted">{{ item.word }}</span>
						<a v-if="evidence(item)" :href="evidence(item)">Open evidence</a>
					</li>
				</ul>
			</template>

			<p v-if="items.matchCells" class="tk-muted" data-folded>{{ items.matchCells }} match {{ items.matchCells === 1 ? 'cell is' : 'cells are' }} not listed.{{ adjacent ? ' The Evidence of each item shows its cells.' : ' Tests will list them by component.' }}</p>


			<p class="tk-muted" data-later>Not built yet on this screen: the decision group of each item and Collected, the thumbnail and the cause of each card, slower than usual, Run details and Exceptions. They arrive in the next steps of the 2.0 viewer.</p>
			</div>
			<!-- DESIGN.md Layout: the context column (22rem at the right; under the main column below 1024px). -->
			<aside class="tk-context" aria-label="Run context" data-context>
			<template v-if="fixed.items.length || fixed.omitted">
				<h2>Fixed since</h2>
				<ul class="tk-list" data-fixed>
					<li v-for="item in fixed.items" :key="keyOf(item)">
						<span>{{ titleOf(item.targetId) }} · <span class="tk-record">{{ placeText(item) }}</span></span>
						<span v-if="item.baselineChanged" class="tk-muted">the baseline changed: run A is new</span>
					</li>
				</ul>
				<p v-if="fixed.omitted" class="tk-muted" data-fixed-omitted>The report lists {{ fixed.omitted }} more {{ fixed.omitted === 1 ? 'change' : 'changes' }} of the delta that it does not hold in full.</p>
			</template>
				<p v-if="!fixed.items.length && !fixed.omitted" class="tk-muted" data-fixed-none>{{ report.delta?.state === 'complete' ? 'Fixed since: nothing.' : 'Fixed since: no delta in this report.' }}</p>
			</aside>
			</div>
		</template>
	</section>
</template>
