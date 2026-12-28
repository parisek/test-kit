<script setup>
// Finished run (R10.43, #576, step 1): the run sentence and the delta line, the items to decide (unexplained), the
// explained items, the scopes that were not measured, the folded lines of the other scopes, "fixed since" and
// "slower than usual" (R10.62).
// Keys j and k move between the items to decide (R10.29); keys 1 to 4 act on the card in focus (R10.40). The context
// column holds the decision group of the card in focus and Collected (DESIGN.md "Layout", R10.42). At the mobile width
// the group opens in a sheet instead (R10.45). Report data is untrusted: only text nodes,
// and links built by buildRoute.
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { changeWord, deltaLine, evidenceHref, fixedSince, placeText, runItems, runSentenceParts } from '../state/decide-model.js';
import { singleKey } from '../state/keys.js';
import { headerLine } from '../../../src/report/scope.js';
import { buildRoute } from '../state/route.js';
import KeyHelp from './KeyHelp.vue';
import DecisionGroup from './DecisionGroup.vue';
import DecisionSheet from './DecisionSheet.vue';
import CollectedTray from './CollectedTray.vue';
import CardThumb from './CardThumb.vue';
import ItemNotes from './ItemNotes.vue';
import RunDetails from './RunDetails.vue';
import { SIZE_TITLE, cardThumb, sizeSignal, standingNotes } from '../state/card-model.js';
import { blockedText, collectedText, decisionGroup, linesText } from '../state/commands.js';
import { copyText } from '../state/copy.js';
import { slowerSentence, slowerView } from '../state/slower-model.js';
import { clockTime } from '../state/time.js';
import { titleOf } from '../state/title.js';
import { layerLinks } from '../state/layer-model.js';

const props = defineProps({ route: { type: Object, required: true }, entry: { type: Object, default: null }, adjacent: { type: Boolean, default: false }, newest: { type: Boolean, default: false }, testsKnown: { type: Boolean, default: true }, index: { type: Object, default: null }, history: { type: Object, default: null }, source: { type: String, default: null }, embedded: { type: Boolean, default: false } });
// Run review shows the same parts under its own heading once the report of the run is listed (R10.24, R10.43).
const heading = computed(() => (props.embedded ? 'h2' : 'h1'));
const shortcuts = inject('shortcuts', ref(true));
// R10.42: Collected lives in the memory of the page (viewer state); a reload empties it.
const collected = inject('collected', ref([]));
// R10.10: the report came from the form of the state "No data", so no link opens it.
const opened = inject('opened', ref(false));
const collect = inject('collect', () => {});
const report = computed(() => (props.entry?.status === 'ready' ? props.entry.report : null));
const items = computed(() => (report.value ? runItems(report.value) : null));
// DESIGN.md "Color": each count of the run sentence uses its verdict color.
// The number of each count takes the Count style (DESIGN.md Typography).
const sentence = computed(() => (items.value ? runSentenceParts(items.value, { subject: Boolean(report.value.subject) }) : []).map((part) => {
	const [, number = null, rest = part.text] = /^(\d+)( .*)$/s.exec(part.text) ?? [];
	return { ...part, number, rest };
}));
const delta = computed(() => deltaLine(report.value?.delta, clockTime));
const fixed = computed(() => fixedSince(report.value?.delta));
// R10.62: the times against the median, from the history walk that Tests uses.
const slower = computed(() => slowerView({ index: props.index, history: props.history, reportId: props.route.reportId, report: report.value, adjacent: props.adjacent }));
// R10.60: next to an adjacent report.json there is no Tests screen, so its layers open from here.
const layers = computed(() => (props.adjacent && report.value ? layerLinks(report.value, { adjacent: true }) : []));
const slowerText = computed(() => slowerSentence(slower.value));
// DESIGN.md "Folded line": every list that hides results says how many. A result of an oracle target, of no class,
// or a match outside a matching cell is in no list and not in the count of cells, so it has its own count.
const foldedOther = computed(() => {
	const count = (n, word) => (n ? `${n} ${word} ${n === 1 ? 'result' : 'results'}` : null);
	const parts = [count(items.value?.matchOther, 'other match'), count(items.value?.oracle, 'oracle'), count(items.value?.unclassified, 'unclassified'),
		count(items.value?.matchIncomplete, 'complete')].map((part, i) => (part && i === 3 ? `${part} of cells that are not complete` : part)).filter(Boolean);
	return parts.length ? `${parts.join(' · ')} ${(items.value.matchOther + items.value.oracle + items.value.unclassified + items.value.matchIncomplete) === 1 ? 'is' : 'are'} not listed.` : null;
});
const title = computed(() => report.value?.meta?.title ?? 'Finished run');
// R10.21: the 1.x report header line (scope, noFixture, capture warnings) is the run sentence area of Finished run.
const scopeText = computed(() => (report.value ? headerLine(report.value) : null));
const sinceIso = computed(() => (typeof report.value?.delta?.since?.generated === 'string' ? report.value.delta.since.generated : undefined));
const targetTitle = (targetId) => titleOf(report.value?.entries?.find((target) => target.id === targetId)) || targetId;
const evidence = (item) => evidenceHref(item, props.route.reportId, { report: report.value, adjacent: props.adjacent });
const exceptions = computed(() => buildRoute({ screen: 'exceptions', reportId: props.route.reportId }, { adjacent: props.adjacent }));
const keyOf = (item) => `${item.targetId}\u0000${item.viewportId ?? ''}\u0000${item.artifact}`;

