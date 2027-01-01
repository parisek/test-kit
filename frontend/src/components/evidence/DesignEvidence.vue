<script setup>
// The Design tab (R10.35): the design file and the site as Overlay or Side by side, and "Show parts" with the layout parts of
// R6.15. The images are the screenshots of the cell (R8.15). Report data is untrusted: only text nodes.
import { computed, ref } from 'vue';
import { designSides } from '../../state/evidence-model.js';
import EvidenceDetail from './EvidenceDetail.vue';
import ScreenshotComparison from './ScreenshotComparison.vue';
import { Button } from '../ui/button';

const props = defineProps({
	report: { type: Object, required: true }, targetId: { type: String, required: true }, viewportId: { type: String, required: true }, item: { type: String, required: true },
	layout: { type: Object, default: null }, screenshot: { type: Object, default: null }, source: { type: String, required: true }, sides: { type: Object, required: true },
});
const VIEWS = [{ id: 'side-by-side', label: 'Side by side' }, { id: 'overlay', label: 'Overlay' }];
const view = ref('side-by-side');
const parts = ref(true);
const design = computed(() => designSides(props.report));
const named = computed(() => Object.fromEntries(['a', 'b'].map((side) => [side, design.value[side] ? `${props.sides[side]} (design file)` : props.sides[side]])));
</script>

<template>
	<section class="tk-detail" aria-label="Design evidence" data-design>
		<ScreenshotComparison v-if="screenshot" :screenshot="screenshot" :source="source" :item="item" :viewport-id="viewportId" :sides="named" :limit="report.meta?.matchBelow ?? null" :mode="view" :modes="[]">
			<template #modes="{ view: shown }">
				<div class="tk-segments" role="group" aria-label="Design view">
					<Button :variant="entry.id === shown ? 'secondary' : 'ghost'" size="sm" v-for="entry in VIEWS" :key="entry.id" type="button" :aria-pressed="entry.id === shown ? 'true' : 'false'" :data-design-view="entry.id" @click="view = entry.id">{{ entry.label }}</Button>
				</div>
			</template>
		</ScreenshotComparison>
		<p v-else class="tk-muted" data-design-no-image>This run compared no screenshot of the cell, so there is no image to lay over the other.</p>
		<section v-if="layout" class="tk-detail-part" aria-labelledby="tk-parts-title" data-design-parts>
			<h2 id="tk-parts-title">Parts</h2>
			<label class="tk-toggle"><input v-model="parts" type="checkbox" data-show-parts> Show parts</label>
			<EvidenceDetail v-if="parts" :report="report" :target-id="targetId" :viewport-id="viewportId" kind="layout" label="Layout parts" :artifact="layout" :source="source" :sides="named" />
		</section>
		<p v-else class="tk-muted" data-design-no-parts>This run compared no layout parts of this item. The config names the parts, and a design side of files or Figma has images only.</p>
	</section>
</template>
