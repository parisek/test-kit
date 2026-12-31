<script setup>
// What is different where a check fails (R9.24, R10.33, R10.44; DESIGN.md "What is different table"): the facts that differ
// between the failing and the matching cells, from `useSteps`. Report and sidecar data is untrusted: only text nodes.
import { EXCEPTIONS_NOTE } from '../../../src/report/exceptions.js';
import CountParts from './CountParts.vue';
import { Alert, AlertDescription } from './ui/alert';

defineProps({ facts: { type: Object, default: null }, steps: { type: Object, default: null } });
</script>

<template>
	<template v-if="facts">
		<p class="tk-muted" data-correlation>{{ EXCEPTIONS_NOTE }}</p>
		<p v-if="steps?.status === 'loading'" class="tk-muted" role="status" data-steps="loading">Reading the behavior steps.</p>
		<Alert class="mb-4" v-else-if="steps?.unread" role="status" data-steps="unread"><AlertDescription><p>The steps of {{ steps.unread }} {{ steps.unread === 1 ? 'cell' : 'cells' }} were not read, so these facts can differ from the answer of the query for this check.</p></AlertDescription></Alert>
		<dl v-if="facts.facts.length" class="tk-facts" data-facts>
			<template v-for="fact in facts.facts" :key="fact.name">
				<dt :data-fact="fact.name">{{ fact.label }}</dt>
				<dd>
					<p v-for="(value, i) in fact.values" :key="i"><span :class="value.recorded ? 'tk-record' : 'tk-muted'">{{ value.text }}</span> <span class="tk-muted"><CountParts :parts="value.counts" /></span></p>
					<p v-if="fact.omitted" class="tk-muted">{{ fact.omitted }}</p>
				</dd>
			</template>
		</dl>
		<p v-else class="tk-muted" data-facts-none>No fact of the report differs between the failing and the matching cells.</p>
		<p v-if="facts.same" class="tk-muted" data-facts-same>The same in both groups: {{ facts.same }}.</p>
		<p v-if="facts.empty" class="tk-muted" data-facts-empty>No value in the compared cells, so nothing to say: {{ facts.empty }}.</p>
	</template>
	<slot v-else><p class="tk-muted" data-nothing-to-compare>There is nothing to compare: the check needs a cell that fails and a cell that matches.</p></slot>
</template>
