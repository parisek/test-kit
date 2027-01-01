<script setup>
// What changed in an item, with the size label of R8.18 (`changeLabel` of state/card-model.js). Only text nodes.
import { SIZE_TITLE } from '../state/card-model.js';

defineProps({ change: { type: Object, required: true } });
</script>

<template>{{ change.text }}<span v-if="change.size" :title="SIZE_TITLE" data-size-label>{{ change.text ? ' · ' : '' }}size</span></template>
