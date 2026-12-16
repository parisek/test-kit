// The browser side of the `aria` artifact (R6.71): the Playwright aria snapshot of the `body`, or of the first match of
// each selector of the target (the scope of the screenshot and of `content`, R5.17, R7.9). The record is pure
// (`src/aria/collect.js`).
import { ariaRecord } from '../aria/collect.js';

export async function readAria(page, target) {
  const selectors = target.selector === undefined ? ['body'] : Array.isArray(target.selector) ? target.selector : [target.selector];
  const texts = [];
  for (const selector of selectors) texts.push(await page.locator(selector).first().ariaSnapshot());
  return ariaRecord(texts);
}
