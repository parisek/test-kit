<script setup>
import { computed } from 'vue';
import { targetClass, targetState, findingIsExplained } from '../../../src/report/classify.js';
import Badge from './Badge.vue';
const props = defineProps({ report: Object, targetId: String, viewportId: String, source: String, targets: Array, filters: Object });
const emit = defineEmits(['action']);
const groups = computed(() => {
	const map = new Map();
	for (const finding of props.report.findings) {
		if (props.targets && !props.targets.some((target) => target.id === finding.targetId)) continue;
		const knownCause = props.report.causes.some((cause) => cause.id === finding.causeId);
		const causeFilter = props.filters?.cause ?? 'all';
		if (causeFilter !== 'all' && !(causeFilter === 'unknown' ? !knownCause : 'cause:' + finding.causeId === causeFilter)) continue;
		const id = knownCause ? finding.causeId : null;
		if (!map.has(id)) map.set(id, []);
		map.get(id).push(finding);
	}
	return [...map].map(([id, findings]) => ({
		id,
		findings,
		places: byPlace(findings),
		cause: props.report.causes.find((item) => item.id === id),
	}));
});
// #474 point 6: one heading for each target and viewport, in report order.
function byPlace(findings) {
	const map = new Map();
	for (const finding of findings) {
		const key = JSON.stringify([finding.targetId ?? null, finding.viewportId ?? null]);
		if (!map.has(key)) map.set(key, { key, targetId: finding.targetId, viewportId: finding.viewportId, findings: [] });
		map.get(key).findings.push(finding);
	}
	return [...map.values()];
}
const label = (kind) => ({ screenshot: 'Screenshot', html: 'HTML', status: 'Status', behavior: 'Behavior', content: 'Content', lighthouse: 'Lighthouse', a11y: 'Accessibility', lint: 'Lint' })[kind] ?? 'Evidence';
const targetFor = (finding) => props.report.entries.find((item) => item.id === finding.targetId);
</script>
<template>
	<p v-if="!groups.length" class="text-sm text-ui-muted">
		No findings in this selection. Check the global measurement states before drawing a conclusion.
	</p>
	<section
		v-for="group in groups"
		:key="group.id == null ? 'no-cause' : 'cause:' + group.id"
		class="finding-card min-w-0 rounded-ui-panel border border-ui-border bg-ui-surface p-5"
	>
		<div class="flex flex-wrap items-center gap-2">
			<h2 class="text-lg font-semibold break-words">{{ group.cause?.title ?? 'No recorded cause' }}</h2>
			<span class="finding-count">{{ group.findings.length }} {{ group.findings.length === 1 ? 'finding' : 'findings' }}</span><Badge :text="group.findings.every(finding => findingIsExplained(report, finding)) ? 'explained' : 'unexplained'" />
		</div>
		<p v-if="group.cause?.detail" class="mt-2 text-sm break-words">{{ group.cause.detail }}</p>
		<div v-for="place in group.places" :key="place.key" class="finding-place mt-4 border-t border-ui-border pt-3">
			<div v-if="targetFor(place)" class="flex flex-wrap items-center gap-2">
				<h3 class="font-medium break-words">{{ targetFor(place).title ?? targetFor(place).id }} · {{ place.viewportId ?? 'all viewports' }}</h3>
				<Badge :text="targetClass(report, targetFor(place)) ?? 'unclassified'" /><Badge :text="targetState(targetFor(place))" />
			</div>
			<div v-for="(finding, index) in place.findings" :key="finding.id ?? index" class="finding-row mt-3">
				<div class="flex flex-wrap items-center gap-2"><Badge :text="finding.artifact ?? 'Evidence'" /><span class="text-sm text-ui-muted">{{ finding.message ?? 'A difference needs review.' }}</span></div>
				<button
					v-if="targetFor(finding)"
					class="mt-1 text-left text-sm underline focus-visible:outline-ui-focus"
					@click="emit('action', 'evidence', { targetId: finding.targetId, viewportId: finding.viewportId, artifact: finding.artifact, findingId: finding.id })"
				>Open {{ label(finding.artifact) }} evidence</button>
				<details class="technical-details"><summary>Technical details</summary><pre>{{ JSON.stringify(finding, null, 2) }}</pre></details>
			</div>
		</div>
	</section>
</template>
