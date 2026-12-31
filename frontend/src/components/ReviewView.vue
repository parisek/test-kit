<script setup>
// The review screen (R10.90, #703): the changes at the left, the evidence of the selected one at the right, the three
// decisions at the bottom, and "About this run". It uses the stock components of ./ui (R10.96). Report data is untrusted: only
// text nodes, and links built by buildRoute. The viewer stores nothing and runs nothing (R5.3, R11.5).
import { ArrowLeft, Check, ChevronDown, ChevronLeft, ChevronRight, Copy } from '@lucide/vue';
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { findingIsExplained } from '../../../src/report/classify.js';
import { layoutOmitted, reportChanges } from '../../../src/report/changes.js';
import { headerLine } from '../../../src/report/scope.js';
import { agentText, okCover } from '../state/agent-text.js';
import { copyText } from '../state/copy.js';
import { changeWord, comparesRuns, evidenceHref, placeText, runItems, runSentenceParts, typeLabel } from '../state/decide-model.js';
import { EVIDENCE_NOTICES } from '../state/evidence-model.js';
import { singleKey } from '../state/keys.js';
import { DECISIONS, changeOfFinding, changeText, decisionLabel, findingName, firstPlace, nextOpen, placeHref, placeKey, placeResult, placesOf, resultName, resultPlace, reviewPlace, sameRows, splitChanges, splitOptions, targetTitle, withoutSplit } from '../state/review-model.js';
import { buildRoute } from '../state/route.js';
import AboutRun from './AboutRun.vue';
import KeyHelp from './KeyHelp.vue';
import ReviewEvidence from './ReviewEvidence.vue';
import { Alert, AlertDescription } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Kbd } from './ui/kbd';

// `review` holds the decisions of this content of the report (state.reviews) and `picked` the result of the history entry.
// `embedded`: Run review shows the screen below its progress, and `ended` is false while its run still runs (R10.24).
const props = defineProps({
	route: { type: Object, required: true }, entry: { type: Object, default: null }, source: { type: String, default: null },
	adjacent: { type: Boolean, default: false }, review: { type: Object, default: null }, picked: { type: String, default: null },
	embedded: { type: Boolean, default: false }, ended: { type: Boolean, default: true },
	// The person decided on another content of this report, which is gone (R10.92).
	lost: { type: Boolean, default: false },
	index: { type: Object, default: null }, history: { type: Object, default: null }, cellHistory: { type: Object, default: null },
	newest: { type: Boolean, default: false }, testsKnown: { type: Boolean, default: true },
});
const emit = defineEmits(['open', 'review']);
const shortcuts = inject('shortcuts', ref(true));
// R10.10: the report came from the form of the state "No data", so no link opens it.
const opened = inject('opened', ref(false));

const report = computed(() => (props.entry?.status === 'ready' ? props.entry.report : null));
// Another content of the report builds the evidence and "About this run" again: an area number, a failed image or the near
// misses of the earlier content never stay on the page.
const contentNo = ref(0);
watch(report, async () => {
	const focus = document.activeElement;
	const inside = Boolean(root.value?.contains(focus));
	contentNo.value += 1;
	await nextTick();
	// The focus goes to the open change, not to the page, when its element went with the earlier content.
	if (inside && !focus.isConnected) focusOpen();
}, { flush: 'sync' });
const items = computed(() => (report.value ? runItems(report.value) : null));
const decisions = computed(() => props.review?.decisions ?? {});
const changes = computed(() => (report.value ? splitChanges(reportChanges(report.value, items.value), props.review?.splits ?? []) : []));
const rows = computed(() => changes.value.map((change) => ({ change, key: change.key, ...changeText(report.value, change), decision: decisions.value[change.key] ?? null })));
const left = computed(() => changes.value.filter((change) => !decisions.value[change.key]).length);
// An unexplained result without a finding to decide is in no change, so the screen names it (principle 1).
const loose = computed(() => (items.value?.toDecide ?? []).filter((item) => !item.findings.some((finding) => !findingIsExplained(report.value, finding))));
const omitted = computed(() => (report.value ? layoutOmitted(report.value) : []));

