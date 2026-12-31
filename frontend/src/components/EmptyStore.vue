<script setup>
// The state "Empty store" (R10.27, DESIGN.md "Empty store"): what is missing and the command of the first run,
// with Copy. The store holds no configuration, so the page names its content and no value. The test screens use it too
// (R10.67): `level` is their heading level, and `index` tells what the store lists, so the text stays true for a store
// with runs and no report, with reports that do not load, or with reports that the history does not read (R10.60).
import { computed, ref } from 'vue';
import { historyIds } from '../../../src/report/atlas.js';
import { copyText } from '../state/copy.js';
import { Button } from './ui/button';

const props = defineProps({ level: { type: String, default: 'h1' }, index: { type: Object, default: null } });
const runs = computed(() => props.index?.runs.length ?? 0);
const listed = computed(() => props.index?.reports.length ?? 0);
const tried = computed(() => historyIds(props.index?.reports).length);
const command = computed(() => (runs.value || listed.value ? 'npx test-kit before --side SIDE\nnpx test-kit after --side SIDE' : 'npx test-kit run'));
const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const status = ref('');
const copy = async () => { status.value = await copyText(command.value) ? 'Copied the command.' : 'The browser refused the copy. Select the text in the box and copy it.'; };
</script>

<template>
	<section class="tk-state" data-state="empty">
		<template v-if="runs || listed">
			<component :is="level">{{ tried ? 'No report could be read' : 'No report yet' }}</component>
			<p v-if="tried">The page tried the newest {{ count(tried, 'report') }} of the store, and {{ tried === 1 ? 'it does' : 'they do' }} not load.</p>
			<p v-else-if="listed">The store lists {{ count(listed, 'report') }} with a name of its own. This page reads only the reports that <code>after</code> writes. <a href="#runs" class="tk-text-link">Runs</a> lists every report.</p>
			<p v-else>The store holds {{ count(runs, 'run') }} and no report.</p>
			<p>A comparison writes a report. <code>before</code> stores the baseline and replaces an earlier one, and <code>after</code> compares with it. Replace each SIDE with a side of the configuration:</p>
		</template>
		<template v-else>
			<component :is="level">No run yet</component>
			<p>The store holds no run and no report. The configuration of the project, <code>test-kit.config.json</code>, holds what a run captures: the sides, the pages and components, the viewports and the checks.</p>
			<p>Start the first run in the project:</p>
		</template>
		<div class="tk-command">
			<pre><code>{{ command }}</code></pre>
			<Button variant="outline" size="sm" type="button" data-start-copy @click="copy">Copy command</Button>
			<p role="status" data-start-status>{{ status }}</p>
		</div>
	</section>
</template>
