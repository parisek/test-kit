<script setup>
// The notes of an item of the review screen and of Evidence: the cause when known, the standing known difference that explains
// it (R9.15) and the capture warnings of its cell (R5.11). Report data is untrusted: only text nodes.
// `cell` false leaves out the capture warnings, where another block shows them. `signals` false leaves out the availability
// and the size of the cell (R8.18), which Evidence shows in its own lines.
import { computed } from 'vue';
import { availabilitySignal, causeLines, cellWarnings, sizeSignal, standingNotes } from '../state/card-model.js';

const props = defineProps({ report: { type: Object, required: true }, item: { type: Object, required: true }, cell: { type: Boolean, default: true }, signals: { type: Boolean, default: true } });
const causes = computed(() => causeLines(props.report, props.item));
const standing = computed(() => standingNotes(props.report, props.item).notes);
const warnings = computed(() => (props.cell ? cellWarnings(props.report, props.item) : null));
const availability = computed(() => (props.signals ? availabilitySignal(props.report, props.item) : null));
const size = computed(() => (props.signals ? sizeSignal(props.report, props.item) : null));
</script>

<template>
	<div v-if="causes || standing.length || warnings || availability || size" class="tk-notes tk-muted" data-item-notes>
		<p v-if="availability" :title="availability.title" data-availability-signal>{{ availability.text }}</p>
		<p v-if="size" class="tk-record" data-size-signal>{{ size }}</p>
		<p v-for="(line, i) in causes ?? []" :key="i" data-cause>{{ line }}</p>
		<template v-for="note in standing" :key="note.id">
			<p data-standing>{{ note.line }} · {{ note.cause }}<template v-if="note.due"> · <strong>review due</strong></template></p>
			<p data-standing-reason>{{ note.reason }} · Owner: {{ note.owner }} · Record: {{ note.ref }}</p>
		</template>
		<p v-if="warnings" data-cell-warnings>Capture warnings: <span class="tk-record">{{ warnings }}</span></p>
	</div>
</template>