// Above the list (R10.90 item 1).
const title = computed(() => report.value?.meta?.title ?? 'Review');
const sentence = computed(() => (items.value ? runSentenceParts(items.value, { compared: comparesRuns(report.value) }) : []));
const scopeText = computed(() => (report.value ? headerLine(report.value) : null));
const heading = computed(() => (props.embedded ? 'h2' : 'h1'));

// The open place: the history entry, else the link (R10.94), else the first open change.
const linked = computed(() => {
	if (!report.value) return null;
	return resultPlace(report.value, items.value, props.picked) ?? (props.route.screen === 'evidence' ? reviewPlace(report.value, items.value, props.route) : null);
});
const place = computed(() => {
	if (linked.value) return linked.value;
	const change = left.value ? nextOpen(changes.value, decisions.value, -1) : null;
	return change ? firstPlace(report.value, placesOf(change)) : null;
});
const change = computed(() => (place.value ? changeOfFinding(changes.value, place.value.finding) : null));
const at = computed(() => rows.value.findIndex((row) => row.change === change.value));
const row = computed(() => rows.value[at.value] ?? null);
const places = computed(() => (change.value ? placesOf(change.value) : []));
const placeAt = computed(() => places.value.findIndex((each) => placeKey(each) === placeKey(place.value)));
const cover = computed(() => (change.value ? okCover(report.value, change.value) : null));
const parts = computed(() => (row.value ? row.value.parts.map((part) => ({ ...part, first: firstPlace(report.value, places.value.filter((each) => each.artifact === part.artifact)) })) : []));
// The places of the part in view. A long list uses the native select element (R10.98).
const cells = computed(() => places.value.filter((each) => each.artifact === place.value.artifact));
const manyTargets = computed(() => new Set(cells.value.map((each) => each.targetId)).size > 1);
const cellLabel = (each) => [manyTargets.value ? targetTitle(report.value, each.targetId) : null, each.viewportId ?? 'whole item'].filter(Boolean).join(' · ');
const cellAt = computed(() => cells.value.findIndex((each) => placeKey(each) === placeKey(place.value)));
const against = computed(() => (place.value ? changeWord(report.value.delta, place.value) : null));

// The base of the page: the list without an open place.
const base = computed(() => (props.embedded ? window.location.hash : buildRoute({ screen: 'report', reportId: props.route.reportId, view: 'overview' }, { adjacent: props.adjacent }) || '#'));
const linkOf = (each, mode = null) => placeHref(report.value, items.value, each, { reportId: props.route.reportId, adjacent: props.adjacent, mode });
// Inside Run review a step keeps the hash of the run, but the place still has its own link (R10.94).
const hrefOf = (each, mode = null) => (props.embedded ? null : linkOf(each, mode));
const linkMode = computed(() => (props.route.screen === 'evidence' && !props.embedded ? props.route.mode : null));
// R10.94: the link of the change is that of its first finding. It shows beside the link of the place when the two differ:
// the change can open at another place, or at a later finding of the first one.
const changeLink = computed(() => {
	const first = places.value.length ? linkOf(places.value[0]) : null;
	return first === null || first === linkOf(place.value) ? null : first;
});
const link = computed(() => (place.value ? linkOf(place.value, linkMode.value) : null));

const root = ref(null);
const title2 = ref(null);
const summaryTitle = ref(null);
const focusOpen = async () => {
	await nextTick();
	const target = title2.value ?? summaryTitle.value;
	target?.focus({ preventScroll: true });
	target?.scrollIntoView?.({ block: 'nearest' });
};
function open(each, { focus = false, mode = null } = {}) {
	emit('open', { hash: hrefOf(each, mode) ?? window.location.hash, key: placeResult(report.value, each), shown: null });
	if (focus) focusOpen();
}
const openChange = (each, options) => open(firstPlace(report.value, placesOf(each)), options);
const toList = async () => {
	const key = change.value?.key;
	emit('open', { hash: base.value, key: null, shown: null });
	await nextTick();
	[...(root.value?.querySelectorAll('[data-change]') ?? [])].find((button) => button.dataset.change === key)?.focus();
};
const step = (by) => {
	const next = rows.value[Math.min(rows.value.length - 1, Math.max(0, at.value + by))];
	if (next && next !== row.value) openChange(next.change, { focus: true });
	else if (next) focusOpen();
};

