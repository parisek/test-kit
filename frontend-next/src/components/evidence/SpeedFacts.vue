<script setup>
// Speed evidence (R10.34, DESIGN.md "Measure bar"): each metric with the range, the median and the budget of both sides. Two
// environments are never compared (R6.10): each side then stands apart, and no change shows. Report data is untrusted:
// only text nodes, and links only into the folder of the report.
import { computed } from 'vue';
import { sameOriginUrl } from '../../../../src/report/safe.js';
import { rawReports, speedView } from '../../state/detail-model.js';
import MeasureBar from '../layers/MeasureBar.vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({ data: { type: Object, required: true }, artifact: { type: Object, default: null }, source: { type: String, required: true }, sides: { type: Object, required: true } });
const view = computed(() => speedView(props.data));
const raw = computed(() => rawReports(props.artifact, (src) => sameOriginUrl(src, props.source)));
</script>

<template>
	<p v-if="view.apart" class="tk-notice" role="status" data-speed-apart>{{ view.apart }} The values of each side stand apart, each on its own scale.</p>
	<p v-else data-speed-note>A change counts only when it is larger than the noise, the wider range of the two sides.</p>
	<p class="tk-muted" data-speed-settings>Measured on this machine. <template v-for="row in view.settings" :key="row.side">{{ row.side.toUpperCase() }} · {{ sides[row.side] }}: {{ row.text }}. </template></p>
	<div class="tk-measures" data-speed-metrics>
		<div v-for="row in view.metrics" :key="row.measure.metric" :data-speed-metric="row.measure.metric">
			<MeasureBar :measure="row.measure" :apart="view.apart !== null" />
			<p v-if="row.word" data-speed-change><strong>{{ row.word }}</strong> <span class="tk-muted">{{ row.change }}</span></p>
			<p v-if="row.over" data-speed-over><strong>B is over the budget.</strong></p>
			<details class="tk-folded"><summary>Samples</summary><p v-for="line in row.samples" :key="line" class="tk-record">{{ line }}</p></details>
		</div>
		<MeasureBar v-if="view.weight" :measure="view.weight" :apart="view.apart !== null" />
	</div>
	<p v-for="row in view.elements" :key="row.side" class="tk-muted" :data-speed-element="row.side">LCP element of {{ row.side.toUpperCase() }}: <span class="tk-record">{{ row.element.selector }}</span><template v-if="row.element.label"> “{{ row.element.label }}”</template><template v-if="!row.element.agree">. The runs do not agree on it</template>.</p>
	<details v-if="view.blocked.length" class="tk-folded" data-speed-blocked>
		<summary>Blocked requests</summary>
		<p class="tk-muted">The measurement did not load these requests: their origin is not allowed, or a block path stopped them.</p>
		<div v-for="row in view.blocked" :key="row.side">
			<p>{{ row.side.toUpperCase() }}</p>
			<ul class="tk-lines"><li v-for="group in row.groups" :key="`${group.resourceType} ${group.origin}`" class="tk-record">{{ group.count }} × {{ group.resourceType }} · {{ group.origin }}</li></ul>
			<p v-if="row.omitted" class="tk-muted">{{ row.omitted }} more not listed.</p>
		</div>
	</details>
	<section v-if="raw.length" class="tk-detail-part" data-speed-reports>
		<h3>Lighthouse reports</h3>
		<p class="tk-muted">Download an HTML report and open it locally. Each one is one measured run.</p>
		<p v-for="row in raw" :key="row.key" class="tk-detail-files"><span class="tk-muted">{{ row.name }}:</span><a v-if="row.html" :href="row.html" :download="`${row.file}.html`">HTML</a><a v-if="row.json" :href="row.json" :download="`${row.file}.json`">JSON</a></p>
	</section>
</template>
