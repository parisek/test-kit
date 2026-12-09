// R9.15, #474 point 8 option A: the viewer state of a finding that a standing known difference explains.
// Pure. It uses the checked item of `report.standing` through the shared classifier code, never the copy on the
// finding (R11.6). A finding that a known difference explains keeps its own state: the known difference wins.
import { standingFor } from '../../../src/standing/model.js';
import { findingIsExplained } from '../../../src/report/classify.js';

const percent = (value) => `${Math.round(value * 100) / 100} %`;

// Null, or { id, line, cause, reason, owner, ref, due } with text only. The viewer writes each value as text.
export function standingView(report, finding) {
	const item = standingFor(report, finding);
	if (!item) return null;
	// The known difference is the narrower record. When it explains the finding, the standing state does not show.
	if (findingIsExplained({ ...report, standing: undefined }, finding)) return null;
	return { id: item.id, line: `ratio ${percent(item.ratio)} of max ${percent(item.maxRatio)}`, cause: item.cause, reason: item.reason,
		owner: item.owner, ref: item.ref, due: item.status === 'due' };
}

// The badge word of a finding: "explained (standing)", "explained" or "unexplained".
export function findingWord(report, finding) {
	if (!findingIsExplained(report, finding)) return 'unexplained';
	return standingView(report, finding) ? 'explained (standing)' : 'explained';
}
