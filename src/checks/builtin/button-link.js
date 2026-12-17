import { snapshot, finding } from './shared.js';
import { serverDocument, capFindings, undecided, describe } from './server-html.js';
export const id = 'button-link';
export const title = 'Buttons that are not buttons in the server HTML';
export const basis = 'absolute';
export const applies = { artifacts: ['content'] };
const declaresButton = attrs => typeof attrs.role === 'string' && attrs.role.trim().toLowerCase() === 'button';
function problem(element) {
  const { name, attrs } = element;
  if (name === 'a') {
    if (declaresButton(attrs)) return null;
    if (!Object.hasOwn(attrs, 'href')) return Object.hasOwn(attrs, 'onclick') ? 'A link with no href acts as a button.' : null;
    const href = attrs.href.replace(/^[\t\n\f\r ]+/, '').toLowerCase();
    if (href === '#') return 'A link to # acts as a button.';
    if (href.startsWith('javascript:')) return 'A javascript: link acts as a button.';
    return null;
  }
  if ((name === 'div' || name === 'span') && Object.hasOwn(attrs, 'onclick') && !Object.hasOwn(attrs, 'role')) return `A ${name} with onclick and no role acts as a button.`;
  return null;
}
// R6.55: an element that acts as a button but is not one. A hidden element does not count.
export function check(value, ctx = {}) {
  snapshot(value);
  const { doc, findings } = serverDocument(ctx, id);
  if (!doc) return findings;
  const out = [];
  for (const element of doc.elements) {
    const message = problem(element);
    if (message) out.push(element.hiddenOpen ? undecided(ctx, id, element) : finding(ctx, id, message, describe(element)));
  }
  return capFindings(ctx, id, out);
}