const act = (value) => emit('review', { report: report.value, ...value });
// R10.92: a decision marks the row, and the next open change opens.
async function decide(id) {
	const own = change.value;
	if (!own || (id === 'ok' && !cover.value.covered)) return;
	const taken = decisions.value[own.key] === id;
	const from = at.value;
	act({ act: 'decide', change: own.key, decision: id });
	if (taken) return;
	await nextTick();
	const next = nextOpen(changes.value, decisions.value, from);
	if (next) openChange(next, { focus: true });
	else {
		emit('open', { hash: base.value, key: null, shown: null });
		focusOpen();
	}
}
// A long list shows its first items and a button for all of them, so no item is out of reach.
const all = ref({ omitted: false, loose: false, options: null });
const optionsAll = computed(() => all.value.options === change.value?.key);
const options = computed(() => (change.value ? splitOptions(report.value, change.value) : []));
async function split({ by, value }) {
	const own = { key: change.value.key, by, value };
	act({ act: 'split', split: own });
	await nextTick();
	const made = changes.value.find((each) => each.split && each.from === own.key && each.split.by === by && each.split.value === value);
	if (made) openChange(made, { focus: true });
}
async function join() {
	const finding = place.value.finding;
	const { split } = change.value;
	const after = splitChanges(reportChanges(report.value, items.value), withoutSplit(props.review.splits, split));
	act({ act: 'join', split, keep: sameRows(changes.value, after) });
	await nextTick();
	const whole = changeOfFinding(changes.value, finding);
	if (whole) openChange(whole, { focus: true });
}

// The text for the agent (R10.93).
const text = computed(() => (report.value ? agentText(report.value, items.value, changes.value, decisions.value, { source: props.source, page: window.location.href, reportId: props.route.reportId, adjacent: props.adjacent, opened: opened.value }) : null));
const copyState = ref(null);
const showText = ref(false);
async function copy() {
	copyState.value = null;
	const value = text.value;
	const [own, of] = [report.value, props.review];
	const done = await copyText(value);
	// The person can decide while the browser copies: only the decisions of the copied text count as copied.
	if (done) act({ act: 'copied', report: own, of });
	else showText.value = true;
	if (text.value !== value) return;
	copyState.value = done ? 'Copied. Paste it to your agent.' : 'The browser refused the copy. Select the text and copy it.';
}
watch(text, () => { copyState.value = null; });
const uncopied = computed(() => Boolean(text.value) && !props.review?.copied);

// Another content of the report has no decision of the earlier one, and it can miss the open place: the page says so (R10.92).
const missing = computed(() => (report.value && !linked.value ? resultName(report.value, props.picked) : null));
const notice = computed(() => [props.lost ? 'The page shows another content of this report now. The decisions on the earlier content are gone.' : null,
	missing.value ? `The place that was open has no finding to decide now: ${missing.value}.` : null].filter(Boolean).join(' '));

const wide = () => window.matchMedia?.('(min-width: 1024px)')?.matches !== false;
const onKey = (event) => {
	if (!shortcuts.value || event.defaultPrevented || !report.value || event.target?.closest?.('[role=dialog]')) return;
	const key = singleKey(event);
	if (key === 'j' || key === 'k') {
		if (!rows.value.length) return;
		event.preventDefault();
		if (!change.value) openChange(rows.value[key === 'j' ? 0 : rows.value.length - 1].change, { focus: true });
		else step(key === 'j' ? 1 : -1);
		return;
	}
	const decision = DECISIONS.find((each) => each.key === key);
	// Below 1024px the list hides the evidence: a key then decides nothing that the person does not see.
	if (!decision || !change.value || (!linked.value && !wide())) return;
	// R10.29: a digit stays a shortcut on a button, but a key never acts on an item that is not in focus. The rows of the
	// lists and the results of "About this run" are such items.
	const on = event.target?.closest?.('[data-change], [data-loose], [data-about]');
	if (on && on.dataset.change !== change.value.key) return;
	event.preventDefault();
	decide(decision.id);
};
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));

