<script setup>
// Screenshot comparison (R10.31): the modes Side by side, Slider, Difference and Blink, zoom Fit, 100 % and 200 %,
// "Mark changed areas" with "What changed" in words, and sync scroll for Side by side. The caption names both sides and
// the size; "Measured" gives the ratio against its limit and the page height change. The image URLs stay on the page
// origin and inside the report folder (R10.6). Report data is untrusted: marks are placed with numbers only, and text
// goes in as text nodes. The Design tab uses it with its own view switch (slot `modes`) and the mode `overlay` (R10.35).
import { computed, inject, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { sameOriginUrl } from '../../../../src/report/safe.js';
import { sizeMismatchText } from '../../../../src/report/size.js';
import { BLINK_MS, ZOOMS, canvasOf, isSyncKey, regionBox, regionText, regionsLeftOut, regionsOf, sameSize, syncedScroll, zoomWidth } from '../../state/compare-model.js';
import { heightChange, reportSizes, sizeText } from '../../state/evidence-model.js';
import { formatRatio } from '../../state/runs-model.js';
import { Button } from '../ui/button';
import { Kbd } from '../ui/kbd';
import { Alert, AlertDescription } from '../ui/alert';

// The key help can turn the single-key shortcuts off (PRODUCT.md, WCAG 2.1.4). Without a provider they are on.
const shortcuts = inject('shortcuts', ref(true));
// One id per comparison, so two comparisons on a page never share the label link of the Slider.
const splitId = useId();
// A click on a mode: the Evidence screen keeps the result in focus, also when the link cannot name it.
defineEmits(['follow']);
const props = defineProps({
	screenshot: { type: Object, default: null }, source: { type: String, required: true }, item: { type: String, required: true },
	viewportId: { type: String, required: true }, sides: { type: Object, required: true }, limit: { type: Number, default: null },
	// The selected mode (route `mode`, null = Side by side) and the mode links, built by the Evidence screen with buildRoute.
	mode: { type: String, default: null }, modes: { type: Array, required: true },
});
const SIDES = ['a', 'b'];
const urls = computed(() => Object.fromEntries([...SIDES, 'diff'].map((id) => [id, sameOriginUrl(props.screenshot?.[id]?.src, props.source)])));
const failed = ref({});
watch(urls, () => { failed.value = {}; });
const broken = (id, event) => {
	if (event.target.src === urls.value[id]) failed.value = { ...failed.value, [id]: true };
};
const shown = (id) => Boolean(urls.value[id]) && !failed.value[id];
const missingText = (id) => (failed.value[id] ? 'The image is unavailable.' : 'No image in this report.');
const label = (id) => (id === 'diff' ? 'Difference' : `${id.toUpperCase()} · ${props.sides[id]}`);
const alt = (id) => `${id === 'diff' ? 'Pixel difference of A and B' : `${id.toUpperCase()}, ${props.sides[id]}`}: ${props.item}, ${props.viewportId}`;

// R8.18: the sizes come from `diff.size` of the report, never from the loaded images.
const sizes = computed(() => reportSizes(props.screenshot?.diff?.size));
const sizeLine = computed(() => sizeMismatchText(props.screenshot?.diff?.size));
const ratio = computed(() => formatRatio(props.screenshot?.diff?.ratio));
const limitText = computed(() => (Number.isFinite(props.limit) ? formatRatio(props.limit) : null));
const measured = computed(() => {
	// meta.matchBelow is a display hint, never a bound that decides a finding (R8 noise floor); the text says so.
	const against = ratio.value && limitText.value ? ` (display hint: match below ${limitText.value})` : '';
	return `Measured: pixel difference ${ratio.value ?? 'not measured'}${against} · ${heightChange(sizes.value)}.`;
});

// Slider and Blink lay B over A, so they need two images of one recorded size; else Side by side shows them.
const wanted = computed(() => props.mode ?? 'side-by-side');
const stacked = computed(() => ['slider', 'blink'].includes(wanted.value));
const fallback = computed(() => {
	if (wanted.value === 'overlay' && (!shown('a') || !shown('b'))) return 'Overlay needs both images. Side by side shows what there is.';
	if (wanted.value === 'overlay' && !sizes.value) return 'Overlay needs the size of both images, and this report does not record it. Side by side shows them.';
	if (!stacked.value) return null;
	const name = wanted.value === 'slider' ? 'Slider' : 'Blink';
	if (!shown('a') || !shown('b')) return `${name} needs both images. Side by side shows what there is.`;
	if (!sizes.value) return `${name} needs the size of both images, and this report does not record it. Side by side shows them.`;
	if (!sameSize(sizes.value)) return `${name} needs two images of the same size: ${sizeText(sizes.value)}. Side by side shows them.`;
	return null;
});
// Overlay lays B over A at a chosen strength. The images can have other sizes, so each keeps its place on the canvas.
const strength = ref(50);
const share = (side) => `${(100 * sizes.value[side].width) / canvas.value.width}%`;
const view = computed(() => (fallback.value ? 'side-by-side' : wanted.value));

// Zoom: Fit uses the column width, 100 % and 200 % the recorded pixel width.
const zoom = ref('fit');
const canvas = computed(() => canvasOf(sizes.value));
// 100 % and 200 % need the recorded size; without it only Fit applies, and the screen says so (principle 9).
const zoomed = computed(() => (sizes.value ? zoom.value : 'fit'));
const widthOf = (id) => zoomWidth(zoomed.value, id === 'diff' || id === 'overlay' ? canvas.value?.width : sizes.value?.[id]?.width);

// "Mark changed areas" and "What changed" (R10.31, DESIGN.md "Evidence marks").
const regions = computed(() => regionsOf(props.screenshot?.diff));
const leftOut = computed(() => regionsLeftOut(props.screenshot?.diff));
const marking = ref(false);
const boxes = computed(() => regions.value.map((region, index) => ({ n: index + 1, box: regionBox(region, canvas.value) })).filter((entry) => entry.box));
const unmarked = computed(() => regions.value.map((_, index) => index + 1).filter((n) => !boxes.value.some((entry) => entry.n === n)));
// The Difference image and the Overlay have the size of the canvas; A and B have it only when both sizes are equal.
const marksOn = (id) => marking.value && (id === 'diff' || id === 'overlay' || sameSize(sizes.value));

// Slider: B shows left of the line, A right of it.
const split = ref(50);
const clip = computed(() => ({ clipPath: `inset(0 ${100 - split.value}% 0 0)` }));

// Blink: at most two switches per second, never when the browser asks for reduced motion (R10.31, WCAG 2.2.2).
const blinkSide = ref('a');
const blinking = ref(true);
const reduced = ref(false);
let media = null;
let timer = null;
const readMotion = () => { reduced.value = Boolean(media?.matches); };
const stopTimer = () => { if (timer !== null) { clearInterval(timer); timer = null; } };
const switchOnce = () => { blinkSide.value = blinkSide.value === 'a' ? 'b' : 'a'; };
watch([view, blinking, reduced], ([mode, on, calm]) => {
	stopTimer();
	if (mode === 'blink' && on && !calm) timer = setInterval(switchOnce, BLINK_MS);
});
onMounted(() => {
	media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
	readMotion();
	media?.addEventListener?.('change', readMotion);
	if (view.value === 'blink' && blinking.value && !reduced.value) timer = setInterval(switchOnce, BLINK_MS);
});
onBeforeUnmount(() => { stopTimer(); media?.removeEventListener?.('change', readMotion); });

// Sync scroll (R10.31): on by default; the other frame follows at the same ratio of its height and width.
const sync = ref(true);
// R10.31 key s, only while the focus is inside the comparison (WCAG 2.1.4).
const syncKey = (event) => {
	if (view.value !== 'side-by-side' || !shortcuts.value || !isSyncKey(event)) return;
	event.preventDefault();
	sync.value = !sync.value;
};
const frames = ref({});
const frameRef = (id) => (element) => { if (element) frames.value[id] = element; else delete frames.value[id]; };
let following = null;
const scrolled = (id) => {
	const from = frames.value[id];
	if (following === from) { following = null; return; }
	if (!sync.value || view.value !== 'side-by-side') return;
	const to = frames.value[id === 'a' ? 'b' : 'a'];
	if (!from || !to) return;
	const top = syncedScroll(from, to);
	const left = syncedScroll({ scrollTop: from.scrollLeft, scrollHeight: from.scrollWidth, clientHeight: from.clientWidth }, { scrollHeight: to.scrollWidth, clientHeight: to.clientWidth });
	if (to.scrollTop === top && to.scrollLeft === left) return;
	const before = [to.scrollTop, to.scrollLeft];
	to.scrollTop = top;
	to.scrollLeft = left;
	// A clamped or rounded write may not move the frame; then no scroll event comes, and nothing waits for one.
	following = to.scrollTop === before[0] && to.scrollLeft === before[1] ? null : to;
};
</script>

<template>
	<section class="tk-shots" aria-label="Screenshot comparison" data-evidence="screenshot" :data-view="view" @keydown="syncKey">
		<p class="tk-muted" data-caption>A = {{ sides.a }} · B = {{ sides.b }} · {{ sizeText(sizes) }}</p>
		<p class="tk-muted" data-measured>{{ measured }} A difference measures change. It does not decide acceptance.</p>
		<p v-if="sizeLine" class="tk-record" data-size-signal>{{ sizeLine }}</p>
		<div class="tk-compare-bar" data-controls>
			<slot name="modes" :view="view" />
			<nav v-if="modes.length" class="tk-segments" aria-label="Comparison mode" id="tk-view-modes" data-modes>
				<Button as="a" :variant="entry.id === view ? 'secondary' : 'ghost'" size="sm" v-for="entry in modes" :key="entry.id" :href="entry.href" :aria-current="entry.id === view ? 'true' : undefined" :data-mode-link="entry.id" @click="$emit('follow', entry, $event)">{{ entry.label }}</Button>
			</nav>
			<div class="tk-segments" role="group" aria-label="Zoom" data-zoom>
				<Button :variant="zoomed === entry.id ? 'secondary' : 'ghost'" size="sm" v-for="entry in ZOOMS" :key="entry.id" type="button" :aria-pressed="zoomed === entry.id ? 'true' : 'false'" :disabled="!sizes && entry.id !== 'fit'" :data-zoom-level="entry.id" @click="zoom = entry.id">{{ entry.label }}</Button>
			</div>
			<label v-if="regions.length" class="tk-toggle" data-mark><input v-model="marking" type="checkbox"> Mark changed areas</label>
			<label v-if="view === 'side-by-side'" class="tk-toggle" data-sync><input v-model="sync" type="checkbox" :aria-keyshortcuts="shortcuts ? 's' : undefined"> Sync scroll <Kbd v-if="shortcuts">s</Kbd></label>
		</div>
		<p v-if="!sizes" class="tk-muted" data-zoom-note>Zoom 100 % and 200 % need the image size, and this report does not record it. Fit shows the images.</p>
		<Alert class="mb-4" v-if="fallback" role="status" data-mode-fallback><AlertDescription><p>{{ fallback }}</p></AlertDescription></Alert>
		<p v-if="marking && sizes && !['difference', 'overlay'].includes(view) && !sameSize(sizes)" class="tk-muted" data-marks-diff-only>A and B differ in size, so the marks show on the {{ modes.length ? 'Difference image' : 'Overlay' }} only.</p>
		<p v-if="marking && unmarked.length" class="tk-muted" data-unmarked>No mark for area {{ unmarked.join(', ') }}: its unit is not px, it leaves the image, or the size is not recorded.</p>

		<div v-if="view === 'side-by-side'" class="tk-shot-grid">
			<figure v-for="side in SIDES" :key="side" class="tk-shot" :data-side="side">
				<figcaption>{{ label(side) }}</figcaption>
				<div v-if="shown(side)" :ref="frameRef(side)" class="tk-frame" role="region" tabindex="0" :aria-label="`${label(side)}, scrollable`" @scroll="scrolled(side)">
					<div class="tk-stage" :style="{ width: widthOf(side) }">
						<img :key="urls[side]" :src="urls[side]" :alt="alt(side)" loading="lazy" decoding="async" @error="broken(side, $event)">
						<template v-if="marksOn(side)"><span v-for="entry in boxes" :key="entry.n" class="tk-area" :style="entry.box" aria-hidden="true" data-mark-box><span>{{ entry.n }}</span></span></template>
					</div>
				</div>
				<p v-else class="tk-muted">{{ missingText(side) }}</p>
			</figure>
		</div>

		<figure v-else-if="view === 'slider'" class="tk-shot" data-side="slider">
			<figcaption>Left of the line: {{ label('b') }} · right of it: {{ label('a') }}</figcaption>
			<div class="tk-slider" data-slider><label :for="splitId">Split between B and A</label> <input :id="splitId" v-model.number="split" type="range" min="0" max="100" step="1" :aria-valuetext="`B ${split} %, A ${100 - split} %`"> <span class="tk-record" aria-hidden="true">B {{ split }} %</span></div>
			<div class="tk-frame" role="region" tabindex="0" aria-label="Slider, scrollable">
				<div class="tk-stage" :style="{ width: widthOf('a') }">
					<img key="a" :src="urls.a" :alt="alt('a')" decoding="async" @error="broken('a', $event)">
					<img key="b" :src="urls.b" :alt="alt('b')" decoding="async" class="tk-over" :style="clip" @error="broken('b', $event)">
					<span class="tk-split" :style="{ left: `${split}%` }" aria-hidden="true" data-split></span>
					<template v-if="marksOn('a')"><span v-for="entry in boxes" :key="entry.n" class="tk-area" :style="entry.box" aria-hidden="true" data-mark-box><span>{{ entry.n }}</span></span></template>
				</div>
			</div>
		</figure>

		<figure v-else-if="view === 'difference'" class="tk-shot" data-side="diff">
			<figcaption>{{ label('diff') }}</figcaption>
			<div v-if="shown('diff')" class="tk-frame" role="region" tabindex="0" aria-label="Difference, scrollable">
				<div class="tk-stage" :style="{ width: widthOf('diff') }">
					<img :key="urls.diff" :src="urls.diff" :alt="alt('diff')" decoding="async" @error="broken('diff', $event)">
					<template v-if="marksOn('diff')"><span v-for="entry in boxes" :key="entry.n" class="tk-area" :style="entry.box" aria-hidden="true" data-mark-box><span>{{ entry.n }}</span></span></template>
				</div>
			</div>
			<p v-else class="tk-muted">{{ missingText('diff') }}</p>
		</figure>

		<figure v-else-if="view === 'overlay'" class="tk-shot" data-side="overlay">
			<figcaption data-overlay-legend>Below: {{ label('a') }} · above it, at {{ strength }} % strength: {{ label('b') }}.<template v-if="strength > 0 && strength < 100"> A line that shows twice sits at another place in A and B.</template><template v-else> Only {{ strength === 0 ? 'A' : 'B' }} shows where both have an image.</template></figcaption>
			<div class="tk-slider" data-overlay-strength><label :for="splitId">Strength of B</label> <input :id="splitId" v-model.number="strength" type="range" min="0" max="100" step="1" :aria-valuetext="`B at ${strength} %`"> <span class="tk-record" aria-hidden="true">B {{ strength }} %</span></div>
			<div class="tk-frame" role="region" tabindex="0" aria-label="Overlay, scrollable">
				<div class="tk-stage" :style="{ width: widthOf('overlay'), aspectRatio: `${canvas.width} / ${canvas.height}` }">
					<img key="a" :src="urls.a" :alt="alt('a')" decoding="async" class="tk-over" :style="{ width: share('a') }" @error="broken('a', $event)">
					<img key="b" :src="urls.b" :alt="alt('b')" decoding="async" class="tk-over" :style="{ width: share('b'), opacity: strength / 100 }" @error="broken('b', $event)">
					<template v-if="marksOn('overlay')"><span v-for="entry in boxes" :key="entry.n" class="tk-area" :style="entry.box" aria-hidden="true" data-mark-box><span>{{ entry.n }}</span></span></template>
				</div>
			</div>
		</figure>

		<figure v-else class="tk-shot" data-side="blink">
			<figcaption data-blink-side>Showing {{ label(blinkSide) }}</figcaption>
			<div class="tk-blink-bar">
				<Button variant="outline" size="sm" v-if="!reduced" type="button" data-blink-run @click="blinking = !blinking">{{ blinking ? 'Stop blinking' : 'Start blinking' }}</Button>
				<Button variant="outline" size="sm" type="button" data-blink-switch @click="switchOnce">Show {{ blinkSide === 'a' ? 'B' : 'A' }}</Button>
				<span v-if="reduced" class="tk-muted" data-reduced>The browser asks for reduced motion, so the images do not blink. The button switches them once.</span>
			</div>
			<div class="tk-frame" role="region" tabindex="0" aria-label="Blink, scrollable">
				<div class="tk-stage" :style="{ width: widthOf('a') }">
					<img v-for="side in SIDES" v-show="blinkSide === side" :key="side" :src="urls[side]" :alt="alt(side)" decoding="async" @error="broken(side, $event)">
					<template v-if="marksOn('a')"><span v-for="entry in boxes" :key="entry.n" class="tk-area" :style="entry.box" aria-hidden="true" data-mark-box><span>{{ entry.n }}</span></span></template>
				</div>
			</div>
		</figure>

		<section v-if="screenshot?.diff" class="tk-changed" aria-labelledby="tk-what-changed" data-what-changed>
			<h2 id="tk-what-changed">What changed</h2>
			<ol v-if="regions.length">
				<li v-for="(region, index) in regions" :key="index">{{ regionText(region, index) }}</li>
			</ol>
			<p v-else-if="!Array.isArray(screenshot.diff.regions)" class="tk-muted" data-no-regions>This report does not record the changed areas.</p>
			<p v-else-if="!leftOut" class="tk-muted">The report records no changed areas for this screenshot.</p>
			<p v-if="leftOut" class="tk-muted" data-left-out>{{ leftOut }} more {{ leftOut === 1 ? 'area is' : 'areas are' }} in the report but not listed: past the limit of 50 or not readable.</p>
			<p v-if="regions.length" class="tk-muted">The numbers refer to the comparison image: the larger width and the larger height of A and B.</p>
		</section>
	</section>
</template>
