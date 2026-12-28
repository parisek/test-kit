<script setup>
// The state "Empty store" (R10.27, DESIGN.md "Empty store"): what the configuration holds and the command of the first run,
// with Copy. The store holds no configuration, so the page names its content and no value. The test screens use it too
// (R10.67): `level` is their heading level, and `runs` and `reports` count what the index lists, so the text stays true
// for a store with runs and no report, or with reports that do not load.
import { computed, ref } from 'vue';
import { copyText } from '../state/copy.js';

const props = defineProps({ level: { type: String, default: 'h1' }, runs: { type: Number, default: 0 }, reports: { type: Number, default: 0 } });
const command = computed(() => (props.runs || props.reports ? 'npx test-kit after --side SIDE' : 'npx test-kit run'));
const status = ref('');
const copy = async () => { status.value = await copyText(command.value) ? 'Copied the command.' : 'The browser refused the copy. Select the text in the box and copy it.'; };
</script>

<template>
	<section class="tk-state" data-state="empty">
		<template v-if="reports">
			<component :is="level">No report could be read</component>
			<p>The store lists {{ reports }} {{ reports === 1 ? 'report, and it does not load' : 'reports, and none of the newest ones loads' }}. A new comparison writes a new report. It needs a baseline of <code>before</code>:</p>
		</template>
		<template v-else-if="runs">
			<component :is="level">No report yet</component>
			<p>The store holds {{ runs }} {{ runs === 1 ? 'run' : 'runs' }} and no report. A comparison writes a report. It needs a baseline of <code>before</code>:</p>
		</template>
		<template v-else>
			<component :is="level">No run yet</component>
			<p>The store holds no run and no report. The configuration of the project, <code>test-kit.config.json</code>, holds what a run captures: the sides, the pages and components, the viewports and the checks.</p>
			<p>Start the first run in the project:</p>
		</template>
		<div class="tk-command">
			<pre><code>{{ command }}</code></pre>
			<button type="button" class="tk-filter tk-button" data-start-copy @click="copy">Copy command</button>
			<p role="status" data-start-status>{{ status }}</p>
		</div>
	</section>
</template>
