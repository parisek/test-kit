// The browser side of the `aria` artifact (R6.71): the Playwright aria snapshot of the `body`, or of the first match of
// each selector of the target (the scope of the screenshot and of `content`, R5.17, R7.9). The record is pure
// (`src/aria/collect.js`).
import { ariaRecord } from '../aria/collect.js';

const ARIA_TIMEOUT_MS = 5000;
const MARGIN_MS = 1000;
const layerError = message => Object.assign(new Error(message), { layerMessage: message });

// `left()` gives the milliseconds left before the cell deadline. Each read waits at most 5000 ms and never past the
// deadline minus 1000 ms, so a slow snapshot fails aria only and the cell keeps its other artifacts.
export async function readAria(page, target, left = () => Infinity) {
  const selectors = target.selector === undefined ? ['body'] : Array.isArray(target.selector) ? target.selector : [target.selector];
  const texts = [];
  // A selector that matches nothing fails this artifact at once. It never waits for the cell deadline, so the cell
  // keeps its other artifacts (section 6, "New layers").
  for (const selector of selectors) {
    const root = page.locator(selector).first();
    if (await root.count() === 0) throw layerError('The aria snapshot is unavailable: a selector matches no element.');
    const timeout = Math.min(ARIA_TIMEOUT_MS, left() - MARGIN_MS);
    if (timeout <= 0) throw layerError('The aria snapshot did not start: no time left in the cell.');
    try { texts.push(await root.ariaSnapshot({ timeout })); }
    catch (error) { throw error?.name === 'TimeoutError' ? layerError('The aria snapshot reached its time limit.') : error; }
  }
  return ariaRecord(texts);
}