// R10.40, R10.41: the decision group of each item to decide, built from the report; the page URL gives the links.
const groups = computed(() => (items.value ? items.value.toDecide.map((item) => decisionGroup(report.value, item, {
	source: props.source, page: window.location.href, reportId: props.route.reportId, adjacent: props.adjacent, opened: opened.value,
})) : []));
// DESIGN.md "Decision card": the thumbnail of each card, next to its report.
const thumbs = computed(() => (items.value ? items.value.toDecide.map((item) => cardThumb(report.value, item, props.source)) : []));
// R9.15: an item that standing known differences explain has its own word.
const explainedWord = (item) => (standingNotes(report.value, item).all ? 'explained (standing)' : 'explained');
const open = ref({});
const status = ref({});
// An action copies its lines and adds them to Collected. An action with "…" opens the command box; a refused copy
// opens it too, so the person can select the text.
const act = async (index, action) => {
	if (!action) return;
	const item = items.value.toDecide[index];
	const from = report.value;
	// An empty status first: the same text again is then a change that a screen reader announces.
	status.value = { ...status.value, [index]: null };
	if (!action.lines.length) {
		await nextTick();
		if (report.value === from) status.value = { ...status.value, [index]: blockedText(action) };
		return;
	}
	collect({ kind: action.kind, label: action.label, item: `${item.title} · ${placeText(item)}`, lines: action.lines });
	const copied = await copyText(action.lines.join('\n'));
	// Another report came during the copy: the index names another item now.
	if (report.value !== from) return;
	// Without a box of its own, the action closes the box of an earlier one: the status and the box name one action.
	const box = document.activeElement?.closest?.('[data-command-box]');
	const group = box?.closest('[data-decision-group]');
	open.value = { ...open.value, [index]: action.opensBox || !copied ? action.id : null };
	// A key pressed inside the box that closes: the focus goes to the button of the action, never to the page.
	await nextTick();
	if (box && !box.isConnected) group?.querySelector(`[data-action="${action.id}"]`)?.focus();
	status.value = { ...status.value, [index]: copied
		? `Copied ${linesText(action.lines.length)}: ${action.label.replace('…', '')}. Collected: ${collectedText(collected.value)}.`
		: 'The browser refused the copy. Select the text in the box and copy it. It is in Collected too.' };
};
const copyBox = async (index, action) => {
	const from = report.value;
	status.value = { ...status.value, [index]: null };
	const copied = await copyText(action.lines.join('\n'));
	if (report.value !== from) return;
	status.value = { ...status.value, [index]: copied ? `Copied ${linesText(action.lines.length)}.` : 'The browser refused the copy. Select the text in the box and copy it.' };
};

