<script setup>
import { computed } from 'vue';
const props = defineProps({ text: { type: String, default: '' } });
const tone = computed(
	() =>
		({
			match: 'badge-match',
			explained: 'badge-explained',
			// R9.15: a standing known difference is its own state of the explained class, in the same color.
			'explained (standing)': 'badge-explained',
			unexplained: 'badge-unexplained',
			// DESIGN.md: a measurement state that is not complete is amber, never red.
			failed: 'badge-incomplete',
			missing: 'badge-incomplete',
			incompatible: 'badge-incomplete',
			oracle: 'badge-oracle',
		})[props.text] ?? 'text-ui-muted',
);
</script>
<template>
	<span
		:class="tone"
		class="status-badge inline-flex max-w-full rounded-ui-pill border border-ui-border px-2 py-0.5 text-xs font-medium break-words"
		>{{ text }}</span
	>
</template>
