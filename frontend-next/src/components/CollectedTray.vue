<script setup>
// Collected (R10.42, DESIGN.md "Collected tray"): what the person copied in this page view, by kind, with "Copy all".
// It lives in the memory of the page only; a reload empties it. The lines were built by state/commands.js.
import { computed, ref, watch } from 'vue';
import { collectedText, linesText } from '../state/commands.js';

const props = defineProps({ entries: { type: Array, required: true } });
const lines = computed(() => props.entries.flatMap((entry) => entry.lines));
const status = ref(null);
// The count of the last copy says nothing about an entry that came after it.
watch(lines, () => { status.value = null; });
const copyAll = async () => {
	try {
		await navigator.clipboard.writeText(lines.value.join('\n'));
		status.value = `Copied ${linesText(lines.value.length)}.`;
	} catch {
		status.value = 'The browser refused the copy. Select the text below and copy it.';
	}
};
</script>

<template>
	<section class="tk-collected" aria-labelledby="tk-collected" data-collected>
		<h2 id="tk-collected">Collected</h2>
		<template v-if="entries.length">
			<p class="tk-muted" data-collected-count>{{ collectedText(entries) }}</p>
			<ul class="tk-list">
				<li v-for="(entry, i) in entries" :key="i"><span>{{ entry.label.replace('…', '') }}</span><span class="tk-muted">{{ entry.item }} · {{ linesText(entry.lines.length) }}</span></li>
			</ul>
			<button type="button" class="tk-filter tk-button" data-copy-all @click="copyAll">Copy all</button>
			<pre v-if="status && status.startsWith('The browser')" class="tk-record" tabindex="0">{{ lines.join('\n') }}</pre>
		</template>
		<p v-else class="tk-muted" data-collected-empty>Nothing copied yet. Each decision copies a link or a command and adds it here.</p>
		<p class="tk-muted" role="status" data-collected-status>{{ status ?? 'Collected lives in this page only. A reload empties it.' }}</p>
	</section>
</template>