// R10.29: the item in focus of the list to decide. j and k move the focus; the page says "1 of N to decide".
const current = ref(0);
// The cards in the order of the page. A ref per index loses its card when another report removes the card before it.
const list = ref(null);
const cards = () => [...(list.value?.querySelectorAll('[data-card]') ?? [])];
const decisions = ref(null);
const focusItem = computed(() => items.value?.toDecide[current.value] ?? null);
const move = async (step) => {
	const count = items.value?.toDecide.length ?? 0;
	if (!count) return;
	const inList = cards().some((card) => card.contains(document.activeElement));
	current.value = inList ? Math.min(count - 1, Math.max(0, current.value + step)) : current.value;
	await nextTick();
	cards()[current.value]?.focus();
};
const onKey = (event) => {
	// A key inside a dialog (the key help) belongs to the dialog.
	if (!shortcuts.value || event.defaultPrevented || event.target?.closest?.('[role=dialog]')) return;
	const key = singleKey(event);
	if (key === 'j' || key === 'k') {
		event.preventDefault();
		move(key === 'j' ? 1 : -1);
		return;
	}
	// Keys 1 to 4 act only on the card in focus (R10.29, DESIGN.md "Decision card").
	if (!['1', '2', '3', '4'].includes(key)) return;
	// The card in focus, or the decision group of the card in focus in the context column.
	let index = cards().findIndex((card) => card.contains(document.activeElement));
	if (index < 0 && decisions.value?.contains(document.activeElement)) index = current.value;
	if (index < 0) return;
	const id = groups.value[index]?.keys[key];
	const action = groups.value[index]?.groups.flatMap((g) => g.actions).find((a) => a.id === id);
	// The mobile width has no group in the context column: the sheet shows the command box, the copy status, and the note
	// that says why an action is absent.
	if (isMobile()) openSheet(index, { 1: 'ok', 2: 'not-ok' }[key] ?? 'unsure', cards()[index]);
	else if (!action) return;
	event.preventDefault();
	if (action) act(index, action);
};
const focused = (index) => { current.value = index; };
// The decision group sits after every card, so Tab alone reaches only the group of the last card. "Decide" on a card
// moves the focus to its group (PRODUCT.md: keyboard operation for every action, also with the shortcuts off).
const toGroup = async (index) => {
	current.value = index;
	await nextTick();
	decisions.value?.focus();
};
// R10.45: at the mobile width "OK…" and "Not OK…" of a card open its decision group in a sheet. The width is the one
// of the bottom bar in style.css (R10.22).
const MOBILE = '(max-width: 390px)';
const isMobile = () => window.matchMedia?.(MOBILE).matches === true;
const sheet = ref(null);
const openSheet = (index, part, returnTo) => {
	current.value = index;
	// The status of an earlier copy is not a new copy.
	status.value = { ...status.value, [index]: null };
	sheet.value = { index, part, returnTo };
};
// Run review can get another report of its run (R10.24). The boxes, the copy lines and the sheet belong to an item of the
// earlier report, so they close. The item in focus stays when the new report has it, and the page says what changed
// (docs/viewer-workflow.md, "Rules for every path").
const root = ref(null);
// Run review keeps the item in focus here while the run has no report, because this component is gone then. It also
// shows the notice, in a live region that is on the page before the text comes.
const memory = inject('runResult', {});
const changed = memory.notice ?? ref(null);
const itemNow = () => items.value?.toDecide[current.value] ?? null;
const snapshot = (sheetOpen) => ({ report: report.value, reportId: props.route.reportId, item: itemNow(), sheetOpen });
let shown = report.value ? snapshot(false) : null;
const replaced = (before) => {
	const { item } = before;
	const index = item ? items.value.toDecide.findIndex((other) => keyOf(other) === keyOf(item)) : -1;
	current.value = Math.max(0, index);
	changed.value = [before.reportId === props.route.reportId ? 'The page read the report of this run again.' : 'This run has another report now, and the page shows it.',
		item && index < 0 ? `${item.title} · ${placeText(item)} is not to decide in it.` : null,
		before.sheetOpen ? 'The decision sheet closed, because its commands named the earlier content.' : null].filter(Boolean).join(' ');
};
if (props.embedded && memory.shown && report.value) {
	replaced(memory.shown);
	shown = snapshot(false);
}
watch(current, () => { if (shown && report.value === shown.report) shown.item = itemNow(); }, { flush: 'sync' });
watch(report, async (now) => {
	if (shown?.report === now) return;
	const active = document.activeElement;
	const hadFocus = root.value?.contains(active);
	const inGroup = decisions.value?.contains(active);
	const item = shown?.item;
	const sheetClosed = sheet.value !== null;
	open.value = {};
	status.value = {};
	sheet.value = null;
	changed.value = null;
	if (shown) shown.sheetOpen ||= sheetClosed;
	if (now) {
		if (shown) replaced(shown);
		else if (memory.shown) replaced(memory.shown);
		shown = snapshot(false);
	}
	await nextTick();
	// The sheet gives the focus back itself when it has closed.
	if (sheetClosed || !hadFocus) return;
	// An action of the decision group never stays in focus for another item: Enter would copy the command of that item.
	if (inGroup && item && (!itemNow() || keyOf(itemNow()) !== keyOf(item))) return focusResult();
	if (root.value?.contains(document.activeElement)) return;
	// The part in focus moved or left: the same element, else the item in focus, else the result, never the page.
	if (root.value?.contains(active)) active.focus();
	if (!root.value?.contains(document.activeElement)) focusResult();
});
onBeforeUnmount(() => { if (shown) memory.shown = { ...shown, sheetOpen: shown.sheetOpen || sheet.value !== null }; });
const focusResult = () => (cards()[current.value] ?? root.value)?.focus();
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
</script>

