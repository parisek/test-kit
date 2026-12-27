<script setup>
// One normalization rule of the HTML evidence (R8.4, R8.6), with its uses and its evidence. Only text nodes.
defineProps({ rule: { type: Object, required: true } });
</script>

<template>
	<li :data-rule="rule.id"><strong>{{ rule.id }}</strong> <span class="tk-muted">{{ rule.fired ? (rule.uses ? `used ${rule.uses} ×` : 'used') : 'not used' }}</span><p v-if="rule.reason" class="tk-incomplete" data-rule-reason>{{ rule.reason }}</p><p v-if="rule.text">{{ rule.text }}</p><p v-if="rule.evidence" class="tk-muted">Evidence: {{ rule.evidence }}</p></li>
</template>
