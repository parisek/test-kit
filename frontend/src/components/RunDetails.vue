<script setup>
// "Run details" in the context column (DESIGN.md "Layout", R10.21): the runs, the scope lists and the capture problems of
// a report. Each list is folded behind its count. Report data is untrusted: only text nodes, no link from the report.
import { computed } from 'vue';
import PartList from './layers/PartList.vue';
import { captureNotes, noiseFloor, runFacts, scopeRows } from '../state/run-details.js';
import { formatDuration, formatRatio } from '../state/runs-model.js';
import { localTime } from '../state/time.js';
const props = defineProps({ report: { type: Object, required: true } });
const runs = computed(() => runFacts(props.report));
const scope = computed(() => scopeRows(props.report));
const floor = computed(() => noiseFloor(props.report));
const notes = computed(() => captureNotes(props.report));
// R10.21: a value that the report does not hold names what adds it. A run without a measurement has null (R6.41).
const runTime = (ms) => (ms === undefined ? 'not in this report: a comparison that writes schema version 4 adds it (R6.41)' : ms === null ? 'not measured' : formatDuration(ms));
const ABSENT = 'not in this report: a report made from stored runs adds it';
const NO_HASH = 'not in this report: a comparison that writes schema version 4 adds it (R9.28)';
</script>

<template>
	<section aria-labelledby="tk-run-details" data-run-details>
		<h2 id="tk-run-details">Run details</h2>
		<template v-for="run in runs" :key="run.part">
			<h3>{{ run.part }}</h3>
			<dl class="tk-facts" data-run-facts>
				<dt>Side</dt><dd>{{ run.side ?? ABSENT }}</dd>
				<template v-if="run.label"><dt>Label</dt><dd>{{ run.label }}</dd></template>
				<dt>State</dt><dd>{{ run.state ?? ABSENT }}</dd>
				<dt>Captured</dt><dd class="tk-record" :title="run.at ?? undefined">{{ run.at ? localTime(run.at) : ABSENT }}</dd>
				<dt>Run time</dt><dd class="tk-record" data-run-duration>{{ runTime(run.durationMs) }}</dd>
				<dt>Run</dt><dd class="tk-record" data-run-id>{{ run.id }}</dd>
			</dl>
			<details class="tk-folded" data-run-settings>
				<summary :aria-label="`Settle recipe and tools, ${run.part}`">Settle recipe and tools</summary>
				<dl class="tk-facts tk-facts-stacked">
					<dt>{{ run.ownTools || !run.tools.length ? 'Tools' : 'Tools of the whole report' }}</dt><dd class="tk-record">{{ run.tools.length ? run.tools.join(', ') : ABSENT }}</dd>
					<dt>Settings hash</dt><dd class="tk-record">{{ run.settingsHash ?? NO_HASH }}</dd>
				</dl>
				<h4>Settle recipe</h4>
				<dl v-if="run.settle.length" class="tk-facts tk-facts-stacked" data-settle>
					<template v-for="(row, i) in run.settle" :key="i"><dt>{{ row.name }}</dt><dd v-for="(value, j) in row.values" :key="j" class="tk-record">{{ value }}</dd></template>
				</dl>
				<p v-else class="tk-muted" data-no-settle>{{ run.design ? 'None: an imported design uses no settle recipe.' : ABSENT }}</p>
				<template v-if="run.overrides.length">
					<h4>Settle recipe of single targets</h4>
					<PartList :items="run.overrides" data-settle-targets>
						<template #default="{ item }"><span>{{ item.name }}</span> <div class="tk-record"><div v-for="(value, j) in item.values" :key="j" data-value>{{ value }}</div></div></template>
					</PartList>
				</template>
			</details>
		</template>
		<dl v-if="floor !== undefined" class="tk-facts" data-noise-floor>
			<dt>Noise floor</dt><dd>{{ floor === null ? 'not measured, so every pixel difference is a finding' : formatRatio(floor) }}</dd>
		</dl>
		<details v-if="scope.length" class="tk-folded" data-scope-details>
			<summary>Scope details</summary>
			<dl class="tk-facts tk-facts-stacked">
				<template v-for="row in scope" :key="row.name"><dt>{{ row.name }}</dt><dd class="tk-record">{{ row.value }}</dd></template>
			</dl>
		</details>
		<details v-for="note in notes" :key="note.id" class="tk-folded" :data-capture-note="note.id">
			<summary>{{ note.title }}</summary>
			<p v-if="note.note" class="tk-muted">{{ note.note }}</p>
			<PartList v-if="note.items.length" :items="note.items">
				<template #default="{ item }"><span>{{ item.place }}</span> <span class="tk-record">{{ item.text }}</span></template>
			</PartList>
		</details>
	</section>
</template>
