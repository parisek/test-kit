<script setup>
// A long list in parts of 50 rows: the count line says how many rows show, and a button shows the next part.
import { computed, ref } from 'vue';

const PART = 50;
const props = defineProps({ items: { type: Array, required: true } });
const limit = ref(PART);
const shown = computed(() => props.items.slice(0, limit.value));
</script>

<template>
	<div>
		<ul class="tk-check-rows tk-layer-rows">
			<li v-for="(item, i) in shown" :key="i"><slot :item="item" /></li>
		</ul>
		<p v-if="items.length > shown.length" class="tk-more">
			<span class="tk-muted" data-part>Showing {{ shown.length }} of {{ items.length }}</span>
			<button type="button" class="tk-filter" data-more @click="limit += PART">Show {{ Math.min(PART, items.length - shown.length) }} more</button>
		</p>
	</div>
</template>
