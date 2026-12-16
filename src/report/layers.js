// The counts of the 1.9 capture artifacts for `summary` (section 6, "New layers"). The report is untrusted, so each count
// is checked. A key appears only when a cell has a fact to count, so a report without one gives no key at all.
const count = value => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000 ? value : 0;

// The complete artifacts of one kind, over the report or one target.
function* complete(report, kind, target) {
	for (const entry of report?.entries ?? []) {
		if (target != null && entry.id !== target) continue;
		for (const row of entry.viewports ?? []) {
			const index = row?.artifacts?.[kind];
			if (index?.state === 'complete' && index.diff && typeof index.diff.counts === 'object' && index.diff.counts !== null) yield index.diff.counts;
		}
	}
}

// R6.67: `console: { cells, errors }`: the cells of run B with an error item, and the error items of those cells.
export function layerTotals(report, target = null) {
	const result = {};
	const console = { cells: 0, errors: 0 };
	for (const counts of complete(report, 'console', target)) {
		const errors = count(counts.errors);
		if (errors) { console.cells += 1; console.errors += errors; }
	}
	if (console.cells) result.console = console;
	// R6.64: `consent: { cells, thirdPartyOrigins }`: the cells with a third-party request before consent, and the distinct
	// third-party origins of those cells. An origin outside the bound of R6.64 does not count.
	const consent = { cells: 0, origins: new Set() };
	for (const counts of complete(report, 'consent', target)) {
		const origins = Array.isArray(counts.thirdPartyOrigins) ? counts.thirdPartyOrigins.filter(origin => typeof origin === 'string' && origin.length <= 300 && /^[a-z][a-z0-9+.-]*:\/\/[^/?#\s]+$/.test(origin)) : [];
		if (count(counts.thirdParty) || origins.length) { consent.cells += 1; origins.forEach(origin => consent.origins.add(origin)); }
	}
	if (consent.cells) result.consent = { cells: consent.cells, thirdPartyOrigins: consent.origins.size };
	return result;
}
