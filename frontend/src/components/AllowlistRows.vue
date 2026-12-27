<script setup>
// The allowlist entries of an item (R9.12; docs/viewer-workflow.md, "Checks list"), below its check list on the
// Evidence and the Page screen. Report data is untrusted text: only text nodes.
defineProps({ items: { type: Array, required: true } });
</script>

<template>
	<h3 class="tk-checks-label">Allowlist · {{ items.length }}</h3>
	<ul class="tk-check-rows" aria-label="Allowlist" data-allowlist>
		<li v-for="entry in items" :key="entry.key" data-allowlist-entry>
			<span>{{ entry.title }} <span class="tk-record tk-muted">{{ entry.checkId }}</span></span>
			<span class="tk-record tk-muted">{{ entry.status }}</span>
			<span class="tk-muted">Reason: {{ entry.reason }} Owner: {{ entry.owner }}.<template v-if="entry.expires"> Expires: {{ entry.expires }}.</template></span>
			<span v-if="entry.diagnostic" class="tk-muted">{{ entry.diagnostic }}</span>
			<span class="tk-record tk-muted" :title="entry.fingerprint">{{ entry.print }}</span>
		</li>
	</ul>
</template>
