<script setup>
// Counts in one line, each with its verdict color; a count of zero is muted (DESIGN.md "Color", Counts).
defineProps({ parts: { type: Array, required: true } });
</script>

<template>
	<template v-for="(part, i) in parts" :key="i">{{ i ? ' · ' : '' }}<span class="tk-count" :data-status="part.status" :data-zero="part.value === 0 ? 'true' : undefined">{{ part.text }}</span></template>
</template>
