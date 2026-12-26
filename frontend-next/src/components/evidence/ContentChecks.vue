<script setup>
// Content evidence (R10.4, R7.1): each enabled check with its result on A and on B. The checks ran on the stored page, so
// no new capture is behind them. Report data is untrusted: only text nodes.
import { computed } from 'vue';
import { contentRows, missingChecks } from '../../state/detail-model.js';
import RecordedFacts from './RecordedFacts.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ data: { type: Object, required: true }, sides: { type: Object, required: true }, report: { type: Object, default: null }, artifact: { type: Object, default: null } });
const rows = computed(() => contentRows(props.data));
const missing = computed(() => missingChecks(props.report, props.artifact, props.data));
</script>

<template>
	<p class="tk-muted" data-content-note>The checks read the stored page of each side. Only the findings of B count for the result. Version of the checks: {{ data.checkVersion }}.</p>
	<p v-if="data.incomplete" class="tk-notice" role="status" data-content-incomplete>Some checks are incomplete. An incomplete check does not prove that the page is right.</p>
	<p v-if="missing === null" class="tk-muted" data-content-unknown>The report does not record which content checks the run selected{{ rows.length ? '' : ', and the comparison holds no result' }}.</p>
	<p v-else-if="!rows.length && !missing.length" class="tk-muted" data-content-none>The run selected no content check, so there is no result.</p>
	<section v-for="check in missing ?? []" :key="check.id" class="tk-detail-part" :data-content-missing="check.id">
		<h3>{{ check.title }} <span class="tk-record tk-muted">{{ check.id }}</span></h3>
		<p><strong class="tk-incomplete">missing</strong> <span class="tk-muted">The run selected this check, and the comparison holds no result of it. This is not a verdict.</span></p>
	</section>
	<section v-for="row in rows" :key="row.id" class="tk-detail-part" :data-content-check="row.id">
		<h3>{{ row.title }} <span class="tk-record tk-muted">{{ row.id }}</span></h3>
		<div class="tk-detail-sides">
			<div v-for="side in ['a', 'b']" :key="side" :data-side="side">
				<p><span class="tk-muted">{{ side.toUpperCase() }} · {{ sides[side] }}:</span>{{ ' ' }}<strong :class="{ 'tk-incomplete': row[side].incomplete }">{{ row[side].word }}</strong></p>
				<ul v-if="row[side].findings.length" class="tk-plain-list">
					<li v-for="(finding, i) in row[side].findings" :key="i" data-content-finding>
						<p>{{ finding.message }} <span class="tk-muted">{{ finding.severity }}</span></p>
						<div v-for="list in finding.lists" :key="list.side" :data-only-in="list.side">
							<p class="tk-muted">Only in {{ list.side }}:</p>
							<ul class="tk-lines"><li v-for="(line, n) in list.lines" :key="n" class="tk-record">{{ line }}</li></ul>
							<p v-if="list.omitted" class="tk-muted">{{ list.omitted }} more {{ list.omitted === 1 ? 'line is' : 'lines are' }} not in the report.</p>
						</div>
						<RecordedFacts :facts="finding.facts" open />
					</li>
				</ul>
				<p v-if="row[side].omitted" class="tk-incomplete">{{ row[side].omitted }} more {{ row[side].omitted === 1 ? 'finding is' : 'findings are' }} not in the report, so this check is incomplete.</p>
			</div>
		</div>
	</section>
</template>
