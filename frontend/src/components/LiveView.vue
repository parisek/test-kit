<script setup>
// R10.70: the Live page of R10.17 in the 2.0 viewer, unchanged: one target of the config on two sides at one
// viewport, as live pages. It shows no class, no verdict and no count of a class (R10.71): a live look is not
// evidence (V3). R10.76: the `src` of a frame is the only URL attribute that leaves the page origin, and the page
// accepts only the ready and scroll messages of the scroll script, from the origin and the window of its frame.
import { computed, inject, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import {
	HEIGHTS, LAYOUTS, SYNCS, ZOOMS, buildLiveHash, isLiveHash, frameHeight, frameSource, measureCommand, parseLiveHash, readLiveIndex, resolveLive, scaleFactor, SYNC_TOLERANCE, syncSettle, syncStep, targetsFor, validRatio,
} from '../state/live-link.js';
import { singleKey } from '../state/keys.js';
import KeyHelp from './KeyHelp.vue';
import { comparisonGaps, comparisonLine, comparisonOf, componentsPanel } from '../state/live-model.js';
import { localTime } from '../state/time.js';
import { Button } from './ui/button';
import { Kbd } from './ui/kbd';
import { Alert, AlertDescription } from './ui/alert';

// R10.73: the history walk of R10.60 (`{ status, history }`) or the adjacent report.json (already adapted).
// `loading` is true while the data source or the history walk is still read: the page then states nothing about a
// comparison (R10.27 loading, R10.21).
const props = defineProps({ history: { type: Object, default: null }, adjacentReport: { type: Object, default: null }, adjacent: { type: Boolean, default: false }, loading: { type: Boolean, default: false }, sidebar: { type: Boolean, default: true } });
// R10.7: the address holds the state of this page. Each change goes to the App, which writes the history entry and dispatches
// the action `hash`, so the state of the viewer and the address never differ. `choice` is the resolved copy of the address.
// `usable`: /live.json lists sides, so the page shows a comparison and needs its reports (R10.60, R10.73).
const emit = defineEmits(['navigate', 'usable', 'sidebar']);
// The key help turns the single-key shortcuts off (PRODUCT.md, WCAG 2.1.4). Without a provider they are on.
const shortcuts = inject('shortcuts', ref(true));
const index = ref(null);
const failed = ref(false);
const unusable = ref(false);
const choice = reactive({ targetId: null, sideA: null, sideB: null, viewportId: null, layout: 'swap', zoom: 'fit', show: 'a', sync: 'on', height: 'viewport' });
const notice = ref(null);
const stage = ref(null);
const stageWidth = ref(0);
const windowHeight = ref(typeof window === 'undefined' ? 0 : window.innerHeight);
// Function refs: a ref object inside v-for would collect an array.
const frames = { a: null, b: null };
const setFrame = (side) => (element) => { frames[side] = element; };
const ratio = reactive({ a: 0, b: 0 });
// `started`: the page of the next load sent its first message. `loads`: the number of the last load of a side.
const started = { a: false, b: false };
const loads = { a: 0, b: 0 };
const blocked = reactive({ a: false, b: false });
// R10.74: Retry loads the frame of a side again with the same `src` (a new key makes a new frame).
const retries = reactive({ a: 0, b: 0 });
const ANSWER_MS = 10000;
// A page that still loads can miss a scroll message, or be too short for it. So its ratio waits here for the answer to the load.
const loading = { a: true, b: true };
const pending = { a: null, b: null };
const copied = ref('');
// R10.72: the `[` key and the toggle show or hide the components panel. The choice is a view setting of the store.
const panelToggle = ref(null);
const panelBox = ref(null);
function togglePanel() {
	// A panel that hides with the focus inside it gives the focus to its toggle.
	if (props.sidebar && panelBox.value?.contains(document.activeElement)) panelToggle.value?.$el.focus();
	emit('sidebar');
}
const comparison = computed(() => comparisonOf({ adjacentReport: props.adjacent ? props.adjacentReport : null, history: props.history?.status === 'ready' ? props.history.history : [] }, choice.targetId, choice.viewportId));
// The comparison of the last walk stays while a new report is read. Without one, the page says that it reads (R10.27).
const historyLoading = computed(() => props.loading && !comparison.value);
const line = computed(() => comparisonLine(comparison.value, { adjacent: props.adjacent }));
const gaps = computed(() => (props.adjacent || historyLoading.value ? null : comparisonGaps(props.history, comparison.value)));
const panel = computed(() => componentsPanel(comparison.value, [{ label: 'Side A', id: choice.sideA }, { label: 'Side B', id: choice.sideB }]));
const timers = {};
let observer = null;
// #468: the frame that the viewer scrolled and the ratio it sent, so its echo does not scroll back.
let guard = { a: null, b: null };

const sideA = computed(() => index.value?.sides.find((side) => side.id === choice.sideA) ?? null);
const sideB = computed(() => index.value?.sides.find((side) => side.id === choice.sideB) ?? null);
const viewport = computed(() => index.value?.viewports.find((entry) => entry.id === choice.viewportId) ?? null);
const targets = computed(() => (index.value ? targetsFor(index.value, choice.sideA, choice.sideB) : []));
const sources = computed(() => ({
	a: index.value ? frameSource(index.value, choice.sideA, choice.targetId) : null,
	b: index.value ? frameSource(index.value, choice.sideB, choice.targetId) : null,
}));
const origins = computed(() => ({ a: sideA.value?.origin ?? null, b: sideB.value?.origin ?? null }));
// R10.17 item 3: side by side, both frames use one factor.
const pane = computed(() => (choice.layout === 'side-by-side' ? Math.max(0, (stageWidth.value - 16) / 2) : stageWidth.value));
const factor = computed(() => (viewport.value ? scaleFactor(choice.zoom, pane.value, viewport.value.width) : 1));
const percent = computed(() => Math.round(factor.value * 100));
const command = computed(() => measureCommand(choice));
const syncing = computed(() => choice.layout === 'side-by-side' && choice.sync === 'on');
// R10.17 item 3 (#469): `window` makes the frame as tall as the window allows at this scale.
const height = computed(() => (viewport.value ? frameHeight(choice.height, viewport.value.height, windowHeight.value, factor.value) : 0));
const frameStyle = computed(() => (viewport.value ? { width: `${viewport.value.width}px`, height: `${height.value}px`, transform: `scale(${factor.value})` } : {}));
// The width rounds down: two boxes side by side at "fit" never pass the stage (R10.17 item 3).
const boxStyle = computed(() => (viewport.value ? { width: `${Math.floor(viewport.value.width * factor.value)}px`, height: `${Math.round(height.value * factor.value)}px` } : {}));

function readHash() {
	if (!index.value?.usable) return;
	const resolved = resolveLive(parseLiveHash(location.hash), index.value);
	notice.value = resolved.notice;
	for (const key of Object.keys(choice)) choice[key] = resolved[key];
}
// R10.17 item 5: a change adds one history entry. A swap replaces the current entry.
function write({ replace = false } = {}) {
	const hash = buildLiveHash(choice);
	if (location.hash === hash) return;
	emit('navigate', hash, { replace });
}
function change(key, value) {
	choice[key] = value;
	if (key === 'sideA' && choice.sideB === value) choice.sideB = index.value.sides.find((side) => side.id !== value)?.id ?? null;
	if (key === 'sideB' && choice.sideA === value) choice.sideA = index.value.sides.find((side) => side.id !== value)?.id ?? null;
	const before = choice.targetId;
	if (!targets.value.some((target) => target.id === before)) choice.targetId = targets.value[0]?.id ?? null;
	// The page never changes the item without a word (docs/viewer-workflow.md).
	const lost = before !== null && choice.targetId !== before && key !== 'targetId';
	notice.value = !lost ? null : `The target “${before}” has no path on both picked sides.${choice.targetId === null ? '' : ` The first target that has one shows instead: “${choice.targetId}”.`}`;
	write();
}
function post(side, message) {
	const win = frames[side]?.contentWindow;
	if (win && origins.value[side]) win.postMessage(message, origins.value[side]);
}
function carry(side, value) {
	pending[side] = loading[side] ? value : null;
	post(side, { type: 'test-kit/live-scroll-to', ratio: value });
}
// The page of a side is there: it takes the ratio that waits. With sync on, the guard keeps its echo from the other frame.
function deliver(side) {
	loading[side] = false;
	const value = pending[side];
	pending[side] = null;
	if (value === null) return;
	if (syncing.value) {
		guard = syncStep({ a: null, b: null }, side === 'a' ? 'b' : 'a', value, performance.now(), ratio).guard;
		scheduleSettle();
	}
	post(side, { type: 'test-kit/live-scroll-to', ratio: value });
}
// The scroll position carries over as a ratio of the page height (R10.17 item 2).
function swap() {
	// Without a usable /live.json there is no view to swap, and the hash stays as it came (V2).
	if (!index.value?.usable || choice.layout !== 'swap') return;
	const from = choice.show;
	const to = from === 'a' ? 'b' : 'a';
	// After Retry the focus is on the pane: it goes to the pane that takes its place.
	const held = document.activeElement?.matches?.('.tk-live-pane');
	choice.show = to;
	if (held) nextTick(() => stage.value?.querySelector('.tk-live-pane:not([hidden])')?.focus());
	// A side that still waits for its ratio hands on that one, not the top of its page.
	carry(to, pending[from] ?? ratio[from]);
	write({ replace: true });
}
// R10.18 item 6: accept a message only from the origin and the window of that frame.
function onMessage(event) {
	for (const side of ['a', 'b']) {
		if (!origins.value[side] || event.origin !== origins.value[side] || event.source !== frames[side]?.contentWindow) continue;
		const data = event.data;
		// A new page stands at its top: a swap must not send the position of the page before it.
		if (data?.type === 'test-kit/live-ready') answered(side, data.load);
		if (data?.type === 'test-kit/live-scroll' && validRatio(data.ratio)) {
			ratio[side] = data.ratio;
			// The person scrolled this page while it loads: the ratio that waits is out of date.
			if (pending[side] !== null && Math.abs(data.ratio - pending[side]) > SYNC_TOLERANCE) pending[side] = null;
			// R10.17 item 2 (#468): side by side with sync on, the other frame follows by ratio.
			if (syncing.value) {
				const step = syncStep(guard, side, data.ratio, performance.now(), ratio);
				guard = step.guard;
				if (step.post) carry(step.post.side, step.post.ratio);
				scheduleSettle();
			}
		}
		return;
	}
}
// #468: when a guard ends, a frame that the person scrolled during the guard is followed once.
function scheduleSettle() {
	clearTimeout(timers.settle);
	const ends = ['a', 'b'].map((side) => guard[side]?.until).filter(Number.isFinite);
	if (!ends.length) return;
	timers.settle = setTimeout(() => {
		if (!syncing.value) return;
		const step = syncSettle(guard, ratio, performance.now());
		guard = step.guard;
		if (step.post) carry(step.post.side, step.post.ratio);
		scheduleSettle();
	}, Math.max(0, Math.min(...ends) - performance.now()) + 1);
}
// A page whose policy blocks the scroll script never says it is ready.
// R10.74: a side whose frame fired `load` and gave no answer to that load within 10 seconds shows "Side did not answer".
// A later answer removes the state.
function retry(side, event) {
	// The state and its button go away, so the focus moves to the pane that loads again (PRODUCT.md, Accessibility).
	event.currentTarget.closest('figure')?.focus();
	clearTimeout(timers[side]);
	started[side] = false;
	blocked[side] = false;
	loading[side] = true;
	ratio[side] = 0;
	retries[side] += 1;
}
// Each load asks its page with a number, and the answer carries that number (R10.18 item 6). So an answer of the page
// before it never counts, and a page that answered never shows the state. The first message of a page has no number: a
// page that starts takes the place of the page before it, so the wait and the state of that page end.
function answered(side, load) {
	if (load !== undefined && load !== loads[side]) return;
	if (load === undefined) { ratio[side] = 0; started[side] = true; }
	clearTimeout(timers[side]);
	// The state goes away with its button: a focus inside it moves to the pane, not to the page (PRODUCT.md, Accessibility).
	const state = stage.value?.querySelector(`[data-live-unreachable="${side}"]`);
	if (state?.contains(document.activeElement)) state.closest('figure').focus();
	blocked[side] = false;
	if (load === undefined) { loading[side] = true; return; }
	// The page has loaded and has its listener: it takes the ratio that waits (R10.17 item 2). Its first message can come
	// just after its load. It then stands for this page, not for the next one.
	started[side] = false;
	deliver(side);
}
function loaded(side) {
	clearTimeout(timers[side]);
	// A page without the script tells only by its load that it stands at its top.
	if (!started[side]) ratio[side] = 0;
	started[side] = false;
	loads[side] += 1;
	timers[side] = setTimeout(() => { blocked[side] = true; }, ANSWER_MS);
	post(side, { type: 'test-kit/live-load', load: loads[side] });
}
// R10.17 item 2: the space bar swaps only outside a form control, a link and a frame.
function onKey(event) {
	if (!shortcuts.value || event.defaultPrevented || event.target?.closest?.('[role=dialog]')) return;
	// R10.72, R10.29: `[` shows or hides the panel, outside a form control and a frame.
	if (index.value?.usable && singleKey(event) === '[') {
		event.preventDefault();
		togglePanel();
		return;
	}
	if (!index.value?.usable || event.key !== ' ' || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || choice.layout !== 'swap') return;
	if (event.target?.closest?.('input, textarea, select, button, a, iframe, [contenteditable]:not([contenteditable="false"])')) return;
	event.preventDefault();
	// A held key swaps once, as the shared key rule says (keys.js).
	if (!event.repeat) swap();
}
// The text "Copied." is about the command that was copied.
watch(command, () => { copied.value = ''; });
async function copy() {
	try {
		await navigator.clipboard.writeText(command.value);
		copied.value = 'Copied.';
	} catch {
		copied.value = 'Copy is not available. Select the text and copy it.';
	}
}
// A side whose frame stays (same src and viewport) keeps its state: only a new frame starts again (R10.74).
for (const side of ['a', 'b']) {
	watch(() => `${sources.value[side]} ${choice.viewportId}`, () => {
		clearTimeout(timers[side]);
		started[side] = false; blocked[side] = false; ratio[side] = 0;
		loading[side] = true; pending[side] = null;
	});
}
watch(() => [choice.targetId, choice.sideA, choice.sideB, choice.viewportId], () => {
	guard = { a: null, b: null };
	clearTimeout(timers.settle);
});
watch(() => [choice.layout, choice.sync], () => {
	guard = { a: null, b: null };
	pending.a = null; pending.b = null;
	clearTimeout(timers.settle);
});
// A Live hash that arrives by a link (the header path "Live", or a link with an unknown part) is written back in its
// resolved form, so the address names the view shown (V2).
// A hash navigation fires popstate and then hashchange: the second event finds the hash that the page wrote and keeps
// the view and its notice.
// A hash of another screen is left alone: the App leaves the Live page on its hashchange (R10.26).
const onHash = () => {
	// Without a usable /live.json (proxy off, still loading, unusable) the link stays as it came (V2).
	if (!isLiveHash(location.hash) || !index.value?.usable) return;
	if (location.hash === buildLiveHash(choice)) return;
	readHash();
	write({ replace: true });
};
const onResize = () => { windowHeight.value = window.innerHeight; };
let left = false;
onMounted(async () => {
	window.addEventListener('message', onMessage);
	window.addEventListener('hashchange', onHash);
	window.addEventListener('popstate', onHash);
	window.addEventListener('resize', onResize);
	document.addEventListener('keydown', onKey);
	try {
		const response = await fetch(new URL('live.json', location.href), { credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
		if (!response.ok || !/^application\/json\b/.test(response.headers.get('content-type') ?? '')) throw new Error('no live.json');
		const read = readLiveIndex(await response.json(), { viewerOrigin: location.origin });
		// The person can leave the page before the answer: the address then names another screen (R10.26, V2).
		if (left || !isLiveHash(location.hash)) return;
		index.value = read;
		if (read?.usable) emit('usable');
		if (!index.value) throw new Error('no live.json');
		// Without two usable sides the link stays as it came: a reload after a correct start still opens its view (V2).
		if (!index.value.usable) unusable.value = true;
		else { readHash(); write({ replace: true }); }
	} catch {
		failed.value = true;
	}
	if (left) return;
	await nextTick();
	if (stage.value && typeof ResizeObserver === 'function') {
		observer = new ResizeObserver(([entry]) => { stageWidth.value = entry.contentRect.width; });
		observer.observe(stage.value);
	}
});
onUnmounted(() => {
	left = true;
	window.removeEventListener('message', onMessage);
	window.removeEventListener('hashchange', onHash);
	window.removeEventListener('popstate', onHash);
	window.removeEventListener('resize', onResize);
	document.removeEventListener('keydown', onKey);
	observer?.disconnect();
	for (const timer of Object.values(timers)) clearTimeout(timer);
});
watch(stage, (element) => {
	if (!element || observer || typeof ResizeObserver !== 'function') return;
	observer = new ResizeObserver(([entry]) => { stageWidth.value = entry.contentRect.width; });
	observer.observe(element);
});
</script>

<template>
	<section class="tk-live" aria-labelledby="live-title">
		<h1 id="live-title" class="sr-only" tabindex="-1">Live</h1>
		<div v-if="failed" class="tk-state" data-state="live-off">
			<h2>Live without the proxy</h2>
			<p>The live proxy does not run for this viewer. Start the report server with the live proxy:</p>
			<p><code>test-kit serve REPORT --live</code></p>
		</div>
		<Alert class="mb-4" v-else-if="unusable" role="status" data-live-unusable><AlertDescription><p>The live proxy runs, but it lists fewer than two usable sides, or no target or viewport. The Live page needs two sides. A side with <code>remote: true</code> gets a proxy only with <code>--live-remote</code>.</p></AlertDescription></Alert>
		<template v-else-if="index?.usable">
			<Alert class="mb-4" v-if="notice" role="status" data-live-notice><AlertDescription><p>{{ notice }}</p></AlertDescription></Alert>
			<form class="tk-live-pickers" @submit.prevent>
				<label>Target <select :value="choice.targetId" @change="change('targetId', $event.target.value)"><option v-for="target in targets" :key="target.id" :value="target.id">{{ target.id }}</option></select></label>
				<label>Side A <select :value="choice.sideA" @change="change('sideA', $event.target.value)"><option v-for="side in index.sides" :key="side.id" :value="side.id">{{ side.id }}</option></select></label>
				<label>Side B <select :value="choice.sideB" @change="change('sideB', $event.target.value)"><option v-for="side in index.sides" :key="side.id" :value="side.id">{{ side.id }}</option></select></label>
				<label>Viewport <select :value="choice.viewportId" @change="change('viewportId', $event.target.value)"><option v-for="entry in index.viewports" :key="entry.id" :value="entry.id">{{ entry.id }}</option></select></label>
				<label>Layout <select :value="choice.layout" @change="change('layout', $event.target.value)"><option v-for="layout in LAYOUTS" :key="layout" :value="layout">{{ layout }}</option></select></label>
				<label v-if="choice.layout === 'side-by-side'">Scroll sync <select :value="choice.sync" @change="change('sync', $event.target.value)"><option v-for="sync in SYNCS" :key="sync" :value="sync">{{ sync }}</option></select></label>
				<label>Height <select :value="choice.height" @change="change('height', $event.target.value)"><option v-for="entry in HEIGHTS" :key="entry" :value="entry">{{ entry }}</option></select></label>
				<label>Zoom <select :value="choice.zoom" @change="change('zoom', $event.target.value)"><option v-for="zoom in ZOOMS" :key="zoom" :value="zoom">{{ zoom === 'fit' ? 'fit' : zoom + ' %' }}</option></select></label>
			</form>
			<p class="tk-muted tk-live-sentence" data-live-sentence>live pages, not evidence · no verdict here</p>
			<p class="tk-live-comparison" data-live-comparison>
				<template v-if="historyLoading"><span class="sr-only">Reading the reports.</span><span class="tk-skeleton" aria-hidden="true"></span></template>
				<template v-else-if="line"><span>Last comparison:</span> <a v-if="line.href" :href="line.href" class="tk-record" :title="line.generated ?? undefined">{{ localTime(line.generated) }}</a><span v-else class="tk-record" :title="line.generated ?? undefined">{{ localTime(line.generated) }}</span></template>
				<template v-else>no comparison of this page yet</template>
			</p>
			<p v-if="gaps" class="tk-muted" data-live-gaps>{{ gaps }}</p>
			<div class="tk-live-bar">
				<p v-if="viewport" data-live-scale>{{ viewport.id }} · {{ viewport.width }}<template v-if="choice.height === 'window'"> × {{ height }}</template> px at {{ percent }} %</p>
				<p v-if="choice.layout === 'swap'" data-live-showing>Showing side {{ choice.show === 'a' ? 'A' : 'B' }}: {{ choice.show === 'a' ? choice.sideA : choice.sideB }}</p>
				<Button variant="outline" size="sm" v-if="choice.layout === 'swap'" type="button" @click="swap">Swap sides <Kbd v-if="shortcuts">Space</Kbd></Button>
				<KeyHelp />
			</div>
			<p v-if="choice.height === 'window' && viewport && height > viewport.height" class="tk-note">The frame is {{ height }} px tall, not {{ viewport.height }} px. Elements sized by the viewport height (<code>100vh</code>) grow with it.</p>
			<p v-if="!targets.length" class="tk-note">No target has a path on both picked sides.</p>
			<!-- R10.74: with the swap layout the state of the other side is not on the page, so a line names it. -->
			<p v-if="choice.layout === 'swap' && blocked[choice.show === 'a' ? 'b' : 'a']" class="tk-note" role="status" data-live-other-unreachable>Side {{ choice.show === 'a' ? 'B' : 'A' }} did not answer. Swap sides to see its state.</p>
			<!-- One toggle that stays in place, as the 1.x side list toggle: the focus stays on it (DESIGN.md "Kept from 1.x"). -->
			<Button variant="outline" size="sm" ref="panelToggle" type="button" class="tk-live-panel-toggle" aria-controls="live-panel" :aria-expanded="sidebar ? 'true' : 'false'" :aria-keyshortcuts="shortcuts ? '[' : undefined" data-live-panel-toggle @click="togglePanel">{{ sidebar ? 'Hide components' : 'Show components' }} <Kbd v-if="shortcuts">[</Kbd></Button>
			<div class="tk-live-body" :data-panel="sidebar ? 'shown' : 'hidden'">
			<!-- The panel scrolls and can hold no link, so it takes the focus itself: the arrow keys scroll it (PRODUCT.md). -->
			<aside v-show="sidebar" ref="panelBox" id="live-panel" class="tk-live-panel" tabindex="0" aria-labelledby="live-panel-title" data-live-panel>
				<h2 id="live-panel-title">Components</h2>
				<template v-if="historyLoading">
					<p class="tk-note">Reading the reports.</p>
					<div v-for="n in 4" :key="n" class="tk-skeleton" aria-hidden="true"></div>
				</template>
				<p v-else-if="!panel" class="tk-note">no comparison of this page yet</p>
				<p v-else-if="panel.noMap" class="tk-note" data-live-nomap>not in this report: the component map needs <code>components.classPrefix</code> (R6.50)</p>
				<template v-else>
					<p class="tk-note">in the server HTML · <span class="tk-record" :title="line?.generated ?? undefined">{{ localTime(line?.generated) }}</span></p>
					<section v-for="side in panel.sides" :key="side.label" class="tk-live-panel-side" :data-panel-side="side.label">
						<h3>{{ side.label }}: {{ side.id }}</h3>
						<p v-if="side.state === 'absent'" class="tk-note">not in the last run</p>
						<p v-else-if="side.state === 'unmeasured'" class="tk-note">not measured</p>
						<p v-else-if="!side.items.length && !side.omitted" class="tk-note">no component in the server HTML</p>
						<ul v-else class="tk-plain-list">
							<li v-for="item in side.items" :key="item.id"><a v-if="item.href" :href="item.href" class="tk-record">{{ item.id }}</a><span v-else class="tk-record">{{ item.id }}</span> <span class="tk-muted">× {{ item.count }}</span></li>
							<li v-if="side.omitted" class="tk-muted">{{ side.omitted }} more not listed</li>
						</ul>
					</section>
				</template>
			</aside>
			<div ref="stage" class="tk-live-stage" :data-layout="choice.layout">
				<figure v-for="side in ['a', 'b']" :key="side" class="tk-live-pane" tabindex="-1" :hidden="choice.layout === 'swap' && choice.show !== side">
					<figcaption>Side {{ side === 'a' ? 'A' : 'B' }}: {{ side === 'a' ? choice.sideA : choice.sideB }}</figcaption>
					<div v-if="blocked[side]" class="tk-live-state" role="status" :data-live-unreachable="side">
						<h2>Side did not answer</h2>
						<p><span class="tk-record">{{ side === 'a' ? choice.sideA : choice.sideB }}</span> · <span class="tk-record">{{ origins[side] }}</span></p>
						<p>The side did not answer, or its page blocks the scroll script (a policy, a compressed body or a page that is not HTML).</p>
						<!-- R10.18 item 6: the page says that the scroll position does not carry over. -->
						<p v-if="choice.layout === 'swap' || syncing" data-live-scroll-lost>{{ choice.layout === 'swap' ? 'A swap does not carry the scroll position.' : 'The scroll does not sync.' }}</p>
						<Button variant="outline" size="sm" type="button" @click="retry(side, $event)">Retry</Button>
					</div>
					<div class="tk-live-box" :style="boxStyle">
						<iframe v-if="sources[side]" :ref="setFrame(side)" :key="`${sources[side]} ${choice.viewportId} ${retries[side]}`" class="tk-live-frame" :style="frameStyle" :src="sources[side]" :title="`Side ${side === 'a' ? 'A' : 'B'}: ${side === 'a' ? choice.sideA : choice.sideB}`" sandbox="allow-scripts allow-same-origin allow-popups" referrerpolicy="no-referrer" @load="loaded(side)"></iframe>
					</div>
				</figure>
			</div>
			</div>
			<section v-if="command" class="tk-live-measure" aria-labelledby="measure-title">
				<h2 id="measure-title">Measure this view</h2>
				<p>Copy the command and run it in the project. <code>before</code> replaces the stored baseline of this selection. Copying runs nothing and stores nothing.<template v-if="choice.height === 'window'"> A measurement uses the viewport height of the config, not the frame height.</template></p>
				<pre><code>{{ command }}</code></pre>
				<Button variant="outline" size="sm" type="button" @click="copy">Copy command</Button>
				<span role="status" class="tk-muted">{{ copied }}</span>
			</section>
		</template>
		<section v-else class="tk-state" data-state="loading" aria-busy="true">
			<span class="sr-only">Loading</span>
			<div v-for="n in 4" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</section>
	</section>
</template>
