import { snapshot, finding } from './shared.js';
import { serverDocument, capFindings } from './server-html.js';
export const id = 'json-ld';
export const title = 'Structured data (JSON-LD) in the server HTML';
export const basis = 'absolute';
export const applies = { artifacts: ['content'] };
const MAX_SCRIPTS = 20;
const MAX_BYTES = 256 * 1024;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

// The error of one top-level object, or null. A nested object inherits `@context` and is not checked.
function objectError(item) {
  if (!Object.hasOwn(item, '@context')) return 'A top-level object has no @context.';
  if (Object.hasOwn(item, '@graph')) {
    const graph = Array.isArray(item['@graph']) ? item['@graph'] : [item['@graph']];
    return graph.every(node => isObject(node) && Object.hasOwn(node, '@type')) ? null : 'An item of @graph has no @type.';
  }
  return Object.hasOwn(item, '@type') ? null : 'A top-level object has no @type.';
}

// R6.54: each `script type="application/ld+json"` parses to an object or a list of objects with @context and @type.
// The evidence names the index of the script and the error, never the whole text.
export function check(value, ctx = {}) {
  snapshot(value);
  const { doc, findings } = serverDocument(ctx, id);
  if (!doc) return findings;
  const out = [];
  doc.jsonLd.slice(0, MAX_SCRIPTS).forEach((text, script) => {
    let error = null;
    if (new TextEncoder().encode(text).length > MAX_BYTES) error = 'The script is above 256 KiB.';
    else {
      let parsed;
      try { parsed = JSON.parse(text); } catch { error = 'The script is not valid JSON.'; }
      if (!error) {
        const items = Array.isArray(parsed) ? parsed : [parsed];
        if (!items.length || !items.every(isObject)) error = 'The script is not an object or a list of objects.';
        else error = items.map(objectError).find(Boolean) ?? null;
      }
    }
    if (error) out.push(finding(ctx, id, `JSON-LD script ${script + 1}: ${error}`, { script, error }));
  });
  if (doc.jsonLd.length > MAX_SCRIPTS) out.push(finding(ctx, id, `The server HTML has ${doc.jsonLd.length} JSON-LD scripts. The check reads the first ${MAX_SCRIPTS}.`, { omitted: doc.jsonLd.length - MAX_SCRIPTS }));
  return capFindings(ctx, id, out);
}
