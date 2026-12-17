import { snapshot, finding } from './shared.js';
import { serverDocument, undecided } from './server-html.js';
export const id = 'landmarks';
export const title = 'One main landmark in the server HTML';
export const basis = 'absolute';
export const applies = { artifacts: ['content'] };
const isMain = element => element.name === 'main' || (typeof element.attrs.role === 'string' && element.attrs.role.trim().toLowerCase() === 'main');
// R6.55: the body has one `main` element or element with `role="main"`. A hidden one does not count.
export function check(value, ctx = {}) {
  snapshot(value);
  const { doc, findings } = serverDocument(ctx, id);
  if (!doc) return findings;
  const mains = doc.elements.filter(isMain);
  const open = mains.filter(element => element.hiddenOpen);
  if (open.length) return [undecided(ctx, id, open[0])];
  if (!mains.length) return [finding(ctx, id, 'The body of the server HTML has no main landmark.')];
  if (mains.length > 1) return [finding(ctx, id, `The body of the server HTML has ${mains.length} main landmarks.`, { count: mains.length })];
  return [];
}
