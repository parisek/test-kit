<script setup>
// The rest of the check list of an item (R10.30, R8.6, R8.7), below its findings: the state of each lint or accessibility
// result, the checks of the catalog with a finding on the item and their count, and the other checks, folded. Report data is
// untrusted: only text nodes.
defineProps({ lines: { type: Array, required: true }, catalog: { type: Object, required: true },
	// The sentence for a list without a finding: it names the checks and the place that the list covers.
	none: { type: String, default: 'No check of the catalog has a finding on this item.' } });
</script>

<template>
	<ul v-if="lines.length" class="tk-check-rows" aria-label="Results of the checks" data-absolute-results>
		<li v-for="line in lines" :key="line.key" :data-absolute="line.key"><span>{{ line.label }}</span><span :class="line.incomplete ? 'tk-incomplete' : 'tk-muted'">{{ line.text }}</span><span v-if="line.diagnostic" class="tk-muted">{{ line.diagnostic }}</span></li>
	</ul>
	<p v-if="catalog.other.length && !catalog.fired.length" class="tk-muted" data-no-finding>{{ none }} Read the state of each check before you read this as a pass.</p>
	<template v-for="(rows, name) in { fired: catalog.fired, other: catalog.other }" :key="name">
		<component :is="name === 'other' ? 'details' : 'div'" v-if="rows.length" :class="{ 'tk-folded': name === 'other' }" :data-catalog="name">
			<summary v-if="name === 'other'">Checks without a finding or switched off: {{ rows.length }}</summary>
			<ul class="tk-check-rows" :aria-label="name === 'other' ? 'Checks without a finding or switched off' : 'Checks with a finding'">
				<li v-for="row in rows" :key="row.id" :data-catalog-check="row.id"><span>{{ row.title }} <span class="tk-record tk-muted">{{ row.id }}</span></span><span class="tk-muted">{{ row.layer }} layer</span><span :class="{ 'tk-incomplete': row.incomplete }">{{ row.word }}</span><span v-for="(rule, i) in row.overrides" :key="i" class="tk-muted" data-override>Switched off<template v-if="rule.kinds"> for {{ rule.kinds }}</template>. {{ rule.reason ? `Reason: ${rule.reason}` : 'No reason recorded.' }}<template v-if="rule.owner"> Owner: {{ rule.owner }}.</template></span></li>
			</ul>
		</component>
	</template>
</template>
