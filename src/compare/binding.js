// The binding of an artifact index entry (R9.28, #530). Two reports measured a scope the same way when the bindings
// of the scope are equal (the delta of R9.21 compares them). The hash covers, in the canonical key order of
// `settingsHash`: the comparator tool, version and settings hash; the tool, version and settings hash of the artifact
// in each run; the `recipe` of each capture (R5.6, a missing recipe as null); and `scope.checks` (R9.9).
import { settingsHash } from '../config/settings.js';
import { isPlain } from '../report/catalog.js';

// A provenance triple of an index side, or null when the side holds none.
function provenance(index) {
	if (!isPlain(index)) return null;
	const { tool, version, settingsHash: hash } = index;
	return [tool, version, hash].every((value) => typeof value === 'string') ? { tool, version, settingsHash: hash } : null;
}

// `artifact` is a row or target index entry. `ac` and `bc` are the capture entries of the cell in run A and run B,
// or null at target scope. An absolute index (R9.9) has `evidence` in place of `a`, `b` and `diff`: the evidence is
// the artifact of the run that the result is about, so it stands for run B.
export function artifactBinding(artifact, { ac = null, bc = null } = {}) {
	const absolute = isPlain(artifact.evidence);
	const checks = Array.isArray(artifact.scope?.checks) ? [...artifact.scope.checks].sort() : null;
	return settingsHash({
		comparator: absolute ? null : provenance(artifact.diff),
		a: absolute ? null : provenance(artifact.a),
		b: absolute ? provenance(artifact.evidence) : provenance(artifact.b),
		recipe: { a: isPlain(ac?.recipe) ? ac.recipe : null, b: isPlain(bc?.recipe) ? bc.recipe : null },
		checks,
	});
}
