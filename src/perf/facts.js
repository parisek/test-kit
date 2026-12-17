// Speed facts of a lighthouse comparison (R6.57, R6.58, #529): the LCP element and the page weight of each side.
// Pure: no DOM, no file system (R4.4). The viewer bundles this file through `src/perf/schema.js`.
// The facts add no finding, no budget, no noise rule and no class, and never compare A with B (R6.10).

export const LCP_AUDIT = 'lcp-breakdown-insight';
export const WEIGHT_AUDIT = 'total-byte-weight';
export const MAX_SELECTOR = 300;
export const MAX_LABEL = 120;
export const MAX_WEIGHT = 10_000_000_000;
const MAX_SAMPLES = 5;

const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const cut = (value, maximum) => (value.length > maximum ? value.slice(0, maximum) : value);
const weightValue = (value) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_WEIGHT;

// The LCP element of one raw Lighthouse 13 report. The node is the item of type `node` in the list details of the
// audit `lcp-breakdown-insight` (`audits["lcp-breakdown-insight"].details.items[]`, measured on 13.6.0).
// The audit `largest-contentful-paint-element` of earlier versions is gone. No snippet leaves this function.
export function lcpElementOf(lhr) {
	const items = lhr?.audits?.[LCP_AUDIT]?.details?.items;
	if (!Array.isArray(items)) return null;
	const node = items.find((item) => object(item) && item.type === 'node');
	if (!node || typeof node.selector !== 'string' || !node.selector.trim()) return null;
	const label = typeof node.nodeLabel === 'string' && node.nodeLabel ? cut(node.nodeLabel, MAX_LABEL) : '';
	return { selector: cut(node.selector, MAX_SELECTOR), label };
}

// The page weight of one raw report in bytes, or null.
export function weightOf(lhr) {
	const value = lhr?.audits?.[WEIGHT_AUDIT]?.numericValue;
	return weightValue(value) ? value : null;
}

function median(values) {
	const sorted = [...values].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

// The facts of one side from its raw reports, in the order of the measured audits.
export function speedFacts(reports) {
	const weights = reports.map(weightOf).filter((value) => value !== null);
	const elements = reports.map(lcpElementOf).filter(Boolean);
	const weight = weights.length ? { median: median(weights), min: Math.min(...weights), max: Math.max(...weights), samples: weights.length } : null;
	let lcpElement = null;
	if (elements.length) {
		const counts = new Map();
		for (const element of elements) counts.set(element.selector, (counts.get(element.selector) ?? 0) + 1);
		// The selector that the most audits name; on a tie the one that comes first in audit order.
		const top = Math.max(...counts.values());
		const chosen = elements.find((element) => counts.get(element.selector) === top);
		lcpElement = { selector: chosen.selector, label: chosen.label, samples: elements.length, agree: counts.size === 1 };
	}
	// R6.57: a side whose audits give neither value is null, not an object of two nulls.
	return weight || lcpElement ? { weight, lcpElement } : null;
}

// R6.58: the reader. A side that fails reads as null; the rest stays valid. A value that is not a plain object with
// the keys `a` and `b` reads as no facts (undefined), as a sidecar written before R6.57.
export function readSpeedFacts(value) {
	if (!object(value) || Object.keys(value).sort().join() !== 'a,b') return undefined;
	return { a: readSide(value.a), b: readSide(value.b) };
}

const count = (value) => Number.isInteger(value) && value >= 1 && value <= MAX_SAMPLES;
const text = (value, maximum, empty = false) => typeof value === 'string' && value.length <= maximum && (empty || value.length > 0);

function readSide(side) {
	if (!object(side) || Object.keys(side).sort().join() !== 'lcpElement,weight') return null;
	const { weight, lcpElement } = side;
	if (weight !== null) {
		if (!object(weight) || Object.keys(weight).sort().join() !== 'max,median,min,samples') return null;
		if (![weight.min, weight.median, weight.max].every(weightValue) || !(weight.min <= weight.median && weight.median <= weight.max) || !count(weight.samples)) return null;
	}
	if (lcpElement !== null) {
		if (!object(lcpElement) || Object.keys(lcpElement).sort().join() !== 'agree,label,samples,selector') return null;
		if (!text(lcpElement.selector, MAX_SELECTOR) || !text(lcpElement.label, MAX_LABEL, true) || !count(lcpElement.samples) || typeof lcpElement.agree !== 'boolean') return null;
	}
	return {
		weight: weight === null ? null : { median: weight.median, min: weight.min, max: weight.max, samples: weight.samples },
		lcpElement: lcpElement === null ? null : { selector: lcpElement.selector, label: lcpElement.label, samples: lcpElement.samples, agree: lcpElement.agree },
	};
}
