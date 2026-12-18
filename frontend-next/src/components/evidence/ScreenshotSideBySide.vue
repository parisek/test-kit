<script setup>
// Screenshot comparison, mode Side by side (R10.31): A and B in their original sizes, the caption names both sides
// and the size. The image URLs stay on the page origin and inside the report folder (R10.6).
import { computed, ref, watch } from 'vue';
import { sameOriginUrl } from '../../../../src/report/safe.js';
import { formatRatio } from '../../state/runs-model.js';

const props = defineProps({ screenshot: { type: Object, default: null }, source: { type: String, required: true }, item: { type: String, required: true }, viewportId: { type: String, required: true } });
const SIDES = [{ id: 'a', title: 'A · Before' }, { id: 'b', title: 'B · After' }];
const urls = computed(() => Object.fromEntries(SIDES.map(({ id }) => [id, sameOriginUrl(props.screenshot?.[id]?.src, props.source)])));
const sizes = ref({});
const failed = ref({});
watch(urls, () => { sizes.value = {}; failed.value = {}; });
const loaded = (side, event) => {
	if (event.target.src !== urls.value[side]) return;
	sizes.value = { ...sizes.value, [side]: `${event.target.naturalWidth} × ${event.target.naturalHeight} px` };
};
const broken = (side, event) => {
	if (event.target.src === urls.value[side]) failed.value = { ...failed.value, [side]: true };
};
const ratio = computed(() => formatRatio(props.screenshot?.diff?.ratio) ?? 'not measured');
</script>

<template>
	<section class="tk-shots" aria-label="Screenshot comparison" data-evidence="screenshot">
		<p class="tk-muted" data-ratio>Pixel difference {{ ratio }}. A difference measures change. It does not decide acceptance.</p>
		<div class="tk-shot-grid">
			<figure v-for="side in SIDES" :key="side.id" class="tk-shot" :data-side="side.id">
				<figcaption><span>{{ side.title }}</span> <span v-if="sizes[side.id]" class="tk-record tk-muted">{{ sizes[side.id] }}</span></figcaption>
				<img v-if="urls[side.id] && !failed[side.id]" :key="urls[side.id]" :src="urls[side.id]" :alt="`${side.title}: ${item}, ${viewportId}`" loading="lazy" decoding="async" @load="loaded(side.id, $event)" @error="broken(side.id, $event)">
				<p v-else class="tk-muted">{{ failed[side.id] ? 'The image is unavailable.' : 'No image in this report.' }}</p>
			</figure>
		</div>
	</section>
</template>
