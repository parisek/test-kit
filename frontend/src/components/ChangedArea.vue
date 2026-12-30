<script setup>
// The changed area of a screenshot, before and after (R10.90 item 2): the same part of A and B, with the area marked. The
// numbers of the area and the sizes come from the report (R8.18), and the image URLs stay on the page origin (R10.6).
import { computed, ref } from 'vue';
import { sameOriginUrl } from '../../../src/report/safe.js';
import { cropOf, regionText, regionsLeftOut, regionsOf } from '../state/compare-model.js';
import { heightChange, reportSizes } from '../state/evidence-model.js';
import { formatRatio } from '../state/runs-model.js';
import { Button } from './ui/button';

const props = defineProps({ screenshot: { type: Object, required: true }, source: { type: String, default: null }, item: { type: String, required: true }, viewportId: { type: String, required: true }, sides: { type: Object, required: true } });
defineEmits(['whole']);
const SIDES = [{ id: 'a', word: 'Before' }, { id: 'b', word: 'After' }];
const sizes = computed(() => reportSizes(props.screenshot.diff?.size));
// The areas that a crop can show; the others are counted (principle 1).
const regions = computed(() => regionsOf(props.screenshot.diff).filter((region) => cropOf(sizes.value, region)));
const leftOut = computed(() => regionsOf(props.screenshot.diff).length - regions.value.length + regionsLeftOut(props.screenshot.diff));
const at = ref(0);
const crop = computed(() => cropOf(sizes.value, regions.value[at.value]));
const failed = ref({});
const urls = computed(() => Object.fromEntries(SIDES.map(({ id }) => [id, sameOriginUrl(props.screenshot[id]?.src, props.source)])));
const ratio = computed(() => formatRatio(props.screenshot.diff?.ratio));
</script>

<template>
	<section class="flex min-w-0 flex-col gap-3" aria-label="Changed area" data-changed-area>
		<div class="grid gap-4 md:grid-cols-2">
			<figure v-for="side in SIDES" :key="side.id" class="m-0 flex min-w-0 flex-col gap-2" :data-side="side.id">
				<figcaption class="font-medium">{{ side.word }} <span class="text-muted-foreground font-normal">{{ side.id.toUpperCase() }} · {{ sides[side.id] }}</span></figcaption>
				<div v-if="urls[side.id] && !failed[side.id]" class="bg-muted relative overflow-hidden rounded-lg border" :style="crop.stage">
					<img :src="urls[side.id]" class="absolute max-w-none" :style="crop.images[side.id]" :alt="`${side.word}, ${sides[side.id]}: ${item}, ${viewportId}, the changed area ${at + 1}`" decoding="async" @error="failed = { ...failed, [side.id]: true }">
					<span class="absolute rounded-sm border-2 border-background outline-2 -outline-offset-2 outline-dashed outline-primary" :style="crop.mark" aria-hidden="true" data-mark-box></span>
				</div>
				<p v-else class="text-muted-foreground rounded-lg border border-dashed p-6 text-center">{{ failed[side.id] ? 'The image is unavailable.' : 'No image in this report.' }}</p>
			</figure>
		</div>
		<div class="flex flex-wrap items-center gap-2">
			<Button variant="outline" size="sm" type="button" data-whole @click="$emit('whole')">Compare the whole images</Button>
			<template v-if="regions.length > 1">
				<Button variant="ghost" size="sm" type="button" :disabled="at === 0" data-area="previous" @click="at -= 1">Previous area</Button>
				<Button variant="ghost" size="sm" type="button" :disabled="at === regions.length - 1" data-area="next" @click="at += 1">Next area</Button>
			</template>
			<span class="text-muted-foreground" role="status" data-area-count>Area {{ at + 1 }} of {{ regions.length + leftOut }}</span>
		</div>
		<p class="text-muted-foreground" data-measured><template v-if="SIDES.some(({ id }) => urls[id] && !failed[id])">The dashed outline marks the changed area. </template>{{ regionText(regions[at], at) }}. Pixel difference {{ ratio ?? 'not measured' }}, {{ heightChange(sizes) }}. A difference measures change. It does not decide acceptance.</p>
		<p v-if="leftOut" class="text-muted-foreground" data-left-out>{{ leftOut }} {{ leftOut === 1 ? 'area is' : 'areas are' }} not shown: past the limit of 50, not readable, or outside the image.</p>
	</section>
</template>
