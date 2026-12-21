<script setup>
// Run strip (R10.66, DESIGN.md "Run strip"): one mark for each report of the history, oldest at the left, and the
// sentence that names the marks. A mark of a report that holds the scope links to its Evidence; a gap mark is no link.
// Each mark has a text name for assistive technology. Report data is untrusted: text nodes only.
const props = defineProps({
	strip: { type: Object, required: true },
	// The local clock time of a report, or null.
	timeOf: { type: Function, default: () => null },
	label: { type: String, default: 'Run strip' },
});
const nameOf = (mark) => {
	const time = props.timeOf(mark.reportId);
	return `${time ? `Run ${time}` : 'Run'}: ${mark.word}`;
};
</script>

<template>
	<div class="tk-strip-box" data-strip>
		<ol class="tk-strip" :aria-label="label">
			<li v-for="(mark, i) in strip.marks" :key="`${mark.reportId}-${i}`">
				<a v-if="mark.href" :href="mark.href" class="tk-strip-mark" :data-mark="mark.mark" :data-status="mark.status" :title="nameOf(mark)"><span class="sr-only">{{ nameOf(mark) }}</span></a>
				<span v-else class="tk-strip-mark" :data-mark="mark.mark" :data-status="mark.status" :title="nameOf(mark)"><span class="sr-only">{{ nameOf(mark) }}</span></span>
			</li>
		</ol>
		<span class="tk-muted" data-strip-sentence>{{ strip.sentence }}</span>
	</div>
</template>
