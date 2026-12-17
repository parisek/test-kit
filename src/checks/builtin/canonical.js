import { snapshot, finding } from './shared.js';
import { serverDocument, cutValue } from './server-html.js';
export const id = 'canonical';
export const title = 'Canonical link in the server HTML';
export const basis = 'absolute';
export const applies = { artifacts: ['content'] };
const isCanonical = attrs => typeof attrs.rel === 'string' && attrs.rel.toLowerCase().split(/[\t\n\f\r ]+/).includes('canonical');
// R6.54: at most one `link rel="canonical"` in the head, with an href that parses against the side origin and the target path.
// A page without one has no finding: the link is optional. The check never fetches the URL.
export function check(value, ctx = {}) {
  snapshot(value);
  const { doc, findings } = serverDocument(ctx, id);
  if (!doc) return findings;
  const found = doc.head.links.filter(isCanonical);
  if (found.length > 1) return [finding(ctx, id, `The head of the server HTML has ${found.length} canonical links.`, { count: found.length })];
  if (!found.length) return [];
  const href = typeof found[0].href === 'string' ? found[0].href.trim() : '';
  let base = null;
  try { base = new URL(ctx.pagePath ?? '/', ctx.origin); } catch { /* no base: only an absolute URL parses */ }
  let parses = false;
  try { new URL(href, base ?? undefined); parses = href !== ''; } catch { parses = false; }
  return parses ? [] : [finding(ctx, id, href ? 'The canonical link of the server HTML is not a valid URL.' : 'The canonical link of the server HTML has an empty href.', { href: cutValue(href) })];
}
