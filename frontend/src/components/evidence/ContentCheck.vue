<script setup>
// One check of the content evidence (R7.1), a row of `contentRows`. Report data is untrusted: only text nodes.
import RecordedFacts from './RecordedFacts.vue';

defineProps({ row: { type: Object, required: true }, sides: { type: Object, required: true } });
</script>

<template>
	<section class="tk-detail-part" :data-content-check="row.id">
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
