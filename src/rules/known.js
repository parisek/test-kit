// How long a recorded known difference applies (R5.2, R5.22). Pure (R4.4). The producer, the classifier and `record-known` use it.
// A record with a `scope` also explains a later pair, when the scope and the four evidence hashes are equal.
import { pairSides } from '../standing/model.js';

export const MAX_REPORT_RECORDS = 100;
export const EVIDENCE_KEYS = Object.freeze(['rawA', 'rawB', 'bindingHash', 'policyHash']);

const sameEvidence = (a, b) => EVIDENCE_KEYS.every((key) => typeof a?.[key] === 'string' && a[key] === b?.[key]);
const sameScope = (a, b) => ['kind', 'sideA', 'sideB'].every((key) => typeof a?.[key] === 'string' && a[key] === b?.[key]);
const cellKey = (scope, cell, evidence) => JSON.stringify([scope.kind, scope.sideA, scope.sideB, cell.target, cell.viewport, cell.artifact, ...EVIDENCE_KEYS.map((key) => evidence[key])]);
const identity = (record) => `${record.fingerprint} ${record.scope?.kind ?? ''}`;

/** True when a rule is limited to pair keys. It can work in one pair and not in the other, and `policyHash` does not show it. */
export const limitsPairs = (rules) => Object.values(rules ?? {}).some((rule) => Array.isArray(rule?.applies?.pairs));

/**
 * The records that one comparison uses. `find(cell, binding)` gives the record that explains a finding, or null: a record of
 * the exact pair first, then the first record of another pair in the order of the configuration. `records` is the list for
 * the report: a record of another pair is copied once, and only while the list holds less than 100. `omitted` counts the
 * findings whose record does not fit.
 */
export function knownForPair({ known, key, scope, rules }) {
	const records = [...known[key] ?? []], own = [...records], held = new Set(records.map(identity)), copied = new Set(), others = new Map();
	let omitted = 0;
	if (scope && !limitsPairs(rules)) for (const [pair, list] of Object.entries(known)) {
		if (pair === key) continue;
		for (const record of list) {
			if (!sameScope(record.scope, scope)) continue;
			const id = cellKey(scope, record, record.evidence);
			if (!others.has(id)) others.set(id, record);
		}
	}
	return {
		records,
		get omitted() { return omitted; },
		find(cell, binding) {
			const exact = own.find((record) => record.target === cell.target && record.viewport === cell.viewport && record.artifact === cell.artifact
				&& record.fingerprint === binding.fingerprint && sameEvidence(record.evidence, binding.evidence) && (!record.scope || sameScope(record.scope, scope)));
			if (exact) return exact;
			const other = scope ? others.get(cellKey(scope, cell, binding.evidence)) : undefined;
			if (!other) return null;
			if (copied.has(other)) return other;
			// Two records of one fingerprint would make the report invalid. Only an edited configuration can hold them.
			if (records.length >= MAX_REPORT_RECORDS || held.has(identity(other))) { omitted += 1; return null; }
			records.push(other); copied.add(other); held.add(identity(other));
			return other;
		},
	};
}

/** True when a record of the report covers the finding. The caller checks the cell, the cause and the policy. Fails closed. */
export function recordCovers(report, finding, record) {
	const accepted = finding.acceptance;
	if (record.scope === undefined) return record.fingerprint === accepted.fingerprint;
	return sameEvidence(record.evidence, accepted.evidence) && (record.fingerprint === accepted.fingerprint || !limitsPairs(report.rules))
		&& sameScope(record.scope, pairSides(report));
}
