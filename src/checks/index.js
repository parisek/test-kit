import * as headingOutline from './builtin/heading-outline.js';
import * as lang from './builtin/lang.js';
import * as emptyAlt from './builtin/empty-alt.js';
import * as emptyTitle from './builtin/empty-title.js';
import * as internalLinks from './builtin/internal-links.js';
import * as textDifference from './builtin/text-difference.js';
import * as expectText from './builtin/expect-text.js';
import * as metaDescription from './builtin/meta-description.js';
import * as canonical from './builtin/canonical.js';
import * as robotsNoindex from './builtin/robots-noindex.js';
import * as jsonLd from './builtin/json-ld.js';
import * as landmarks from './builtin/landmarks.js';
import * as buttonLink from './builtin/button-link.js';
import * as controlLabel from './builtin/control-label.js';
import * as textWithoutJs from './builtin/text-without-js.js';
export const CHECK_VERSION = '1.2.0';
// Comparison sidecars of these versions still load. Add a version here when CHECK_VERSION moves on.
export const READABLE_CHECK_VERSIONS = Object.freeze(['1.0.0', '1.1.0', CHECK_VERSION]);
export const builtinChecks = Object.freeze(Object.fromEntries([headingOutline, lang, emptyAlt, emptyTitle, internalLinks, textDifference, expectText, metaDescription, canonical, robotsNoindex, jsonLd, landmarks, buttonLink, controlLabel, textWithoutJs].map(plugin => [plugin.id, plugin])));
// R6.53: the machine readability checks read the stored `html` artifact. The group name selects all eight, in this order.
export const MACHINE_READABILITY = Object.freeze(['meta-description', 'canonical', 'robots-noindex', 'json-ld', 'landmarks', 'button-link', 'control-label', 'text-without-js']);
export const CHECK_GROUPS = Object.freeze({ 'machine-readability': MACHINE_READABILITY });
// The selection with each group name replaced by its checks. A repeat stays, so the caller's check of repeats fails it (R7.7).
export const expandCheckGroups = ids => ids.flatMap(id => Object.hasOwn(CHECK_GROUPS, id) ? CHECK_GROUPS[id] : [id]);
export const needsServerHtml = ids => ids.some(id => MACHINE_READABILITY.includes(id));
export function runContentChecks(snapshot, ids, context = {}) {
  if (!Array.isArray(ids) || ids.length > 50 || new Set(ids).size !== ids.length) throw new Error('Invalid content check selection.');
  const selected = ids.map(id => {
    if (!Object.hasOwn(builtinChecks, id)) throw new Error('Unknown content check.');
    return builtinChecks[id];
  });
  return selected.flatMap(plugin => plugin.check(snapshot, context));
}
