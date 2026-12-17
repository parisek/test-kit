import { snapshot, finding } from './shared.js';
import { serverDocument, capFindings, undecided, describe } from './server-html.js';
export const id = 'control-label';
export const title = 'Names of controls in the server HTML';
export const basis = 'absolute';
export const applies = { artifacts: ['content'] };
const NO_NAME_NEEDED = ['hidden', 'submit', 'reset', 'button', 'image'];
const text = value => typeof value === 'string' && value.trim() !== '';
const typeOf = attrs => (typeof attrs.type === 'string' && attrs.type.trim() ? attrs.type.trim().toLowerCase() : 'text');
// A control: an input of a type that needs a name, a select or a textarea.
const isControl = element => (element.name === 'input' && !NO_NAME_NEEDED.includes(typeOf(element.attrs))) || element.name === 'select' || element.name === 'textarea';
const ariaName = attrs => text(attrs['aria-label']) || text(attrs['aria-labelledby']) || text(attrs.title);

// R6.55: each control, button and image input needs a name in the server HTML. A hidden element does not count.
export function check(value, ctx = {}) {
  snapshot(value);
  const { doc, findings } = serverDocument(ctx, id);
  if (!doc) return findings;
  const out = [];
  for (const element of doc.elements) {
    const { attrs } = element;
    let message = null, needsLabel = false;
    if (isControl(element)) {
      // A name from the enclosing label alone cannot be decided when the end tag of that label is missing (R6.53).
      needsLabel = !ariaName(attrs) && !(text(attrs.id) && doc.labelFor.has(attrs.id));
      if (needsLabel && !(element.inLabel && !element.labelOpen)) message = `A ${element.name} has no name in the server HTML.`;
    } else if (element.name === 'button') {
      if (!text(element.text) && !text(attrs['aria-label']) && !text(attrs.title) && !element.imageAlt) message = 'A button has no text or name in the server HTML.';
    } else if (element.name === 'input' && typeOf(attrs) === 'image') {
      if (!text(attrs.alt)) message = 'An image input has no alt text in the server HTML.';
    }
    if (!message) continue;
    out.push(element.hiddenOpen || (needsLabel && element.labelOpen) ? undecided(ctx, id, element) : finding(ctx, id, message, describe(element)));
  }
  return capFindings(ctx, id, out);
}
