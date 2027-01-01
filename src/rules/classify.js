import { isHash, ruleApplies } from './model.js';
import { recordCovers } from './known.js';
import { findingBasis } from '../report/catalog.js';
import { byId } from '../report/lookup.js';
import { isAllowlisted } from '../allowlist/model.js';
import { isDecided } from '../decisions/model.js';
import { isStanding } from '../standing/model.js';
export function findingIsExplained(report, finding) {
  // ADR 0004, section 7: an absolute finding becomes explained only through an active allowlist entry (R9.12).
  // No cause, no known difference and no normalizer explains it. This fails closed.
  if (findingBasis(report, finding) === 'absolute') return isAllowlisted(report, finding);
  // R9.14: a layout finding becomes explained only through an active `report-only` decision for its design value.
  // No cause and no known difference explains it (`record-known` refuses the artifact). This fails closed.
  if (finding?.artifact === 'layout') return isDecided(report, finding);
  // R9.15: a known difference wins, because it is the narrower record. Else a standing entry may explain a relative
  // `screenshot` finding inside its scope and bound. `isStanding` checks the bound against the cell again. It fails closed.
  return relativeIsExplained(report, finding) || isStanding(report, finding);
}
function relativeIsExplained(report, finding) {
  const cause = byId(report.causes, finding.causeId);
  if (cause?.known !== true) return false;
  if (!Object.hasOwn(cause, 'acceptance')) return report.meta?.comparisonPolicyHash === undefined; // Legacy unscoped causes retain their contract.
  if (!report.pair) return false;
  const accepted = finding.acceptance;
  if (!accepted || !isHash(accepted.fingerprint) || accepted.fingerprint !== finding.evidenceFingerprint || accepted.aRunId !== report.pair.aRunId || accepted.bRunId !== report.pair.bRunId || accepted.pairKey !== report.pair.key
    || accepted.targetId !== finding.targetId || accepted.viewportId !== finding.viewportId || accepted.artifact !== finding.artifact) return false;
  if (cause.acceptance === 'normalization') {
    const target = byId(report.entries, finding.targetId);
    const diff = byId(target?.viewports, finding.viewportId)?.artifacts?.html?.diff;
    return diff?.rawChanged === true && diff.changed === false && diff.policyHash === report.meta?.comparisonPolicyHash
      && accepted.policyHash === report.meta?.comparisonPolicyHash
      && Array.isArray(accepted.ruleIds) && Array.isArray(diff.firedRuleIds) && diff.firedRuleIds.length === accepted.ruleIds.length
      && diff.firedRuleIds.every(id => accepted.ruleIds.includes(id))
      && finding.artifact === 'html' && Array.isArray(accepted.ruleIds) && accepted.ruleIds.length <= 50 && new Set(accepted.ruleIds).size === accepted.ruleIds.length && accepted.ruleIds.length > 0
      && accepted.ruleIds.every(id => typeof id === 'string' && Object.hasOwn(report.rules ?? {}, id) && ruleApplies(report.rules?.[id], { pairKey: report.pair.key, kind: report.pair.kind, targetId: finding.targetId, artifact: finding.artifact }));
  }
  if (cause.acceptance !== 'recorded-evidence') return false;
  const records = report.known_diffs?.[report.pair.key];
  return Array.isArray(records) && records.some(record => record && record.target === finding.targetId
    && record.viewport === finding.viewportId && record.artifact === finding.artifact
    && record.cause === cause.id && record.evidence?.policyHash === accepted.policyHash && accepted.policyHash === report.meta?.comparisonPolicyHash
    && recordCovers(report, finding, record));
}
