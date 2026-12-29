<script setup>
// The decision group of one item (R10.40, DESIGN.md "Decision group"): "This is OK", "This is not OK" and "Not sure
// yet", each with its actions and keys. An action copies a link or a command and adds it to Collected (R10.42). An
// action with "…" also opens the command box, which shows what it copied (R10.41). The viewer stores nothing and runs nothing (R5.3, R11.5).
import { computed } from 'vue';
import { linesText } from '../state/commands.js';

const props = defineProps({ group: { type: Object, required: true }, open: { type: String, default: null }, status: { type: String, default: null }, shortcuts: { type: Boolean, default: true } });
const emit = defineEmits(['act', 'copy']);
const keyOf = (id) => Object.entries(props.group.keys).find(([, value]) => value === id)?.[0] ?? null;
// A disabled action shows no key. The key still answers with the reason (`blockedText`).
const keyShown = (a) => (props.shortcuts && a.lines.length ? keyOf(a.id) ?? undefined : undefined);
const box = computed(() => props.group.groups.flatMap((g) => g.actions).find((a) => a.id === props.open && a.lines.length) ?? null);
</script>

<template>
	<div class="tk-decide" data-decision-group>
		<div v-for="g in group.groups" :key="g.id" class="tk-decide-group" role="group" tabindex="-1" :aria-label="g.label" :data-group="g.id">
			<p class="tk-decide-label">{{ g.label }}</p>
			<div class="tk-decide-actions">
				<template v-for="a in g.actions" :key="a.id">
					<button type="button" class="tk-filter tk-button" :disabled="!a.lines.length" :aria-keyshortcuts="keyShown(a)" :data-action="a.id" @click="emit('act', a)">
						{{ a.label }}<kbd v-if="keyShown(a)" class="tk-record" aria-hidden="true">{{ keyOf(a.id) }}</kbd>
					</button>
					<span v-if="!a.lines.length" class="tk-muted" :data-reason="a.id">{{ a.reason }}</span>
				</template>
			</div>
			<p v-if="g.note" class="tk-muted" :data-note="g.id">{{ g.note }}</p>
		</div>
		<div v-if="box" class="tk-command" data-command-box>
			<pre class="tk-record" tabindex="0" :aria-label="`Command, ${linesText(box.lines.length)}`">{{ box.lines.join('\n') }}</pre>
			<button type="button" class="tk-filter tk-button" data-copy @click="emit('copy', box)">Copy {{ linesText(box.lines.length) }}</button>
			<p v-if="box.kind !== 'link' && box.kind !== 're-capture'" class="tk-muted" data-command-path>The path of the report starts at the folder that this viewer serves.</p>
		</div>
		<p class="tk-muted" data-decide-note>Each copies a link or a command and adds it to Collected. The viewer stores nothing.</p>
		<p class="tk-muted" role="status" data-copy-status>{{ status ?? '' }}</p>
	</div>
</template>
