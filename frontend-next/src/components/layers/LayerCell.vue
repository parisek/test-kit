<script setup>
// The words of one cell of a site layer (R10.85): a class with its dot, or a fact without a class. Text nodes only.
defineProps({ view: { type: Object, required: true } });
</script>

<template>
	<span v-if="view.kind === 'class'" class="tk-verdict" :data-status="view.status"><span class="tk-dot" aria-hidden="true"></span>{{ view.word }}</span>
	<span v-else :class="{ 'tk-muted': view.kind === 'no-data' }">{{ view.word }}</span>
	<span v-if="view.incomplete" class="tk-incomplete" :title="view.incomplete"> incomplete</span>
	<span v-if="view.note" class="tk-muted"> {{ view.note }}</span>
</template>
