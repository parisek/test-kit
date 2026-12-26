<script setup>
// HTML evidence (R6.2): the part of the server response between the first and the last line that differs, after
// the evidenced rules or raw, and the rules in scope (R8.4). It is a window of the text, not a comparison of the DOM. Markup shows as text (R10.6).
import { computed, ref } from 'vue';
import { htmlWindow, ruleRows } from '../../state/detail-model.js';

defineOptions({ inheritAttrs: false });
const props = defineProps({ data: { type: Object, required: true }, report: { type: Object, required: true }, targetId: { type: String, required: true }, artifact: { type: Object, default: null } });
const raw = ref(false);
const view = computed(() => htmlWindow(props.data, raw.value));
const rules = computed(() => ruleRows(props.report, props.targetId, props.artifact, props.data));
const explained = computed(() => !raw.value && props.data.rawChanged && !props.data.changed);
</script>

<template>
	<div v-if="data.rawWindow" class="tk-filters" role="group" aria-label="HTML text">
		<button v-for="choice in [false, true]" :key="String(choice)" type="button" class="tk-filter tk-button" :aria-pressed="raw === choice ? 'true' : 'false'" :data-html-view="choice ? 'raw' : 'rules'" @click="raw = choice">{{ choice ? 'Raw response' : 'After the rules' }}</button>
	</div>
	<p data-html-summary>{{ view.summary }}.</p>
	<p v-if="explained" class="tk-notice" data-html-explained>The raw responses differ, and the evidenced rules explain every difference. Raw response shows it.</p>
	<p class="tk-muted" data-html-note>This is the text of the server response, not the page after scripts. It holds every line between the first and the last difference, so a line that both sides have can be in it.</p>
	<div v-if="view.lines.length" class="tk-table-box" tabindex="0" role="region" aria-label="Changed lines">
		<table class="tk-atlas tk-code" data-html-lines>
			<thead><tr><th scope="col">Side</th><th scope="col">Line</th><th scope="col">Text</th></tr></thead>
			<tbody>
				<tr v-for="(line, i) in view.lines" :key="i" :data-line="line.kind">
					<td>{{ line.kind === 'added' ? '+ B' : '− A' }}</td>
					<td class="tk-record">{{ line.line }}</td>
					<td class="tk-wrap"><code class="tk-record">{{ line.text }}</code><span v-if="line.truncated" class="tk-muted"> (the line is cut)</span></td>
				</tr>
			</tbody>
		</table>
	</div>
	<p v-else class="tk-muted" data-html-empty>{{ view.empty }}</p>
	<p v-if="view.cut" class="tk-muted" data-html-cut>A line is cut after 2000 characters. A difference after that shows only in the stored files.</p>
	<p v-if="view.omitted" class="tk-muted" data-html-omitted>{{ view.omitted }} more {{ view.omitted === 1 ? 'line is' : 'lines are' }} not in the report. The stored files hold the whole text.</p>
	<details v-if="rules.length" class="tk-folded" data-html-rules>
		<summary>Rules in scope: {{ rules.filter((rule) => rule.evidence).length }}, used here: {{ rules.filter((rule) => rule.fired).length }}<template v-if="rules.some((rule) => rule.reason)">, with a reason why not: {{ rules.filter((rule) => rule.reason).length }}</template></summary>
		<ul class="tk-plain-list">
			<li v-for="rule in rules" :key="rule.id" :data-rule="rule.id"><strong>{{ rule.id }}</strong> <span class="tk-muted">{{ rule.fired ? (rule.uses ? `used ${rule.uses} ×` : 'used') : 'not used' }}</span><p v-if="rule.reason" class="tk-incomplete" data-rule-reason>{{ rule.reason }}</p><p v-if="rule.text">{{ rule.text }}</p><p v-if="rule.evidence" class="tk-muted">Evidence: {{ rule.evidence }}</p></li>
		</ul>
	</details>
</template>
