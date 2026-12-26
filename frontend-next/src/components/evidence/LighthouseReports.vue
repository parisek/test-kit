<script setup>
// The raw Lighthouse reports of both sides (R10.34). The report index names them, so they show also when the comparison
// file is missing. Links go only into the folder of the report. The server sends an HTML report as a download.
import { computed } from 'vue';
import { sameOriginUrl } from '../../../../src/report/safe.js';
import { rawReports } from '../../state/detail-model.js';

const props = defineProps({ artifact: { type: Object, default: null }, source: { type: String, required: true } });
const raw = computed(() => rawReports(props.artifact, (src) => sameOriginUrl(src, props.source)));
const without = computed(() => ['a', 'b'].filter((side) => !raw.value.some((row) => row.side === side)));
</script>

<template>
	<section class="tk-detail-part" data-speed-reports>
		<h3>Lighthouse reports</h3>
		<p v-if="raw.length" class="tk-muted">Download an HTML report and open it locally. Each one is one measured run.</p>
		<p v-for="row in raw" :key="row.key" class="tk-detail-files"><span class="tk-muted">{{ row.name }}:</span><a v-if="row.html" :href="row.html" :download="`${row.file}.html`">HTML</a><a v-if="row.json" :href="row.json" :download="`${row.file}.json`">JSON</a></p>
		<p v-for="side in without" :key="side" class="tk-muted" :data-no-reports="side">The report names no Lighthouse report of {{ side.toUpperCase() }}.</p>
	</section>
</template>
