import { describe, expect, it } from 'vitest';
import { KEY_HELP, SHORTCUTS_KEY, readShortcuts, singleKey, writeShortcuts } from './keys.js';

const memory = () => { const map = new Map(); return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) }; };

describe('Single-key shortcuts (R10.29, WCAG 2.1.4)', () => {
	const div = { tagName: 'DIV' };
	it('reads one key without a modifier, also with Caps Lock', () => {
		expect(singleKey({ key: 'j', target: div })).toBe('j');
		expect(singleKey({ key: 'J', target: div })).toBe('j');
		for (const mod of ['shiftKey', 'ctrlKey', 'altKey', 'metaKey', 'repeat']) expect(singleKey({ key: 'j', target: div, [mod]: true })).toBeNull();
		expect(singleKey({ key: 'Enter', target: div })).toBeNull();
		expect(singleKey(null)).toBeNull();
	});
	it('reads "[" also when the keyboard layout types it with AltGr or Option (R10.72)', () => {
		expect(singleKey({ key: '[', target: div, ctrlKey: true, altKey: true }), 'AltGr on Windows').toBe('[');
		expect(singleKey({ key: '[', target: div, altKey: true }), 'Option on a Mac').toBe('[');
		for (const mods of [{ ctrlKey: true }, { metaKey: true }, { metaKey: true, altKey: true }, { altKey: true, repeat: true }]) expect(singleKey({ key: '[', target: div, ...mods })).toBeNull();
		expect(singleKey({ key: 'j', target: div, ctrlKey: true, altKey: true })).toBeNull();
	});
	it('never reads a key in a form field, a frame or editable text, and reads it on a button or a link (R10.29)', () => {
		for (const tagName of ['INPUT', 'SELECT', 'TEXTAREA', 'IFRAME']) expect(singleKey({ key: 'j', target: { tagName } })).toBeNull();
		for (const tagName of ['BUTTON', 'A']) expect(singleKey({ key: 'j', target: { tagName } })).toBe('j');
		expect(singleKey({ key: 'j', target: { tagName: 'P', isContentEditable: true } })).toBeNull();
		expect(singleKey({ key: 'j', target: { tagName: 'A' } }), 'a link is not a form control').toBe('j');
	});
	it('keeps the setting in the browser storage, on by default', () => {
		const storage = memory();
		expect(readShortcuts(storage)).toBe(true);
		writeShortcuts(storage, false);
		expect(storage.getItem(SHORTCUTS_KEY)).toBe('off');
		expect(readShortcuts(storage)).toBe(false);
		writeShortcuts(storage, true);
		expect(readShortcuts(storage)).toBe(true);
		const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } };
		expect(readShortcuts(broken)).toBe(true);
		expect(() => writeShortcuts(broken, false)).not.toThrow();
		expect(readShortcuts(undefined)).toBe(true);
	});
	it('lists every key the viewer reads', () => {
		expect(KEY_HELP.flatMap((item) => item.keys)).toEqual(['j', 'k', '1', '2', '3', '4', 's', 'Space', '[']);
	});
});
