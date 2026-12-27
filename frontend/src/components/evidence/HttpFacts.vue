<script setup>
// HTTP evidence (R6.1, R6.13): the final status, the final path and the redirect chain make a finding; the request counts
// change between loads and never do. Report data is untrusted: a path is text, never a link.
import { computed } from 'vue';
import { statusView } from '../../state/detail-model.js';

defineOptions({ inheritAttrs: false });
const props = defineProps({ data: { type: Object, required: true }, sides: { type: Object, required: true } });
const view = computed(() => statusView(props.data));
</script>

<template>
	<p data-status-sentence>{{ view.sentence }}</p>
	<p v-if="view.errors.length" data-status-error>The page answered with an HTTP error on {{ view.errors.join(' and ') }}.</p>
	<div class="tk-table-box" tabindex="0" role="region" aria-label="HTTP facts of both sides">
		<table class="tk-atlas" data-status-table>
			<thead><tr><th scope="col">Fact</th><th scope="col">A · {{ sides.a }}</th><th scope="col">B · {{ sides.b }}</th><th scope="col">Result</th></tr></thead>
			<tbody>
				<tr v-for="row in [...view.rows, ...view.counts]" :key="row.key" :data-status-row="row.key">
					<th scope="row">{{ row.label }}</th>
					<td v-for="side in ['a', 'b']" :key="side" class="tk-wrap tk-record"><span v-for="(value, i) in row[side]" :key="i" class="tk-kind">{{ value }}</span></td>
					<td><strong v-if="row.differs">different</strong><span v-else class="tk-muted">{{ view.compared.includes(row.key) ? 'same' : 'not compared' }}</span></td>
				</tr>
			</tbody>
		</table>
	</div>
	<p class="tk-muted" data-status-note>Request counts change between loads, so they never make a finding.</p>
</template>
