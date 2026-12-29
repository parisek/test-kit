<script setup>
// The decision group of the item in focus of the Exceptions screen (R10.40, R10.44 rule 6), with its copy status. The
// parent keys it by item, so a status and a command box never stay for another item. The lines come from
// state/commands.js. The viewer stores nothing and runs nothing (R5.3, R11.5).
import { computed, inject, nextTick, ref } from 'vue';
import DecisionGroup from './DecisionGroup.vue';
import { copyText } from '../state/copy.js';
import { blockedText, collectedText, decisionGroup, linesText } from '../state/commands.js';
import { placeText } from '../state/decide-model.js';

const props = defineProps({ report: { type: Object, required: true }, item: { type: Object, required: true }, note: { type: String, default: null }, source: { type: String, default: null }, reportId: { type: String, default: null }, adjacent: { type: Boolean, default: false } });
const shortcuts = inject('shortcuts', ref(true));
const collected = inject('collected', ref([]));
const collect = inject('collect', () => {});
// R10.10: the report came from the form of the state "No data", so no link opens it.
const opened = inject('opened', ref(false));
const group = computed(() => decisionGroup(props.report, props.item, { source: props.source, page: window.location.href, reportId: props.reportId, adjacent: props.adjacent, opened: opened.value }));
const open = ref(null);
const status = ref(null);
const root = ref(null);
const REFUSED = 'The browser refused the copy. Select the text in the box and copy it.';

async function act(action) {
	if (!action) return;
	// An empty status first: the same text again is then a change that a screen reader announces.
	status.value = null;
	if (!action.lines.length) {
		await nextTick();
		status.value = blockedText(action);
		return;
	}
	collect({ kind: action.kind, label: action.label, item: `${props.item.title} · ${placeText(props.item)}`, lines: action.lines });
	const copied = await copyText(action.lines.join('\n'));
	const box = document.activeElement?.closest?.('[data-command-box]');
	open.value = action.opensBox || !copied ? action.id : null;
	// A key pressed inside the box that closes: the focus goes to the button of the action, never to the page.
	await nextTick();
	if (box && !box.isConnected) root.value?.querySelector(`[data-action="${action.id}"]`)?.focus();
	status.value = copied ? `Copied ${linesText(action.lines.length)}: ${action.label.replace('…', '')}. Collected: ${collectedText(collected.value)}.` : `${REFUSED} It is in Collected too.`;
}
async function copyBox(action) {
	status.value = null;
	status.value = await copyText(action.lines.join('\n')) ? `Copied ${linesText(action.lines.length)}.` : REFUSED;
}
// Keys 1 to 4 (R10.29, R10.40). True when the key has an action.
function key(value) {
	const id = group.value.keys[value];
	const action = group.value.groups.flatMap((g) => g.actions).find((a) => a.id === id);
	if (!action) return false;
	act(action);
	return true;
}
defineExpose({ key, focus: () => root.value?.focus(), holds: (element) => root.value?.contains(element) === true });
</script>

<template>
	<section ref="root" class="tk-decisions" tabindex="-1" aria-labelledby="tk-decide-focus" data-decisions>
		<h2 id="tk-decide-focus">Decide</h2>
		<p class="tk-muted" data-decide-item>{{ item.title }} · <span class="tk-record">{{ placeText(item) }}</span></p>
		<p v-if="note" class="tk-muted" data-other-checks>{{ note }}</p>
		<DecisionGroup :group="group" :open="open" :status="status" :shortcuts="shortcuts" @act="act" @copy="copyBox" />
	</section>
</template>
