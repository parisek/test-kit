<script setup>
// Screenshot comparison, mode Side by side (R10.31): A and B in their original sizes. The caption names both sides
// and the size; "Measured" gives the ratio against its limit and the page height change. The image URLs stay on the
// page origin and inside the report folder (R10.6).
import { computed, ref, watch } from 'vue';
import { sameOriginUrl } from '../../../../src/report/safe.js';
import { heightChange } from '../../state/evidence-model.js';
import { formatRatio } from '../../state/runs-model.js';

const props = defineProps({
	screenshot: { type: Object, default: null }, source: { type: String, required: true }, item: { type: String, required: true },
	viewportId: { type: String, required: true }, sides: { type: Object, required: true }, limit: { type: Number, default: null },
});
const SIDES = ['a', 'b'];
const urls = computed(() => Object.fromEntries(SIDES.map((id) => [id, sameOriginUrl(props.screenshot?.[id]?.src, props.source)])));
const sizes = ref({});
const failed = ref({});
watch(urls, () => { sizes.value = {}; failed.value = {}; });
const loaded = (side, event) => {
	if (event.target.src !== urls.value[side]) return;
	sizes.value = { ...sizes.value, [side]: { width: event.target.naturalWidth, height: event.target.naturalHeight } };
};
const broken = (side, event) => {
	if (event.target.src === urls.value[side]) failed.value = { ...failed.value, [side]: true };
};
const size = (side) => (sizes.value[side] ? `${sizes.value[side].width} × ${sizes.value[side].height} px` : null);
const ratio = computed(() => formatRatio(props.screenshot?.diff?.ratio));
const limit = computed(() => (Number.isFinite(props.limit) ? formatRatio(props.limit) : null));
const measured = computed(() => {
	if (!ratio.value) return 'Measured: pixel difference not measured.';
	const against = limit.value ? ` against the limit ${limit.value}` : '';
	return `Measured: pixel difference ${ratio.value}${against} · ${heightChange(sizes.value.a, sizes.value.b)}.`;
});
</script>

<template>
	<section class="tk-shots" aria-label="Screenshot comparison" data-evidence="screenshot">
		<p class="tk-muted" data-caption>A = {{ sides.a }} · B = {{ sides.b }}<template v-if="size('b')"> · {{ size('b') }}</template></p>
		<p class="tk-muted" data-measured>{{ measured }} A difference measures change. It does not decide acceptance.</p>
		<div class="tk-shot-grid">
			<figure v-for="side in SIDES" :key="side" class="tk-shot" :data-side="side">
				<figcaption><span>{{ side.toUpperCase() }} · {{ sides[side] }}</span> <span v-if="size(side)" class="tk-record tk-muted">{{ size(side) }}</span></figcaption>
				<img v-if="urls[side] && !failed[side]" :key="urls[side]" :src="urls[side]" :alt="`${side.toUpperCase()}, ${sides[side]}: ${item}, ${viewportId}`" loading="lazy" decoding="async" @load="loaded(side, $event)" @error="broken(side, $event)">
				<p v-else class="tk-muted">{{ failed[side] ? 'The image is unavailable.' : 'No image in this report.' }}</p>
			</figure>
		</div>
	</section>
</template>
