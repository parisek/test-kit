// The browser side of the `aria` artifact (R6.71): the Playwright aria snapshot of the `body`, or of the first match of
// each selector of the target (the scope of the screenshot and of `content`, R5.17, R7.9). The record is pure
// (`src/aria/collect.js`).
import { ariaRecord } from '../aria/collect.js';

const ARIA_TIMEOUT_MS = 5000;

export async function readAria(page, target) {
  const selectors = target.selector === undefined ? ['body'] : Array.isArray(target.selector) ? target.selector : [target.selector];
  const texts = [];
  // A selector that matches nothing fails this artifact at once. It never waits for the cell deadline, so the cell
  // keeps its other artifacts (section 6, "New layers").
  for (const selector of selectors) {
    const root = page.locator(selector).first();
    if (await root.count() === 0) throw Object.assign(new Error('no match'), { layerMessage: 'The aria snapshot is unavailable: a selector matches no element.' });
    texts.push(await root.ariaSnapshot({ timeout: ARIA_TIMEOUT_MS }));
  }
  return ariaRecord(texts);
}
