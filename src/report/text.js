// Texts that the report layer and the viewer share. Pure. Report data is untrusted: a caller shows them as text.

// The name of a target or a cause in the texts of a screen: its title, or its ID when the report gives no usable title.
// The report check (R9.1) does not read titles, so a title can be any JSON value.
export const titleOf = (entry) => (typeof entry?.title === 'string' && entry.title.trim() ? entry.title : entry?.id ?? '');

// A pixel difference ratio in percent, as in 1.x: a ratio above zero never reads 0, below 100 never reads 100.
export function formatRatio(value) {
	if (!Number.isFinite(value)) return null;
	if (value > 0 && value < 0.005) return '<0.01%';
	if (value < 100 && value.toFixed(2) === '100.00') return '>99.99%';
	return `${Number(value.toFixed(2))}%`;
}
