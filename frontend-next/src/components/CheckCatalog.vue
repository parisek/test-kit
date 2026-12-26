<script setup>
// The rest of the check list of an item (R10.30, R8.6, R8.7), below its findings: the state of each lint or accessibility
// result, and the checks of the catalog without a finding. Report data is untrusted: only text nodes.
defineProps({ lines: { type: Array, required: true }, catalog: { type: Object, required: true } });
</script>

<template>
	<ul v-if="lines.length" class="tk-check-rows" aria-label="Results of the checks" data-absolute-results>
		<li v-for="line in lines" :key="line.key" :data-absolute="line.key"><span>{{ line.label }}</span><span :class="line.incomplete ? 'tk-incomplete' : 'tk-muted'">{{ line.text }}</span><span v-if="line.diagnostic" class="tk-muted">{{ line.diagnostic }}</span></li>
	</ul>
	<p v-if="catalog.rows.length && !catalog.found" class="tk-muted" data-no-finding>No check of the catalog has a finding here. Read the state of each check before you read this as a pass.</p>
	<details v-if="catalog.rows.length" class="tk-folded" data-other-checks>
		<summary>Checks without a finding or switched off: {{ catalog.rows.length }}</summary>
		<ul class="tk-check-rows">
			<li v-for="row in catalog.rows" :key="row.id" :data-other-check="row.id"><span>{{ row.title }} <span class="tk-record tk-muted">{{ row.id }}</span></span><span class="tk-muted">{{ row.layer }} layer</span><span :class="{ 'tk-incomplete': row.incomplete }">{{ row.word }}</span><span v-if="row.reason" class="tk-muted">Reason: {{ row.reason }}<template v-if="row.owner"> Owner: {{ row.owner }}.</template></span></li>
		</ul>
	</details>
</template>
