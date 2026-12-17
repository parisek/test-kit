import { snapshot, finding } from './shared.js';
import { serverDocument, cutValue } from './server-html.js';
export const id = 'meta-description';
export const title = 'Meta description in the server HTML';
export const basis = 'absolute';
export const applies = { artifacts: ['content'] };
// R6.54: exactly one `meta name="description"` in the head, with text.
export function check(value, ctx = {}) {
  snapshot(value);
  const { doc, findings } = serverDocument(ctx, id);
  if (!doc) return findings;
  const found = doc.head.metas.filter(attrs => typeof attrs.name === 'string' && attrs.name.trim().toLowerCase() === 'description');
  if (!found.length) return [finding(ctx, id, 'The head of the server HTML has no meta description.')];
  if (found.length > 1) return [finding(ctx, id, `The head of the server HTML has ${found.length} meta descriptions.`, { count: found.length })];
  if (typeof found[0].content !== 'string' || !found[0].content.trim()) return [finding(ctx, id, 'The meta description of the server HTML is empty.', { content: cutValue(found[0].content ?? '') })];
  return [];
}
