// The text rule for untrusted text of a site file (R11.50): no control or format character, a bounded length.
// A tab becomes a space. The viewer bundles this file: no Node module.
const CONTROL = /[\p{Cc}\p{Cf}]/gu;
export function cleanText(value, max) {
	const text = String(value ?? '').replace(/\t/g, ' ').replace(CONTROL, '');
	if (text.length <= max) return text;
	// Do not end on the first half of a surrogate pair.
	const cut = text.slice(0, max);
	return /[\uD800-\uDBFF]$/.test(cut) ? cut.slice(0, -1) : cut;
}
