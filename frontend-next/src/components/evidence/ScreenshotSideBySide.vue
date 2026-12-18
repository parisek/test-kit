<script setup>
// Screenshot comparison, mode Side by side (R10.31): A and B scaled to the column width (Fit). The caption names both sides
// and the size; "Measured" gives the ratio against its limit and the page height change. The image URLs stay on the
// page origin and inside the report folder (R10.6).
import { computed, ref, watch } from 'vue';
import { sameOriginUrl } from '../../../../src/report/safe.js';
import { sizeMismatchText } from '../../../../src/report/size.js';
import { heightChange, reportSizes, sizeText } from '../../state/evidence-model.js';
import { formatRatio } from '../../state/runs-model.js';

const props = defineProps({
	screenshot: { type: Object, default: null }, source: { type: String, required: true }, item: { type: String, required: true },
	viewportId: { type: String, required: true }, sides: { type: Object, required: true }, limit: { type: Number, default: null },
});
const SIDES = ['a', 'b'];
const urls = computed(() => Object.fromEntries(SIDES.map((id) => [id, sameOriginUrl(props.screenshot?.[id]?.src, props.source)])));
const failed = ref({});
watch(urls, () => { failed.value = {}; });
// R8.18: the sizes come from `diff.size` of the report, never from the loaded images.
const sizes = computed(() => reportSizes(props.screenshot?.diff?.size));
const broken = (side, event) => {
	if (event.target.src === urls.value[side]) failed.value = { ...failed.value, [side]: true };
};
// R8.18: the size signal line, derived from diff.size, as in 1.x.
const sizeLine = computed(() => sizeMismatchText(props.screenshot?.diff?.size));
const ratio = computed(() => formatRatio(props.screenshot?.diff?.ratio));
const limit = computed(() => (Number.isFinite(props.limit) ? formatRatio(props.limit) : null));
const measured = computed(() => {
	// meta.matchBelow is a display hint, never a bound that decides a finding (R8 noise floor); the text says so.
	const against = ratio.value && limit.value ? ` (display hint: match below ${limit.value})` : '';
	return `Measured: pixel difference ${ratio.value ?? 'not measured'}${against} · ${heightChange(sizes.value)}.`;
});
</script>

<template>
	<section class="tk-shots" aria-label="Screenshot comparison" data-evidence="screenshot">
		<p class="tk-muted" data-caption>A = {{ sides.a }} · B = {{ sides.b }} · {{ sizeText(sizes) }}</p>
		<p class="tk-muted" data-measured>{{ measured }} A difference measures change. It does not decide acceptance.</p>
		<p v-if="sizeLine" class="tk-record" data-size-signal>{{ sizeLine }}</p>
		<div class="tk-shot-grid">
			<figure v-for="side in SIDES" :key="side" class="tk-shot" :data-side="side">
				<figcaption>{{ side.toUpperCase() }} · {{ sides[side] }}</figcaption>
				<img v-if="urls[side] && !failed[side]" :key="urls[side]" :src="urls[side]" :alt="`${side.toUpperCase()}, ${sides[side]}: ${item}, ${viewportId}`" loading="lazy" decoding="async" @error="broken(side, $event)">
				<p v-else class="tk-muted">{{ failed[side] ? 'The image is unavailable.' : 'No image in this report.' }}</p>
			</figure>
		</div>
	</section>
</template>
