// R6.78, R6.79: facts about a failed behavior step. The parser and the reader are pure; `factsHelper` only reads the page.
export const FAILURE_CAUSES = Object.freeze(['intercepted', 'not-visible', 'not-enabled', 'detached', 'outside-viewport', 'timeout', 'other']);
export const PREVIEW_CHARS = 200;
// The parser reads at most this many characters of an error message. A longer call log is cut.
const MESSAGE_CHARS = 64 * 1024;
const ANSI = /\u001b\[[0-?]*[ -/]*[@-~]/g;
const INTERCEPTS = ' intercepts pointer events';
const CALL_LOG_CAUSES = [
  [/^element is not visible$/, 'not-visible'],
  [/^element is not enabled$/, 'not-enabled'],
  [/^element (?:is not attached to the DOM|was detached from the DOM)/i, 'detached'],
  [/^element is outside of the viewport$/, 'outside-viewport']
];
const preview = value => value.slice(0, PREVIEW_CHARS);
const lineOf = raw => raw.replace(ANSI, '').trim().replace(/^(?:-|\d+ ×)\s*/, '').trim();

// The cause of a failed step, from the error message of Playwright and its call log.
// `timedOut` is true when the step timer of the engine ended the step: the cause is then `timeout`, without `covering`.
export function failureFromError(message, { timedOut = false } = {}) {
  if (timedOut) return { cause: 'timeout' };
  const textValue = String(message ?? '').slice(0, MESSAGE_CHARS);
  const [header = '', ...rest] = textValue.split('\n');
  const logStart = rest.findIndex(line => line.trim() === 'Call log:');
  const log = logStart < 0 ? [] : rest.slice(logStart + 1).map(lineOf).filter(Boolean);
  // The last line that names a cause wins: it is the latest state of the element before the action ended.
  for (let index = log.length - 1; index >= 0; index--) {
    const line = log[index];
    if (line.endsWith(INTERCEPTS)) {
      let covering = line.slice(0, -INTERCEPTS.length);
      // Playwright prints `<hit> from <parent> subtree` when the hit element is inside another element.
      if (covering.endsWith(' subtree')) { const cut = covering.lastIndexOf(' from <'); if (cut > 0) covering = covering.slice(0, cut); }
      return { cause: 'intercepted', covering: preview(covering) };
    }
    for (const [pattern, cause] of CALL_LOG_CAUSES) if (pattern.test(line)) return { cause };
  }
  const plainHeader = header.replace(ANSI, '');
  if (/\bElement is not attached to the DOM\b/i.test(plainHeader)) return { cause: 'detached' };
  if (/\bTimeout \d+ms exceeded\b/.test(plainHeader)) return { cause: 'timeout' };
  return { cause: 'other' };
}

const isBox = box => box && typeof box === 'object' && !Array.isArray(box) && ['x', 'y', 'width', 'height'].every(key => Number.isFinite(box[key])) && box.width >= 0 && box.height >= 0 && Object.keys(box).length === 4;
const isTarget = target => {
  if (!target || typeof target !== 'object' || Array.isArray(target) || !isBox(target.box)) return false;
  const keys = Object.keys(target);
  if (keys.some(key => !['box', 'top', 'inside', 'inFrame'].includes(key))) return false;
  if (target.top !== null && (typeof target.top !== 'string' || !target.top || target.top.length > PREVIEW_CHARS)) return false;
  if (target.inside !== null && typeof target.inside !== 'boolean') return false;
  if ((target.top === null) !== (target.inside === null)) return false;
  return target.inFrame === undefined || (target.inFrame === true && target.top !== null);
};

// R6.79: a reader accepts `failure` only within the bounds of R6.78. Any other value is ignored as a whole (undefined).
export function readFailure(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !FAILURE_CAUSES.includes(value.cause)) return undefined;
  if (Object.keys(value).some(key => !['cause', 'covering', 'target'].includes(key))) return undefined;
  if (value.covering !== undefined && (value.cause !== 'intercepted' || typeof value.covering !== 'string' || value.covering.length > PREVIEW_CHARS)) return undefined;
  if (value.target !== undefined && !isTarget(value.target)) return undefined;
  return value;
}

// Drop a `failure` that is out of bounds, and a `failure` on a step that did not fail. Changes the step in place.
export function keepFailure(step) {
  if (!step || step.failure === undefined) return step;
  if (step.state !== 'failed' || readFailure(step.failure) === undefined) delete step.failure;
  return step;
}

// R6.78: the helper that a contract gets as `run(page, instance, facts)`. `facts.at(locator)` reads the box of the
// first match and the element at its centre. It changes nothing on the page. The last call of a step wins: a call
// that finds no match, fails or reads an invalid value clears the target of an earlier call.
export function factsHelper({ timeoutMs = 1000 } = {}) {
  let target;
  const facts = Object.freeze({
    async at(locator) {
      target = undefined;
      try {
        const first = locator.first();
        if (await first.count() === 0) return null;
        const read = await first.evaluate((element, limit) => {
          const rect = element.getBoundingClientRect();
          const hit = element.ownerDocument.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
          const name = node => {
            let value = node.tagName.toLowerCase();
            if (node.id) value += `#${node.id}`;
            const classes = typeof node.className === 'string' ? node.className.split(/\s+/).filter(Boolean).slice(0, 3) : [];
            for (const item of classes) value += `.${item}`;
            return value.slice(0, limit);
          };
          const box = { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
          if (!hit) return { box, top: null, inside: null };
          const result = { box, top: name(hit), inside: hit === element || element.contains(hit) };
          if (hit.tagName === 'IFRAME' || hit.tagName === 'FRAME') result.inFrame = true;
          return result;
        }, PREVIEW_CHARS, { timeout: timeoutMs });
        const round = value => Math.round(value * 100) / 100;
        const box = Object.fromEntries(['x', 'y', 'width', 'height'].map(key => [key, round(Number(read?.box?.[key]))]));
        const next = { box, top: typeof read?.top === 'string' ? read.top.slice(0, PREVIEW_CHARS) || null : null, inside: typeof read?.inside === 'boolean' ? read.inside : null };
        if (next.top === null) next.inside = null;
        if (read?.inFrame === true && next.top !== null) next.inFrame = true;
        if (!isTarget(next)) return null;
        target = next;
        return { ...next, box: { ...next.box } };
      } catch { return null; }
    }
  });
  return { facts, target: () => target };
}
