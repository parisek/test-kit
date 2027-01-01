<script setup>
// The ratio scale of DESIGN.md (R10.81): a logarithmic line from 1 to 21, grey below the limit of the text size, with the
// lowest ratio. The text next to it says both values.
import { ratioAt } from '../../state/layer-model.js';

defineProps({
	ratio: { type: Number, default: null },
	limit: { type: Number, default: null },
});
</script>

<template>
	<span class="tk-ratio" data-ratio-scale>
		<span class="tk-record tk-muted" aria-hidden="true">1</span>
		<svg class="tk-scale" aria-hidden="true" focusable="false">
			<line class="tk-scale-base" x1="0" x2="100%" y1="50%" y2="50%" />
			<template v-if="limit !== null">
				<rect class="tk-scale-below" x="0" y="25%" :width="`${ratioAt(limit)}%`" height="50%" />
				<line class="tk-scale-budget" :x1="`${ratioAt(limit)}%`" :x2="`${ratioAt(limit)}%`" y1="0" y2="100%" />
			</template>
			<line v-if="ratio !== null" class="tk-scale-value" :x1="`${ratioAt(ratio)}%`" :x2="`${ratioAt(ratio)}%`" y1="0" y2="100%" />
		</svg>
		<span class="tk-record tk-muted" aria-hidden="true">21</span>
	</span>
</template>
