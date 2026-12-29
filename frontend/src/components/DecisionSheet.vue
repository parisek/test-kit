<script setup>
// The decision sheet of the mobile width (R10.45, DESIGN.md "Mobile, 390px"): "OK…" and "Not OK…" of a card open it
// with the whole decision group of the card, "Not sure yet" included. The focus starts on the group that the button
// names, and goes back to `returnTo` on close. A reka-ui Dialog, as the key help: a border and the surface color, no
// shadow. A key inside a dialog belongs to the dialog, so the group shows no single keys here.
import { DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui';
import { ref } from 'vue';
import DecisionGroup from './DecisionGroup.vue';

const props = defineProps({
	item: { type: Object, required: true }, place: { type: String, required: true }, group: { type: Object, required: true },
	part: { type: String, required: true }, returnTo: { type: Object, default: null }, fallback: { type: Function, default: null },
	open: { type: String, default: null }, status: { type: String, default: null },
});
const emit = defineEmits(['act', 'copy', 'close']);
const body = ref(null);
const focusPart = (event) => {
	event.preventDefault();
	body.value?.querySelector(`[data-group="${props.part}"]`)?.focus();
};
// The start group is no Tab stop. Shift+Tab on it wraps to Close when no control comes before it, as the focus loop
// does from the first control.
const wrapBack = (event) => {
	const first = body.value?.querySelector('button:enabled, pre');
	if (!event.target.matches('[data-group]') || (first && event.target.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_PRECEDING)) return;
	event.preventDefault();
	event.stopPropagation();
	body.value.parentElement.querySelector('[data-sheet-close]')?.focus();
};
const focusBack = (event) => {
	event.preventDefault();
	props.returnTo?.focus();
	// A window that grew hides the button: the card takes the focus then.
	if (document.activeElement !== props.returnTo) props.returnTo?.closest('[data-card]')?.focus();
	// Another report can remove the card (R10.24): the screen then says where the focus goes.
	if (!props.returnTo?.isConnected) props.fallback?.();
};
</script>

<template>
	<DialogRoot :open="true" @update:open="(value) => { if (!value) emit('close'); }">
		<DialogPortal>
			<DialogOverlay class="tk-overlay" />
			<DialogContent class="tk-dialog tk-sheet" data-decision-sheet @open-auto-focus="focusPart" @close-auto-focus="focusBack">
				<DialogTitle class="tk-dialog-title">Decide</DialogTitle>
				<DialogDescription class="tk-muted" data-sheet-item>{{ item.title }} · <span class="tk-record">{{ place }}</span></DialogDescription>
				<div ref="body" class="tk-sheet-body" @keydown.shift.tab="wrapBack">
					<DecisionGroup :group="group" :open="open" :status="status" :shortcuts="false" @act="(a) => emit('act', a)" @copy="(a) => emit('copy', a)" />
				</div>
				<DialogClose class="tk-filter tk-button" data-sheet-close>Close</DialogClose>
			</DialogContent>
		</DialogPortal>
	</DialogRoot>
</template>
