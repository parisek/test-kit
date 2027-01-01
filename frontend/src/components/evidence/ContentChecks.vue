<script setup>
// Content evidence (R10.30, R7.1): each enabled check with its result on A and on B. The checks ran on the stored page, so
// no new capture is behind them. Report data is untrusted: only text nodes.
import { computed } from 'vue';
import { contentRows, missingChecks } from '../../state/detail-model.js';
import ContentCheck from './ContentCheck.vue';
import { Alert, AlertDescription } from '../ui/alert';

defineOptions({ inheritAttrs: false });
const props = defineProps({ data: { type: Object, required: true }, sides: { type: Object, required: true }, report: { type: Object, default: null }, artifact: { type: Object, default: null } });
const rows = computed(() => contentRows(props.data, props.artifact?.state));
const loud = computed(() => rows.value.filter((row) => !row.quiet));
const quiet = computed(() => rows.value.filter((row) => row.quiet));
const missing = computed(() => missingChecks(props.report, props.artifact, props.data));
</script>

<template>
	<p class="tk-muted" data-content-note>The checks read the stored page of each side. Only the findings of B count for the result. Version of the checks: {{ data.checkVersion }}.</p>
	<Alert class="mb-4" v-if="data.incomplete" role="status" data-content-incomplete><AlertDescription><p>Some checks are incomplete. An incomplete check does not prove that the page is right.</p></AlertDescription></Alert>
	<p v-if="missing === null" class="tk-muted" data-content-unknown>The report does not record which content checks the run selected{{ rows.length ? '' : ', and the comparison holds no result' }}.</p>
	<p v-else-if="!rows.length && !missing.length" class="tk-muted" data-content-none>The run selected no content check, so there is no result.</p>
	<section v-for="check in missing ?? []" :key="check.id" class="tk-detail-part" :data-content-missing="check.id">
		<h3>{{ check.title }} <span class="tk-record tk-muted">{{ check.id }}</span></h3>
		<p><strong class="tk-incomplete">missing</strong> <span class="tk-muted">The run selected this check, and the comparison holds no result of it. This is not a verdict.</span></p>
	</section>
	<ContentCheck v-for="row in loud" :key="row.id" :row="row" :sides="sides" />
	<!-- R8.6, PRODUCT.md: exceptions first. The completed checks without a finding fold behind their count. -->
	<details v-if="quiet.length" class="tk-folded" data-content-quiet>
		<summary>{{ quiet.length }} {{ quiet.length === 1 ? 'check' : 'checks' }} without a finding</summary>
		<ContentCheck v-for="row in quiet" :key="row.id" :row="row" :sides="sides" />
	</details>
</template>
