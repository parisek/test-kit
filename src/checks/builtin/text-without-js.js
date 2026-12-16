import { snapshot, finding } from './shared.js';
import { serverDocument, cutValue } from './server-html.js';
export const id = 'text-without-js';
export const title = 'Text without JavaScript';
export const basis = 'absolute';
export const applies = { artifacts: ['content'] };
const MAX_WORDS = 50000;
// Chosen values, not measured ones (R6.56).
const MIN_WORDS = 50;
const MIN_SHARE = 0.5;
const MAX_LINES = 20;
const MAX_LINE = 200;
const wordsOf = text => text.split(/\s+/).filter(Boolean).slice(0, MAX_WORDS).map(word => word.toLowerCase());

// R6.56: the share of the words of the settled page that the server HTML also holds, as multisets.
export function wordShare(serverText, settledText) {
  const server = new Map();
  const serverWords = wordsOf(serverText);
  for (const word of serverWords) server.set(word, (server.get(word) ?? 0) + 1);
  const settled = wordsOf(settledText);
  const left = new Map(server);
  let shared = 0;
  for (const word of settled) {
    const count = left.get(word) ?? 0;
    if (count > 0) { shared += 1; left.set(word, count - 1); }
  }
  return { serverWords: serverWords.length, settledWords: settled.length, sharedWords: shared, share: settled.length ? Math.round((shared / settled.length) * 1000) / 1000 : 1, server };
}

export function check(value, ctx = {}) {
  const page = snapshot(value);
  const { doc, findings } = serverDocument(ctx, id);
  if (!doc) return findings;
  const result = wordShare(doc.text, page.text);
  if (result.settledWords < MIN_WORDS || result.sharedWords / result.settledWords >= MIN_SHARE) return [];
  // R6.53: text under a hidden element whose end tag is missing is left out, so a low share cannot be decided. Never guess.
  if (doc.textUndecided) return [finding(ctx, id, `The check cannot decide the text: the ${cutValue(doc.textUndecided)} element with hidden has no end tag.`, { needsReview: true, element: cutValue(doc.textUndecided) })];
  // At most 20 lines of the settled text whose words are all absent from the server text.
  const lines = [];
  for (const line of page.text.split('\n')) {
    const words = wordsOf(line);
    if (!words.length || words.some(word => result.server.has(word))) continue;
    lines.push(line.trim().slice(0, MAX_LINE));
    if (lines.length >= MAX_LINES) break;
  }
  const { server, ...counts } = result;
  return [finding(ctx, id, `The server HTML holds ${Math.round(counts.share * 100)} % of the words of the settled page. A client without JavaScript misses the rest.`,
    { ...counts, lines, ...(page.omitted.text ? { settledCut: true } : {}) })];
}
