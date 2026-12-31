<script setup>
// Speed evidence (R10.34, DESIGN.md "Measure bar"): each metric with the range, the median and the budget of both sides. Two
// environments are never compared (R6.10): each side then stands apart, and no change shows. Report data is untrusted:
// only text nodes.
import { computed } from 'vue';
import { speedView } from '../../state/detail-model.js';
import { metricLabel } from '../../state/layer-model.js';
import MeasureBar from '../layers/MeasureBar.vue';
import { Alert, AlertDescription } from '../ui/alert';

defineOptions({ inheritAttrs: false });
const props = defineProps({ data: { type: Object, required: true }, sides: { type: Object, required: true } });
const view = computed(() => speedView(props.data));
</script>

<template>
	<Alert class="mb-4" v-if="view.apart" role="status" data-speed-apart><AlertDescription><p>{{ view.apart }} The values of each side stand apart, each on its own scale.</p></AlertDescription></Alert>
	<p v-else data-speed-note>A change counts only when it is larger than the noise, the wider range of the two sides.</p>
	<p class="tk-muted" data-speed-settings>Measured on this machine. <template v-for="row in view.settings" :key="row.side">{{ row.side.toUpperCase() }} · {{ sides[row.side] }}: {{ row.text }}. </template></p>
	<div class="tk-measures" data-speed-metrics>
		<div v-for="row in view.metrics" :key="row.measure.metric" :data-speed-metric="row.measure.metric">
			<MeasureBar :measure="row.measure" :apart="view.apart !== null" />
			<p v-if="row.word" data-speed-change><strong>{{ row.word }}</strong> <span class="tk-record tk-muted">{{ row.change }}</span></p>
			<p v-if="row.over" data-speed-over><strong>B is over the budget.</strong></p>
			<details class="tk-folded"><summary>Samples<span class="sr-only"> of {{ metricLabel(row.measure.metric) }}</span></summary><p v-for="line in row.samples" :key="line" class="tk-record">{{ line }}</p></details>
		</div>
		<MeasureBar v-if="view.weight" :measure="view.weight" :apart="view.apart !== null" />
		<p v-for="line in view.weightRuns" :key="line" class="tk-muted" data-weight-runs>{{ line }}</p>
	</div>
	<p v-for="row in view.elements" :key="row.side" class="tk-muted" :data-speed-element="row.side">LCP element of {{ row.side.toUpperCase() }}: <span class="tk-record">{{ row.element.selector }}</span><template v-if="row.element.label"> “{{ row.element.label }}”</template><template v-if="row.runs">, {{ row.runs }}</template><template v-if="!row.element.agree">. The runs do not agree on it</template>.</p>
	<p v-for="line in view.missing" :key="line" class="tk-muted" data-speed-missing>{{ line }}</p>
	<details v-if="view.blocked.length" class="tk-folded" data-speed-blocked>
		<summary>Blocked requests</summary>
		<p class="tk-muted">The measurement did not load these requests: their origin is not allowed, or a block path stopped them.</p>
		<div v-for="row in view.blocked" :key="row.side">
			<p>{{ row.side.toUpperCase() }}</p>
			<ul class="tk-lines"><li v-for="group in row.groups" :key="`${group.resourceType} ${group.origin}`" class="tk-record">{{ group.count }} × {{ group.resourceType }} · {{ group.origin }}</li></ul>
			<p v-if="row.omitted" class="tk-muted">{{ row.omitted }} more not listed.</p>
		</div>
	</details>
</template>