const about = ref(false);
const aboutBox = ref(null);
const openAbout = async () => {
	about.value = true;
	await nextTick();
	aboutBox.value?.querySelector('button')?.focus();
	aboutBox.value?.scrollIntoView?.({ block: 'start' });
};
// "No change to decide" stands beside each count that is not a match (R10.90, principle 1).
const none = computed(() => !changes.value.length && !loose.value.length && props.ended);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const beside = computed(() => {
	const n = items.value;
	return [[n.notMeasured.length, 'not measured'], [n.explained.length, 'explained'], [n.oracle, 'judged by an oracle'], [n.unclassified, 'unclassified'],
		[Number.isSafeInteger(report.value.meta?.skipped) ? report.value.meta.skipped : 0, 'skipped']].filter(([count]) => count).map(([count, word]) => `${count} ${word}`);
});
const COLORS = { unexplained: 'text-(--verdict-unexplained)', explained: 'text-(--verdict-explained)', match: 'text-(--verdict-match)', incomplete: 'text-(--verdict-incomplete)' };
</script>

<template>
	<section ref="root" class="tk-review-screen text-sm" :data-screen="embedded ? undefined : 'review'" data-review>
		<div v-if="!entry || entry.status === 'loading'" class="tk-state" aria-busy="true" data-state="loading">
			<span class="sr-only">Loading</span>
			<div v-for="n in 3" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</div>
		<div v-else-if="entry.status === 'error'" class="tk-state" data-state="error">
			<component :is="heading" ref="title2" tabindex="-1">The report cannot be read</component>
			<p>{{ entry.error }}</p>
		</div>
		<template v-else>
			<Alert v-if="notice" class="mb-4" role="status" data-review-notice><AlertDescription><p>{{ notice }}</p></AlertDescription></Alert>
			<div class="grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)] lg:items-start">
				<div :class="['flex min-w-0 flex-col gap-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]', linked ? 'max-lg:hidden' : '']" data-list-step>
					<div class="flex flex-col gap-2 wrap-anywhere">
						<component :is="heading" class="text-lg font-semibold" data-review-title>{{ title }}</component>
						<p v-if="changes.length" class="text-2xl font-semibold tracking-tight" role="status" data-left>{{ left ? (left === changes.length ? `${left} to decide` : `${left} of ${changes.length} left to decide`) : 'All changes are decided' }}</p>
						<p v-else-if="none" class="text-base font-medium" data-none>No change to decide<template v-if="beside.length"> · {{ beside.join(' · ') }}</template></p>
						<p v-else-if="!ended" class="text-muted-foreground" data-not-ended>The run has not ended, so this list is not complete.</p>
						<p class="text-muted-foreground" data-run-sentence><template v-for="(part, i) in sentence" :key="i">{{ i ? ' · ' : '' }}<span :class="COLORS[part.status]">{{ part.text }}</span></template></p>
						<p v-if="scopeText" class="text-muted-foreground text-xs" data-scope-line>{{ scopeText }}</p>
						<ul v-if="omitted.length" :class="['text-muted-foreground text-xs', all.omitted ? 'max-h-40 overflow-y-auto' : '']" :tabindex="all.omitted ? 0 : undefined" aria-label="Design differences without a finding" data-omitted>
							<li v-for="cell in all.omitted ? omitted : omitted.slice(0, 5)" :key="`${cell.targetId} ${cell.viewportId}`">{{ plural(cell.count, 'more design difference has', 'more design differences have') }} no finding: {{ targetTitle(report, cell.targetId) }} · {{ cell.viewportId }}</li>
						</ul>
						<Button v-if="omitted.length > 5" variant="ghost" size="sm" type="button" class="-ml-3 self-start" :aria-expanded="all.omitted ? 'true' : 'false'" data-all="omitted" @click="all = { ...all, omitted: !all.omitted }">{{ all.omitted ? 'Show the first 5' : `Show all ${omitted.length} places` }}</Button>
						<div class="flex flex-wrap items-center gap-2">
							<Button variant="outline" size="sm" type="button" data-open-about @click="openAbout">About this run</Button>
							<KeyHelp />
						</div>
					</div>
					<ol v-if="rows.length" class="-mx-1 flex min-h-0 flex-col gap-1 overflow-y-auto p-1" aria-label="Changes" data-changes>
						<li v-for="each in rows" :key="each.key">
							<Button :variant="each === row ? 'secondary' : 'ghost'" type="button" class="h-auto w-full flex-col items-start gap-1 px-3 py-2 text-left whitespace-normal wrap-anywhere" :aria-current="each === row ? 'true' : undefined" :data-change="each.key" @click="openChange(each.change, { focus: true })">
								<span class="flex w-full items-start justify-between gap-2"><span class="line-clamp-3">{{ each.title }}</span><Badge v-if="each.decision" :variant="each.decision === 'fix' ? 'default' : 'outline'" data-decision-badge><Check aria-hidden="true" />{{ { ok: 'OK', fix: 'Fix', unsure: 'Not sure' }[each.decision] }}</Badge></span>
								<span class="text-muted-foreground text-xs font-normal">{{ each.where }}</span>
								<span class="text-muted-foreground text-xs font-normal">{{ each.parts.map((part) => part.text).join(', ') }}</span>
							</Button>
						</li>
					</ol>
					<ul v-if="loose.length" :class="['flex flex-col gap-1 wrap-anywhere', all.loose ? 'max-h-60 shrink-0 overflow-y-auto' : '']" data-loose>
						<li v-for="item in all.loose ? loose : loose.slice(0, 20)" :key="placeKey(item)">{{ item.title }} · {{ placeText(item) }}: unexplained, and the report names no finding. <a v-if="evidenceHref(item, route.reportId, { report, adjacent })" class="underline underline-offset-4" :href="evidenceHref(item, route.reportId, { report, adjacent })">Open evidence</a></li>
					</ul>
					<Button v-if="loose.length > 20" variant="ghost" size="sm" type="button" class="-ml-3 self-start" :aria-expanded="all.loose ? 'true' : 'false'" data-all="loose" @click="all = { ...all, loose: !all.loose }">{{ all.loose ? 'Show the first 20' : `Show all ${loose.length} results` }}</Button>
					<div v-if="text" class="flex flex-col gap-2 border-t pt-4" data-agent-bar>
						<Button :variant="left ? 'outline' : 'default'" type="button" data-copy-agent @click="copy"><Copy aria-hidden="true" />Copy for the agent</Button>
						<p class="text-muted-foreground text-xs" role="status" data-copy-status>{{ copyState ?? (uncopied ? 'The decisions are only in this page. Copy them before you close it.' : 'Copied.') }}</p>
					</div>
				</div>

				<article v-if="row" :class="['bg-card min-w-0 rounded-xl border', linked ? '' : 'max-lg:hidden']" :aria-label="row.title" data-evidence-step>
					<header class="flex flex-col gap-3 border-b p-4 wrap-anywhere lg:p-6">
						<div class="flex flex-wrap items-center gap-2">
							<Button variant="ghost" size="sm" type="button" class="lg:hidden" data-to-list @click="toList"><ArrowLeft aria-hidden="true" />All changes</Button>
							<span class="text-muted-foreground" role="status" data-position>{{ at + 1 }} of {{ rows.length }} to decide<span class="sr-only">: {{ row.title }}</span></span>
							<span class="ml-auto flex gap-1">
								<Button variant="outline" size="icon-sm" type="button" aria-label="Previous change" :disabled="at === 0" data-step="previous" @click="step(-1)"><ChevronLeft aria-hidden="true" /></Button>
								<Button variant="outline" size="icon-sm" type="button" aria-label="Next change" :disabled="at === rows.length - 1" data-step="next" @click="step(1)"><ChevronRight aria-hidden="true" /></Button>
							</span>
						</div>
						<component :is="embedded ? 'h3' : 'h2'" ref="title2" tabindex="-1" class="text-xl font-semibold outline-none" data-change-title>{{ row.title }}</component>
						<p class="text-muted-foreground">{{ [row.check, row.where].filter(Boolean).join(' · ') }}</p>
						<p v-if="row.properties" class="text-muted-foreground" data-properties>Properties: {{ row.properties }}</p>
						<p v-if="against" class="text-muted-foreground" data-against>Against the previous run: {{ against }}</p>
						<p v-for="word in linked?.notices ?? []" :key="word" class="text-muted-foreground" role="status" data-notice>{{ EVIDENCE_NOTICES[word] }}</p>
						<div v-if="parts.length > 1" class="flex flex-wrap gap-1" role="group" aria-label="Parts of this change" data-parts>
							<Button v-for="part in parts" :key="part.artifact" size="sm" type="button" class="h-auto min-h-8 max-w-full shrink py-1 text-left whitespace-normal wrap-anywhere" :variant="part.artifact === place.artifact ? 'secondary' : 'ghost'" :aria-pressed="part.artifact === place.artifact ? 'true' : 'false'" :data-part="part.artifact" @click="open(part.first)">{{ part.label }} <span class="text-muted-foreground font-normal">{{ part.count }}</span></Button>
						</div>
						<div v-if="cells.length > 1" class="flex flex-wrap items-center gap-1" role="group" aria-label="Places of this part" data-cells>
							<template v-if="cells.length <= 6">
								<Button v-for="each in cells" :key="placeKey(each)" size="sm" type="button" class="h-auto min-h-8 max-w-full shrink py-1 text-left whitespace-normal wrap-anywhere" :variant="placeKey(each) === placeKey(place) ? 'secondary' : 'ghost'" :aria-pressed="placeKey(each) === placeKey(place) ? 'true' : 'false'" :data-cell="each.viewportId ?? ''" @click="open(each)">{{ cellLabel(each) }}</Button>
							</template>
							<select v-else class="border-input bg-background h-8 max-w-full rounded-md border px-2 shadow-xs" aria-label="Place" data-cell-select @change="open(cells[Number($event.target.value)])">
								<option v-for="(each, i) in cells" :key="placeKey(each)" :value="i" :selected="i === cellAt">{{ cellLabel(each) }}</option>
							</select>
						</div>
						<p v-if="places.length > 1" class="text-muted-foreground text-xs" data-places>Place {{ placeAt + 1 }} of {{ places.length }} in this change.</p>
					</header>
					<div class="p-4 lg:p-6">
						<ReviewEvidence :key="`${contentNo} ${placeKey(place)}`" :report="report" :items="items" :change="change" :place="place" :source="source" :report-id="route.reportId" :adjacent="adjacent" :history="cellHistory" :index="index" :mode="linkMode" :href-of="(mode) => hrefOf(place, mode)" :link="link" :change-link="changeLink" @mode="(mode) => open(place, { mode })" />
						<Collapsible v-if="options.length || change.split" class="mt-6" data-split>
							<CollapsibleTrigger as-child><Button variant="ghost" size="sm" type="button" class="-ml-3">Decide a part of it alone<ChevronDown aria-hidden="true" /></Button></CollapsibleTrigger>
							<CollapsibleContent class="flex flex-col items-start gap-2 pt-2">
								<p class="text-muted-foreground">The part gets a row of its own in the list.</p>
								<div class="flex flex-wrap gap-2"><Button v-for="(option, i) in optionsAll ? options : options.slice(0, 50)" :key="i" size="sm" variant="outline" type="button" class="h-auto min-h-8 max-w-full shrink py-1 text-left whitespace-normal wrap-anywhere" :data-split-by="option.by" @click="split(option)">{{ option.label }} <span class="text-muted-foreground font-normal">{{ option.count }}</span></Button></div>
								<Button v-if="options.length > 50" variant="ghost" size="sm" type="button" class="-ml-3 self-start" :aria-expanded="optionsAll ? 'true' : 'false'" data-all="options" @click="all = { ...all, options: optionsAll ? null : change.key }">{{ optionsAll ? 'Show the first 50' : `Show all ${options.length} parts` }}</Button>
								<Button v-if="change.split" size="sm" variant="outline" type="button" data-join @click="join">Put it back into its change</Button>
							</CollapsibleContent>
						</Collapsible>
					</div>
					<footer class="bg-card sticky bottom-0 z-[5] max-[390.02px]:bottom-[calc(2.75rem+env(safe-area-inset-bottom))] flex flex-col gap-2 rounded-b-xl border-t p-4 wrap-anywhere lg:px-6" data-decision-bar>
						<div class="grid grid-cols-3 gap-2 sm:flex" role="group" :aria-label="`Decision on ${row.title}`">
							<template v-for="each in DECISIONS" :key="each.id">
								<Button v-if="each.id !== 'ok' || cover.covered" type="button" :variant="row.decision === each.id ? 'default' : 'outline'" class="h-11 whitespace-normal max-sm:px-2 sm:h-9" :aria-pressed="row.decision === each.id ? 'true' : 'false'" :aria-keyshortcuts="shortcuts ? each.key : undefined" :data-decide="each.id" @click="decide(each.id)">{{ each.label }}<Kbd v-if="shortcuts" class="max-sm:hidden" aria-hidden="true">{{ each.key }}</Kbd></Button>
							</template>
						</div>
						<p v-if="!cover.covered" class="text-muted-foreground text-xs" data-no-ok>“{{ decisionLabel('ok') }}” is not possible here: {{ cover.others.map((other) => other.text).join('; ') }}.</p>
						<div v-else-if="cover.others.length" class="text-muted-foreground max-h-24 overflow-y-auto text-xs" tabindex="0" role="region" :aria-label="`What “${decisionLabel('ok')}” covers`" data-some-ok>
							<p>“{{ decisionLabel('ok') }}” covers {{ cover.covered }} of {{ cover.total }} findings.</p>
							<template v-for="other in cover.others" :key="other.text">
								<p>{{ plural(other.count, 'stays', 'stay') }} open: {{ other.text }}.</p>
								<ul class="list-disc pl-4"><li v-for="(finding, i) in other.findings" :key="i" data-stays-open>{{ findingName(report, finding, change) }}</li></ul>
							</template>
						</div>
						<p v-else class="text-muted-foreground text-xs" data-covers>The decision covers {{ plural(cover.total, 'finding') }}.</p>
					</footer>
				</article>
				<article v-else-if="text" class="bg-card flex min-w-0 flex-col gap-4 rounded-xl border p-4 lg:p-6" data-summary>
					<component :is="embedded ? 'h3' : 'h2'" ref="summaryTitle" tabindex="-1" class="text-xl font-semibold outline-none">All changes are decided</component>
					<p>Copy the text and paste it to your agent. The decisions are only in this page: nothing is stored or run.</p>
					<pre class="bg-muted max-h-[60dvh] overflow-auto rounded-md p-4 font-mono text-xs whitespace-pre-wrap wrap-anywhere" tabindex="0" role="region" aria-label="Text for the agent" data-agent-text>{{ text }}</pre>
				</article>
			</div>
			<pre v-if="showText && row && text" class="bg-muted mt-4 max-h-[60dvh] overflow-auto rounded-md p-4 font-mono text-xs whitespace-pre-wrap wrap-anywhere" tabindex="0" role="region" aria-label="Text for the agent" data-agent-text>{{ text }}</pre>
			<div ref="aboutBox" class="mt-6" data-about>
				<Collapsible v-model:open="about">
					<CollapsibleTrigger as-child><Button variant="outline" type="button" class="w-full justify-between">About this run<ChevronDown aria-hidden="true" /></Button></CollapsibleTrigger>
					<CollapsibleContent class="pt-4"><AboutRun :key="contentNo" :report="report" :items="items" :source="source" :report-id="route.reportId" :adjacent="adjacent" :index="index" :history="history" :newest="newest" :tests-known="testsKnown" /></CollapsibleContent>
				</Collapsible>
			</div>
		</template>
	</section>
</template>
