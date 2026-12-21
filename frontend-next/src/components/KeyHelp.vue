<script setup>
// The key help (PRODUCT.md "Keyboard operation", R10.29): it lists every key the viewer reads and turns the single-key
// shortcuts off (WCAG 2.1.4). The button sits next to the keys it explains, on each screen that reads keys. A reka-ui Dialog (DESIGN.md: a dialog uses a border and the surface color, no shadow).
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, DialogTrigger } from 'reka-ui';
import { inject, ref } from 'vue';
import { KEY_HELP } from '../state/keys.js';

// The setting comes from the App (PRODUCT.md: a view setting); the button sits on each screen that reads keys.
const on = inject('shortcuts', ref(true));
const setShortcuts = inject('setShortcuts', () => {});
</script>

<template>
	<DialogRoot>
		<DialogTrigger class="tk-filter tk-button" data-key-help-open>Keys</DialogTrigger>
		<DialogPortal>
			<DialogOverlay class="tk-overlay" />
			<DialogContent class="tk-dialog" data-key-help>
				<DialogTitle class="tk-dialog-title">Keys</DialogTitle>
				<DialogDescription class="tk-muted">A single-key shortcut works only when the focus is not in a form control, a button, a frame or editable text.</DialogDescription>
				<dl class="tk-keys">
					<template v-for="item in KEY_HELP" :key="item.keys.join()">
						<dt><kbd v-for="key in item.keys" :key="key" class="tk-record">{{ key }}</kbd></dt>
						<dd>{{ item.text }}</dd>
					</template>
				</dl>
				<label class="tk-toggle" data-shortcuts><input type="checkbox" :checked="on" @change="setShortcuts($event.target.checked)"> Single-key shortcuts</label>
				<p class="tk-muted">{{ on ? 'On.' : 'Off: the keys above do nothing. Every action still has its control.' }} The choice stays in this browser.</p>
				<DialogClose class="tk-filter tk-button" data-key-help-close>Close</DialogClose>
			</DialogContent>
		</DialogPortal>
	</DialogRoot>
</template>
