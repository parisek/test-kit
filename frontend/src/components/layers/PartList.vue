<script setup>
// A long list in parts of 50 rows: the count line says how many rows show, and a button shows the next part.
import { computed, nextTick, ref } from 'vue';
import { Button } from '../ui/button';

const PART = 50;
const props = defineProps({ items: { type: Array, required: true } });
const limit = ref(PART);
const shown = computed(() => props.items.slice(0, limit.value));
const list = ref(null);
// The last part takes the button away: the focus then moves to the first new row, not to the page (PRODUCT.md, Accessibility).
async function more(event) {
	const first = shown.value.length;
	const button = event.currentTarget;
	const hadFocus = document.activeElement === button;
	limit.value += PART;
	await nextTick();
	if (hadFocus && !button.isConnected) list.value?.children[first]?.focus();
}
// A key that moves through the rows shows the part that holds the next row.
defineExpose({ async reveal(index) { while (index >= limit.value) limit.value += PART; await nextTick(); } });
</script>

<template>
	<div>
		<ul ref="list" class="tk-check-rows tk-layer-rows">
			<li v-for="(item, i) in shown" :key="i" :tabindex="i >= PART ? -1 : undefined"><slot :item="item" /></li>
		</ul>
		<p v-if="items.length > PART" class="tk-more">
			<span class="tk-muted" role="status" data-part>Showing {{ shown.length }} of {{ items.length }}</span>
			<Button variant="outline" size="sm" v-if="items.length > shown.length" type="button" data-more @click="more">Show {{ Math.min(PART, items.length - shown.length) }} more</Button>
		</p>
	</div>
</template>
