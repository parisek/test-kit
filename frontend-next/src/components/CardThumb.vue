<script setup>
// The thumbnail of a decision card (DESIGN.md, Decision card). An image that does not load leaves no space.
import { ref, watch } from 'vue';

const props = defineProps({ thumb: { type: Object, required: true } });
const state = ref(null);
watch(() => props.thumb.src, () => { state.value = null; });
</script>

<template>
	<span v-if="state !== 'failed'" class="tk-thumb" data-card-thumb><img :src="thumb.src" :alt="thumb.alt" :style="{ objectPosition: thumb.position }" width="64" height="40" loading="lazy" decoding="async" :class="{ loaded: state === 'loaded' }" @load="state = 'loaded'" @error="state = 'failed'"></span>
</template>
