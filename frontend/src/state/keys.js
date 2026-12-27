// The single-key shortcuts of the 2.0 viewer (R10.29, PRODUCT.md "Keyboard operation"): one rule for every key
// (s, j, k, and later 1 to 4; Live keeps the space bar rule of R10.17), and the view setting that turns them off (WCAG 2.1.4). Pure, no DOM access (R4.4).

export const SHORTCUTS_KEY = 'test-kit-shortcuts';
// The elements where a typed key belongs to the element: form fields (R10.29) and frames. A button or a link takes
// Enter and Space only, so a letter or a digit on it stays a shortcut (R10.29, PRODUCT.md "Keyboard operation").
const OWN_KEYS = ['INPUT', 'SELECT', 'TEXTAREA', 'IFRAME'];
// A keyboard layout can need AltGr, Option or Shift to type this key: AltGr+F on a Czech keyboard, Option+5 on a German Mac,
// Shift+Option+5 on a French Mac.
// AltGr arrives as Ctrl and Alt together on Windows. Ctrl alone and Meta stay shortcuts of the browser.
const LAYOUT_KEY = '[';

// The lower-case key of a single-key shortcut, or null. Caps Lock gives the same key; Shift, Ctrl, Alt, Meta and a
// held key do not, except for LAYOUT_KEY. A key typed in a form control, a frame or editable text is never a shortcut.
export function singleKey(event) {
	if (!event || typeof event.key !== 'string' || event.key.length !== 1) return null;
	if (event.repeat || event.metaKey || (event.ctrlKey && !event.altKey)) return null;
	if (event.key !== LAYOUT_KEY && (event.shiftKey || event.altKey)) return null;
	const target = event.target;
	if (target?.isContentEditable || OWN_KEYS.includes(target?.tagName)) return null;
	return event.key.toLowerCase();
}

// The setting stays in the browser storage (PRODUCT.md: view settings only). The default is on.
export function readShortcuts(storage) {
	try {
		return storage?.getItem(SHORTCUTS_KEY) !== 'off';
	} catch {
		return true;
	}
}

export function writeShortcuts(storage, on) {
	try {
		storage?.setItem(SHORTCUTS_KEY, on ? 'on' : 'off');
	} catch {
		// A storage that refuses keeps the setting for this page view only.
	}
}

// The key help lists every key the viewer reads (PRODUCT.md). Keys of later steps join this list with their screens.
export const KEY_HELP = [
	{ keys: ['j'], text: 'Next item to decide (Finished run, Run review and Evidence), next check (Exceptions)' },
	{ keys: ['k'], text: 'Previous item to decide (Finished run, Run review and Evidence), previous check (Exceptions)' },
	{ keys: ['1'], text: 'This is OK: the first action of the group (Known difference, Record decision report-only or Allowlist entry), on the card or the item in focus' },
	{ keys: ['2'], text: 'This is not OK: Fix, on the card or the item in focus' },
	{ keys: ['3'], text: 'Not sure yet: Pass on, on the card or the item in focus' },
	{ keys: ['4'], text: 'Not sure yet: Noise or unstable, on the card or the item in focus' },
	{ keys: ['s'], text: 'Sync scroll on or off (Side by side, while the focus is in the comparison)' },
	{ keys: ['Space'], text: 'Swap the sides (Live, layout swap, outside a control)' },
	{ keys: ['['], text: 'Show or hide the components panel (Live)' },
];
