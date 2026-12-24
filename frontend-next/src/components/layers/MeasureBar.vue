<script setup>
// The measure bar of DESIGN.md (R10.82): bar = range of the samples, solid line = median, dashed line = budget. The text
// says every value, so the drawing is hidden from assistive technology. SVG attributes only: the CSP allows no inline style.
import { computed } from 'vue';
import { formatMeasure, measureScale, metricLabel } from '../../state/layer-model.js';

// `apart`: the two sides are not compared (R6.9, R6.10), so each side has its own scale and the bars cannot be read together.
const props = defineProps({
	measure: { type: Object, required: true },
	apart: { type: Boolean, default: false },
});
const sides = computed(() => {
	const { a, b, budget } = props.measure;
	const shared = measureScale([a, b], budget);
	return [['A', a], ['B', b]].map(([name, range], i) => ({ name, range, scale: props.apart ? measureScale([range], budget) : { bars: [shared.bars[i]], budget: shared.budget } }));
});
const show = (value) => formatMeasure(props.measure.metric, value);
</script>

<template>
	<div class="tk-measure" :data-metric="measure.metric">
		<span>{{ metricLabel(measure.metric) }}</span>
		<span v-if="measure.budget !== null" class="tk-muted" data-budget> budget {{ show(measure.budget) }}</span>
		<div v-for="{ name, range, scale } in sides" :key="name" class="tk-measure-side" :data-measure-side="name">
			<span class="tk-muted">{{ name }}</span>
			<template v-if="range">
				<svg class="tk-scale" aria-hidden="true" focusable="false">
					<line class="tk-scale-base" x1="0" x2="100%" y1="50%" y2="50%" />
					<rect class="tk-scale-range" :x="`${scale.bars[0].from}%`" y="25%" :width="`${scale.bars[0].width}%`" height="50%" />
					<line class="tk-scale-value" :x1="`${scale.bars[0].median}%`" :x2="`${scale.bars[0].median}%`" y1="0" y2="100%" />
					<line v-if="scale.budget !== null" class="tk-scale-budget" :x1="`${scale.budget}%`" :x2="`${scale.budget}%`" y1="0" y2="100%" />
				</svg>
				<span class="tk-record">median {{ show(range.median) }}, range {{ show(range.min) }} to {{ show(range.max) }}</span>
			</template>
			<span v-else class="tk-muted">not recorded</span>
		</div>
	</div>
</template>
