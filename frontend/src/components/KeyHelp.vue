<script setup>
// The key help (PRODUCT.md "Keyboard operation", R10.29): it lists every key the viewer reads and turns the single-key
// shortcuts off (WCAG 2.1.4). The button sits next to the keys it explains, on each screen that reads keys. It is the stock dialog (R10.96).
import { inject, ref } from 'vue';
import { KEY_HELP } from '../state/keys.js';
import { Button } from './ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from './ui/dialog';
import { Kbd } from './ui/kbd';

// The setting comes from the App (PRODUCT.md: a view setting); the button sits on each screen that reads keys.
const on = inject('shortcuts', ref(true));
const setShortcuts = inject('setShortcuts', () => {});
</script>

<template>
	<Dialog>
		<DialogTrigger as-child><Button variant="outline" size="sm" data-key-help-open>Keys</Button></DialogTrigger>
		<DialogContent class="max-h-[calc(100vh-2rem)] overflow-auto" data-key-help>
			<DialogHeader>
				<DialogTitle>Keys</DialogTitle>
				<DialogDescription>A single-key shortcut works only when the focus is not in a form field, a frame or editable text.</DialogDescription>
			</DialogHeader>
			<dl class="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2 text-sm">
				<template v-for="item in KEY_HELP" :key="item.keys.join()">
					<dt class="flex items-center gap-1"><Kbd v-for="key in item.keys" :key="key">{{ key }}</Kbd></dt>
					<dd>{{ item.text }}</dd>
				</template>
			</dl>
			<label class="tk-toggle" data-shortcuts><input type="checkbox" :checked="on" @change="setShortcuts($event.target.checked)"> Single-key shortcuts</label>
			<p class="text-muted-foreground text-sm">{{ on ? 'On.' : 'Off: the keys above do nothing. Every action still has its control.' }} The choice stays in this browser.</p>
		</DialogContent>
	</Dialog>
</template>
