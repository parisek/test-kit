import { snapshot, finding } from './shared.js';
import { serverDocument, cutValue, capFindings } from './server-html.js';
export const id = 'robots-noindex';
export const title = 'No noindex in the server HTML';
export const basis = 'absolute';
export const applies = { artifacts: ['content'] };
const NAMES = ['robots', 'googlebot'];
// R6.54: a robots or googlebot meta anywhere in the document with `noindex` or `none`. The header X-Robots-Tag is not stored,
// so a pass says "no noindex in the HTML", not "indexable".
export function check(value, ctx = {}) {
  snapshot(value);
  const { doc, findings } = serverDocument(ctx, id);
  if (!doc) return findings;
  const out = [];
  for (const attrs of doc.metas) {
    const name = typeof attrs.name === 'string' ? attrs.name.trim().toLowerCase() : '';
    if (!NAMES.includes(name)) continue;
    const tokens = (typeof attrs.content === 'string' ? attrs.content : '').split(',').map(token => token.trim().toLowerCase());
    const token = tokens.find(item => item === 'noindex' || item === 'none');
    if (token) out.push(finding(ctx, id, `The server HTML asks ${name} not to index the page (${token}).`, { name, content: cutValue(attrs.content) }));
  }
  return capFindings(ctx, id, out);
}
