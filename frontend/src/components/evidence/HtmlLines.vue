<script setup>
// HTML evidence (R6.2): the part of the server response between the first and the last line that differs, after
// the evidenced rules or raw, and the rules in scope (R8.4). It is a window of the text, not a comparison of the DOM. Markup shows as text (R10.6).
import { computed, ref } from 'vue';
import { htmlWindow, ruleRows } from '../../state/detail-model.js';
import RuleRow from './RuleRow.vue';
import { Button } from '../ui/button';
import { Alert, AlertDescription } from '../ui/alert';

defineOptions({ inheritAttrs: false });
const props = defineProps({ data: { type: Object, required: true }, report: { type: Object, required: true }, targetId: { type: String, required: true }, artifact: { type: Object, default: null } });
const raw = ref(false);
const view = computed(() => htmlWindow(props.data, raw.value));
const rules = computed(() => ruleRows(props.report, props.targetId, props.artifact, props.data));
const fired = computed(() => rules.value.filter((rule) => rule.fired));
const others = computed(() => rules.value.filter((rule) => !rule.fired));
const inScope = computed(() => rules.value.filter((rule) => rule.evidence).length);
const explained = computed(() => !raw.value && props.data.rawChanged && !props.data.changed);
</script>

<template>
	<div v-if="data.rawWindow" class="tk-filters" role="group" aria-label="HTML text">
		<Button :variant="raw === choice ? 'secondary' : 'ghost'" size="sm" v-for="choice in [false, true]" :key="String(choice)" type="button" :aria-pressed="raw === choice ? 'true' : 'false'" :data-html-view="choice ? 'raw' : 'rules'" @click="raw = choice">{{ choice ? 'Raw response' : 'After the rules' }}</Button>
	</div>
	<p data-html-summary>{{ view.summary }}.</p>
	<Alert class="mb-4" role="note" v-if="explained" data-html-explained><AlertDescription><p>The raw responses differ, and the evidenced rules explain every difference. Raw response shows it.</p></AlertDescription></Alert>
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
	<p v-if="view.spaces" class="tk-muted" data-html-spaces>Some lines of A and B differ only in white space, such as a space, a tab or a line ending. They can look the same here.</p>
	<p v-if="view.cut" class="tk-muted" data-html-cut>A line is cut after 2000 characters. A difference after that shows only in the stored files.</p>
	<p v-if="view.omitted" class="tk-muted" data-html-omitted>{{ view.omitted }} more {{ view.omitted === 1 ? 'line is' : 'lines are' }} not in the report. The stored files hold the whole text.</p>
	<!-- R8.6: the rules that fired show at once, the other rules in scope fold. -->
	<section v-if="fired.length" class="tk-detail-part" data-html-fired>
		<h3>Rules used here: {{ fired.length }}</h3>
		<ul class="tk-plain-list"><RuleRow v-for="rule in fired" :key="rule.id" :rule="rule" /></ul>
	</section>
	<details v-if="others.length" class="tk-folded" data-html-rules>
		<summary>{{ fired.length ? 'Other rules' : 'Rules' }} in scope, not used: {{ inScope - fired.filter((rule) => rule.evidence).length }}<template v-if="others.some((rule) => rule.reason)">, with a reason why not: {{ others.filter((rule) => rule.reason).length }}</template></summary>
		<ul class="tk-plain-list"><RuleRow v-for="rule in others" :key="rule.id" :rule="rule" /></ul>
	</details>
</template>
