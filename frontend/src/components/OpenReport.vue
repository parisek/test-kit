<script setup>
// The state "No data" (R10.10, R10.23, DESIGN.md "No data"): the one place that asks for the path of a report.
// `open(path)` resolves null when the report opens, else the message to show. The form stays after a failed try.
import { ref } from 'vue';
import { Button } from './ui/button';

const props = defineProps({ open: { type: Function, required: true } });
const path = ref('');
const message = ref('');
const reading = ref(false);
async function submit() {
	if (reading.value) return;
	reading.value = true;
	message.value = '';
	message.value = (await props.open(path.value.trim())) ?? '';
	reading.value = false;
}
</script>

<template>
	<section class="tk-state" data-state="no-data" aria-labelledby="tk-open-title">
		<h1 id="tk-open-title">Open a report</h1>
		<p>This page found no <code>report.json</code> and no <code>index.json</code> next to it. Enter the path of a <code>report.json</code> in the folder of this page or below it.</p>
		<form class="tk-source" data-source-form novalidate @submit.prevent="submit">
			<label class="tk-search">Report path <input v-model="path" type="text" autocomplete="off" spellcheck="false" placeholder="reports/example/report.json" :aria-invalid="message ? 'true' : undefined" :aria-describedby="message ? 'tk-open-message' : undefined"></label>
			<Button variant="default" size="sm" type="submit">Open</Button>
		</form>
		<p id="tk-open-message" role="status" data-source-message>{{ message }}</p>
	</section>
</template>