<template>
	<section ref="root" class="tk-finished" :tabindex="embedded ? -1 : undefined" :data-screen="embedded ? undefined : 'report'" data-run-result>
		<div v-if="!entry || entry.status === 'loading'" class="tk-state" aria-busy="true" data-state="loading">
			<span class="sr-only">Loading</span>
			<div v-for="n in 3" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</div>
		<div v-else-if="entry.status === 'error'" class="tk-state" data-state="error">
			<component :is="heading">The report cannot be read</component>
			<p>{{ entry.error }}</p>
		</div>
		<template v-else-if="items">
			<div class="tk-columns">
			<div class="tk-main-column">
			<component :is="heading" class="tk-result-title">{{ title }}</component>
			<p class="tk-sentence" data-run-sentence><template v-for="(part, i) in sentence" :key="i">{{ i ? ' · ' : '' }}<span :class="part.status ? 'tk-count' : undefined" :data-status="part.status ?? undefined"><span v-if="part.number" class="tk-number">{{ part.number }}</span>{{ part.rest }}</span></template></p>
			<p v-if="scopeText" class="tk-muted" data-scope-line>{{ scopeText }}</p>
			<p v-if="delta" class="tk-muted" :title="sinceIso" data-delta>{{ delta }}</p>

			<!-- R10.44: the way to the Exceptions of this report, also with nothing to decide: that page lists the near misses. -->
			<p v-if="exceptions" class="tk-exceptions-link"><a :href="exceptions" class="tk-text-link" data-exceptions-link>Exceptions</a> <span class="tk-muted">by check: where each one fails, what is different there, and the near misses.</span></p>

			<h2 id="tk-to-decide">To decide</h2>
			<template v-if="items.toDecide.length">
				<div class="tk-position"><p class="tk-muted" role="status" data-position>{{ current + 1 }} of {{ items.toDecide.length }} to decide<template v-if="shortcuts"> · keys j and k, 1 to 4 on the card in focus</template></p><KeyHelp /></div>
				<ol ref="list" class="tk-cards" aria-labelledby="tk-to-decide" data-to-decide>
					<li v-for="(item, i) in items.toDecide" :key="keyOf(item)">
						<article class="tk-card" tabindex="0" :aria-current="i === current ? 'true' : undefined" :aria-label="`${item.title}, ${placeText(item)}, unexplained`" data-card @focusin="focused(i)">
							<CardThumb v-if="thumbs[i]" :thumb="thumbs[i]" />
							<h3>{{ item.title }}</h3>
							<p class="tk-record">{{ placeText(item) }}</p>
							<span class="tk-verdict" data-status="unexplained"><span class="tk-dot" aria-hidden="true"></span>unexplained</span>
							<p v-if="item.change || changeWord(report.delta, item)" class="tk-muted" data-change>{{ item.change }}<span v-if="sizeSignal(report, item)" :title="SIZE_TITLE" data-size-label> · size</span>{{ changeWord(report.delta, item) ? `${item.change ? ' · ' : ''}${changeWord(report.delta, item)}` : '' }}</p>
							<ItemNotes :report="report" :item="item" />
							<div class="tk-card-decide tk-mobile-only">
								<button type="button" class="tk-filter tk-button" aria-haspopup="dialog" :aria-label="`OK…, ${item.title}, ${placeText(item)}`" data-sheet-ok @click="openSheet(i, 'ok', $event.currentTarget)">OK…</button>
								<button type="button" class="tk-filter tk-button" aria-haspopup="dialog" :aria-label="`Not OK…, ${item.title}, ${placeText(item)}`" data-sheet-not-ok @click="openSheet(i, 'not-ok', $event.currentTarget)">Not OK…</button>
							</div>
							<a v-if="evidence(item)" class="tk-filter tk-button tk-primary" :href="evidence(item)" data-open-evidence><span class="tk-wide-only">Open evidence</span><span class="tk-mobile-only">Evidence</span></a>
							<button type="button" class="tk-filter tk-button tk-wide-only" :aria-label="`Decide, ${item.title}, ${placeText(item)}`" data-to-group @click="toGroup(i)">Decide</button>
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
						<span class="tk-verdict" data-status="explained"><span class="tk-dot" aria-hidden="true"></span>{{ explainedWord(item) }}</span>
						<span v-if="item.change" class="tk-muted">{{ item.change }}<span v-if="sizeSignal(report, item)" :title="SIZE_TITLE" data-size-label> · size</span></span>
						<a v-if="evidence(item)" :href="evidence(item)">Open evidence</a>
						<ItemNotes :report="report" :item="item" />
					</li>
				</ul>
			</template>

			<template v-if="items.notMeasured.length">
				<h2>Not measured</h2>
				<ul class="tk-list" data-not-measured>
					<li v-for="item in items.notMeasured" :key="keyOf(item)">
						<span>{{ item.title }} · <span class="tk-record">{{ placeText(item) }}</span></span>
						<span class="tk-incomplete">{{ item.word }}</span>
						<a v-if="evidence(item)" :href="evidence(item)">Open evidence</a>
						<ItemNotes :report="report" :item="item" />
					</li>
				</ul>
			</template>

			<!-- DESIGN.md "Folded line": a count with a link to where the results are. Tests shows the last finished run only. -->
			<p v-if="items.matchCells" class="tk-muted" data-folded>{{ items.matchCells }} match {{ items.matchCells === 1 ? 'cell is' : 'cells are' }} not listed.<template v-if="!adjacent && newest">{{ " " }}<a href="#tests" data-folded-tests>Open Tests</a> to see them by component.</template><template v-else-if="!adjacent && !testsKnown"></template><template v-else-if="!adjacent">{{ " " }}Tests shows the last finished run only; the viewport row of an item on its Evidence shows them.</template><template v-else>{{ " " }}This report has no Tests list; the viewport row of an item on its Evidence shows them.</template></p>
			<p v-if="foldedOther" class="tk-muted" data-folded-other>{{ foldedOther }}<template v-if="!adjacent && newest">{{ " " }}<a href="#tests">Open Tests</a> to see them by component.</template><template v-else>{{ " " }}The viewport row and the types of an item on its Evidence show them.</template></p>

			</div>
			<!-- DESIGN.md Layout: the context column (22rem at the right; under the main column below 1024px). -->
			<aside class="tk-context" aria-label="Run context" data-context>
				<section v-if="focusItem && groups[current]" ref="decisions" class="tk-decisions tk-wide-only" tabindex="-1" aria-labelledby="tk-decide-focus" data-decisions>
					<h2 id="tk-decide-focus">Decide</h2>
					<p class="tk-muted" data-decide-item>{{ focusItem.title }} · <span class="tk-record">{{ placeText(focusItem) }}</span></p>
					<DecisionGroup :key="current" :group="groups[current]" :open="open[current] ?? null" :status="status[current] ?? null" :shortcuts="shortcuts" @act="(a) => act(current, a)" @copy="(a) => copyBox(current, a)" />
				</section>
				<CollectedTray :entries="collected" />
			<template v-if="fixed.items.length || fixed.omitted">
				<h2>Fixed since</h2>
				<ul class="tk-list" data-fixed>
					<li v-for="item in fixed.items" :key="keyOf(item)">
						<span>{{ targetTitle(item.targetId) }} · <span class="tk-record">{{ placeText(item) }}</span></span>
						<span v-if="item.baselineChanged" class="tk-muted">the baseline changed: run A is new</span>
						<a v-if="evidence(item)" :href="evidence(item)" data-fixed-evidence>Open evidence</a>
					</li>
				</ul>
				<p v-if="fixed.omitted" class="tk-muted" data-fixed-omitted>The delta counts {{ fixed.omitted }} more fixed {{ fixed.omitted === 1 ? 'result' : 'results' }} that the report does not list.</p>
			</template>
				<!-- R10.43, DESIGN.md "Run sentence": "Fixed since" shows only for a complete delta (both runs compare). -->
				<p v-if="report.delta?.state === 'complete' && !fixed.items.length && !fixed.omitted" class="tk-muted" data-fixed-none>Fixed since: nothing.</p>
				<!-- R10.21: a part whose data the report does not hold says so, and names what adds it (R9.22). -->
				<template v-if="!report.delta">
					<h2>Fixed since</h2>
					<p class="tk-muted" data-no-delta>Not in this report. <code>after --delta</code> or <code>diff --since</code> adds the change against the previous run.</p>
				</template>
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
			</aside>
			</div>
			<DecisionSheet v-if="sheet && groups[sheet.index]" :key="sheet.index" :item="items.toDecide[sheet.index]" :place="placeText(items.toDecide[sheet.index])" :group="groups[sheet.index]" :part="sheet.part" :return-to="sheet.returnTo" :fallback="focusResult" :open="open[sheet.index] ?? null" :status="status[sheet.index] ?? null" @act="(a) => act(sheet.index, a)" @copy="(a) => copyBox(sheet.index, a)" @close="sheet = null" />
		</template>
	</section>
</template>
