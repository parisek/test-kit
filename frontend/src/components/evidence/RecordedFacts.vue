<script setup>
// The facts that a check or a step recorded, each with its name: the viewer shows no raw JSON (PRODUCT.md, DESIGN.md).
// A few facts show at once; a longer list folds. Report data is untrusted: only text nodes.
import { computed } from 'vue';

const props = defineProps({ facts: { type: Object, required: true }, open: { type: Boolean, default: false } });
const FEW = 6;
const few = computed(() => props.open && props.facts.rows.length <= FEW && !props.facts.omitted);
</script>

<template>
	<component :is="few ? 'div' : 'details'" v-if="facts.rows.length" :class="{ 'tk-folded': !few }" data-recorded>
		<summary v-if="!few">Recorded facts</summary>
		<dl class="tk-facts tk-facts-small">
			<template v-for="(fact, i) in facts.rows" :key="i"><dt>{{ fact.name }}</dt><dd class="tk-record tk-exact">{{ fact.value }}</dd></template>
		</dl>
		<p v-if="facts.omitted" class="tk-muted" data-recorded-omitted>{{ facts.omitted }} more {{ facts.omitted === 1 ? 'fact is' : 'facts are' }} in the stored comparison file.</p>
	</component>
</template>
