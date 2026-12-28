<script setup>
// The state "Empty store" (R10.27, DESIGN.md "Empty store"): what the configuration holds and the command of the first run,
// with Copy. The store holds no configuration, so the page names its content and no value.
import { ref } from 'vue';
import { copyText } from '../state/copy.js';

const COMMAND = 'npx test-kit run';
const status = ref('');
const copy = async () => { status.value = await copyText(COMMAND) ? 'Copied the command.' : 'The browser refused the copy. Select the text in the box and copy it.'; };
</script>

<template>
	<section class="tk-state" data-state="empty">
		<h1>No run yet</h1>
		<p>The store holds no run and no report. The configuration of the project, <code>test-kit.config.json</code>, holds what a run captures: the sides, the pages and components, the viewports and the checks.</p>
		<p>Start the first run in the project:</p>
		<div class="tk-command">
			<pre><code>{{ COMMAND }}</code></pre>
			<button type="button" class="tk-filter tk-button" data-start-copy @click="copy">Copy command</button>
			<p role="status" data-start-status>{{ status }}</p>
		</div>
	</section>
</template>
