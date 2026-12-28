<script setup>
// The state "Empty store" (R10.27, DESIGN.md "Empty store"): the command of the first run, with Copy.
import { ref } from 'vue';
import { copyText } from '../state/copy.js';

const COMMAND = 'npx test-kit run';
const status = ref('');
const copy = async () => { status.value = await copyText(COMMAND) ? 'Copied the command.' : 'The browser refused the copy. Select the text in the box and copy it.'; };
</script>

<template>
	<section class="tk-state" data-state="empty">
		<h1>No run yet</h1>
		<p>The store holds no run and no report. Start the first run in the project:</p>
		<div class="tk-command">
			<pre><code>{{ COMMAND }}</code></pre>
			<button type="button" class="tk-filter tk-button" data-start-copy @click="copy">Copy command</button>
			<p role="status" data-start-status>{{ status }}</p>
		</div>
	</section>
</template>
