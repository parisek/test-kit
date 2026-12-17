// The browser part of the `interaction` artifact (R6.74 to R6.77). Four probes run on the open page after every read-only
// step and after the consent action. They change focus and the viewport, so they run last. The record is pure
// (`src/interaction/collect.js`).
import { interactionRecord, CONTROL_ROLES, MAX_PRESSES, TRAP_PRESSES, MAX_UNREACHABLE, MAX_CLIPPED, MAX_ANIMATIONS, REFLOW_WIDTH, PROBE_LIMIT_MS, STEP_MARGIN_MS } from '../interaction/collect.js';

const layerError = message => Object.assign(new Error(message), { layerMessage: message });

// The page helpers live under one random key for the time of the probe. Each value that leaves the page is checked in
// Node again (collect.js).
const INSTALL = ({ key, roles }) => {
  const kids = node => [...(node.children ?? [])];
  // Every element of the document, of the open shadow roots and of the same-origin frames, at most 20000.
  const walk = (root, out = []) => {
    for (const element of kids(root)) {
      if (out.length >= 20000) break;
      out.push(element);
      if (element.shadowRoot) walk(element.shadowRoot, out);
      if (element.tagName === 'IFRAME' || element.tagName === 'FRAME') { try { if (element.contentDocument?.documentElement) walk(element.contentDocument, out); } catch { /* Another origin. */ } }
      walk(element, out);
    }
    return out;
  };
  const style = element => element.ownerDocument.defaultView.getComputedStyle(element);
  const ring = element => { const value = style(element); return { outline: `${value.outlineStyle} ${value.outlineWidth} ${value.outlineColor}`, shadow: value.boxShadow,
    shows: (value.outlineStyle !== 'none' && parseFloat(value.outlineWidth) > 0) || value.boxShadow !== 'none' }; };
  const up = element => element.parentElement ?? (element.getRootNode() instanceof ShadowRoot ? element.getRootNode().host : null);
  const IMPLICIT = { A: el => el.hasAttribute('href') ? 'link' : null, BUTTON: () => 'button', SELECT: el => el.multiple || el.size > 1 ? 'listbox' : 'combobox', TEXTAREA: () => 'textbox', SUMMARY: () => 'button',
    INPUT: el => ({ checkbox: 'checkbox', radio: 'radio', button: 'button', submit: 'button', reset: 'button', image: 'button', range: 'slider', hidden: null })[el.type] ?? 'textbox' };
  const role = element => element.getAttribute('role')?.trim().split(/\s+/)[0] || IMPLICIT[element.tagName]?.(element) || element.tagName.toLowerCase();
  const name = element => {
    const by = element.getAttribute('aria-labelledby');
    const labelled = by ? by.split(/\s+/).map(id => element.ownerDocument.getElementById(id)?.textContent ?? '').join(' ') : '';
    const value = element.getAttribute('aria-label') || labelled || [...(element.labels ?? [])].map(label => label.textContent).join(' ') || element.getAttribute('alt')
      || (['INPUT', 'SELECT', 'TEXTAREA'].includes(element.tagName) ? '' : element.textContent) || element.getAttribute('title') || element.getAttribute('placeholder') || '';
    return value.replace(/\s+/g, ' ').trim().slice(0, 400);
  };
  // The deep focused element: through open shadow roots and same-origin frames. Another origin is one stop.
  const deep = () => {
    let element = document.activeElement;
    for (let depth = 0; element && depth < 50; depth++) {
      if (element.shadowRoot?.activeElement) { element = element.shadowRoot.activeElement; continue; }
      if (element.tagName === 'IFRAME' || element.tagName === 'FRAME') {
        let inner = null;
        try { inner = element.contentDocument?.activeElement; } catch { /* Another origin. */ }
        if (inner && inner !== element.contentDocument.body) { element = inner; continue; }
      }
      break;
    }
    return element;
  };
  const state = { baseline: new WeakMap(), visited: new WeakSet(), last: null };
  globalThis[key] = {
    // R6.75: the probe starts at the top of the document. The style without focus is read once, before the first press,
    // for each element and its two ancestors.
    start() {
      const body = document.body ?? document.documentElement;
      const had = body.hasAttribute('tabindex');
      if (!had) body.setAttribute('tabindex', '-1');
      body.focus({ preventScroll: true });
      body.blur();
      if (!had) body.removeAttribute('tabindex');
      for (const element of walk(document)) state.baseline.set(element, ring(element));
    },
    step() {
      const element = deep();
      if (!element || element === document.body || element === document.documentElement) return { left: true };
      const same = element === state.last;
      state.last = element;
      state.visited.add(element);
      state.current = element;
      // R6.75: a frame of another origin is one stop and never a trap. The probe cannot read the focus style inside it,
      // so the stop reads `visible: null` (section 6: an unmeasured value is null). A closed shadow root is found in Node.
      if (element.tagName === 'IFRAME' || element.tagName === 'FRAME') return { same, opaque: true, stop: { role: role(element), name: name(element), visible: null } };
      let visible = false;
      for (let node = element, level = 0; node && level <= 2; node = up(node), level++) {
        // A focus style with a CSS transition starts at its unfocused value. The probe finishes the transitions of the
        // element first, so it reads the end value of the focus style.
        for (const animation of node.getAnimations?.() ?? []) if (animation instanceof CSSTransition) { try { animation.finish(); } catch { /* An endless one stays. */ } }
        const now = ring(node);
        const before = state.baseline.get(node);
        if (now.shows && (!before || before.outline !== now.outline || before.shadow !== now.shadow)) { visible = true; break; }
      }
      // R6.75: Tab moves through the fields of a date or time input inside its user-agent shadow root. The input keeps the
      // focus, so it is one stop and never a trap.
      const fields = element.tagName === 'INPUT' && ['date', 'time', 'datetime-local', 'month', 'week'].includes(element.type);
      return { same, fields, host: !element.shadowRoot, stop: { role: role(element), name: name(element), visible } };
    },
    unreachable(max) {
      const list = [];
      let total = 0;
      for (const element of walk(document)) {
        const value = role(element);
        if (!roles.includes(value) || state.visited.has(element)) continue;
        const box = element.getBoundingClientRect();
        if (box.width <= 0 || box.height <= 0) continue;
        total += 1;
        if (list.length < max) list.push({ role: value, name: name(element) });
      }
      return { list, total };
    },
    overflow(maxClipped) {
      const root = document.documentElement;
      const path = element => {
        const parts = [];
        for (let node = element; node && node.nodeType === 1 && parts.length < 4; node = node.parentElement) {
          if (node.id) { parts.unshift(`#${node.id}`); break; }
          const same = node.parentElement ? [...node.parentElement.children].filter(child => child.tagName === node.tagName) : [node];
          parts.unshift(same.length > 1 ? `${node.tagName.toLowerCase()}:nth-of-type(${same.indexOf(node) + 1})` : node.tagName.toLowerCase());
        }
        return parts.join(' > ');
      };
      const clipped = [];
      let count = 0;
      for (const element of walk(document)) {
        const value = style(element);
        if (value.overflowX !== 'hidden') continue;
        if (element.scrollWidth <= element.clientWidth + 1 || !element.textContent.trim()) continue;
        count += 1;
        if (clipped.length < maxClipped) clipped.push(path(element));
      }
      // R6.76: the page is wider than the viewport. A viewport whose overflow-x is hidden or clip cannot scroll sideways
      // (the value of html, else the value of body that the browser moves to the viewport), so its overflow is no finding.
      const own = style(root).overflowX;
      const viewport = own !== 'visible' ? own : document.body ? style(document.body).overflowX : 'visible';
      return { width: innerWidth, height: innerHeight, overflowX: root.scrollWidth > innerWidth + 1 && !['hidden', 'clip'].includes(viewport), clipped, clippedCount: count };
    },
    motion(max) {
      const running = document.getAnimations().filter(animation => animation.playState === 'running');
      return { count: running.length, animations: running.slice(0, max).map(animation => {
        const timing = animation.effect?.getComputedTiming?.() ?? {};
        return { name: String(animation.animationName ?? animation.transitionProperty ?? animation.id ?? '').slice(0, 400),
          iterations: timing.iterations === Infinity ? null : Number.isFinite(timing.iterations) ? timing.iterations : 0, durationMs: Number(timing.duration) || 0 };
      }) };
    },
    current() { return state.current; },
    remove() { delete globalThis[key]; },
  };
};

const frames = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));

// `left()` gives the milliseconds left before the cell deadline. Returns { record, failure } for `storeLayer`.
export async function runInteraction({ page, viewport, left, clock = () => performance.now(), limitMs = PROBE_LIMIT_MS }) {
  if (left() < limitMs + STEP_MARGIN_MS) throw layerError('The interaction step did not start: no time left in the cell.');
  const end = clock() + limitMs;
  let stopped = false;
  const key = `__testKitProbe${Math.random().toString(36).slice(2)}`;
  const call = (method, ...args) => page.evaluate(({ key, method, args }) => globalThis[key][method](...args), { key, method, args });
  const raw = {};
  // R6.75: a closed shadow root hides its focus from the page, so the deep element is its host. The DevTools protocol
  // reads, without a change to the page, whether the focused element holds a closed shadow root.
  let cdp = null;
  const closedHost = async () => {
    cdp ??= await page.context().newCDPSession(page);
    const { result } = await cdp.send('Runtime.evaluate', { expression: `globalThis[${JSON.stringify(key)}].current()` });
    if (!result?.objectId) return false;
    try {
      const { node } = await cdp.send('DOM.describeNode', { objectId: result.objectId, depth: 0 });
      return (node.shadowRoots ?? []).some(root => root.shadowRootType === 'closed');
    } finally { await cdp.send('Runtime.releaseObject', { objectId: result.objectId }).catch(() => {}); }
  };
  const run = async () => {
    await page.evaluate(INSTALL, { key, roles: CONTROL_ROLES });
    // R6.75: keyboard.
    try {
      await call('start');
      const focus = [];
      let repeats = 0;
      let trap = false;
      let ended = false;
      for (let press = 0; press < MAX_PRESSES && !stopped; press++) {
        await page.keyboard.press('Tab');
        const result = await call('step');
        if (result.left) { ended = true; break; }
        if (result.host && await closedHost()) { result.opaque = true; result.stop.visible = null; }
        repeats = result.same ? repeats + 1 : 1;
        if (!result.same) focus.push(result.stop);
        if (repeats >= TRAP_PRESSES && !result.opaque && !result.fields) { trap = true; break; }
      }
      if (stopped) return;
      raw.keyboard = { focus, trap, capped: !ended && !trap, ...(ended ? await call('unreachable', MAX_UNREACHABLE).then(({ list, total }) => ({ unreachable: list, unreachableCount: total })) : { unreachable: null }) };
    } catch { raw.keyboard = { error: 'The keyboard probe failed.' }; }
    // R6.76: zoom 200 % (half the CSS viewport) and reflow (320 CSS px). The viewport is restored after reflow.
    try {
      try {
        if (stopped) return;
        await page.setViewportSize({ width: Math.max(1, Math.floor(viewport.width / 2)), height: Math.max(1, Math.floor(viewport.height / 2)) });
        await frames(page);
        raw.zoom = await call('overflow', MAX_CLIPPED);
      } catch { raw.zoom = { error: 'The zoom probe failed.' }; }
      try {
        if (stopped) return;
        await page.setViewportSize({ width: REFLOW_WIDTH, height: viewport.height });
        await frames(page);
        raw.reflow = await call('overflow', MAX_CLIPPED);
      } catch { raw.reflow = { error: 'The reflow probe failed.' }; }
    } finally { await page.setViewportSize({ width: viewport.width, height: viewport.height }).catch(() => {}); }
    // R6.77: reduced motion.
    try {
      if (stopped) return;
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await frames(page);
      raw.motion = await call('motion', MAX_ANIMATIONS);
    } catch { raw.motion = { error: 'The motion probe failed.' }; }
  };
  let timer;
  const limited = new Promise(resolve => { timer = setTimeout(() => { stopped = true; resolve('limit'); }, Math.max(0, end - clock())); });
  try {
    const outcome = await Promise.race([run().then(() => 'done', () => 'error'), limited]);
    if (outcome === 'error') throw layerError('The interaction probes failed.');
    const record = interactionRecord(raw, 'The probes reached their time limit.');
    // Section 6, "New layers": a step that reaches its limit fails its artifact. The probes that finished stay in the file.
    return { record, failure: outcome === 'limit' ? `The interaction step reached its time limit of ${limitMs} ms.` : null };
  } finally {
    clearTimeout(timer);
    // A page whose main thread is blocked never answers. The clean-up waits at most 500 ms, so the step keeps its limit.
    let wait;
    await Promise.race([Promise.all([call('remove').catch(() => {}), cdp?.detach().catch(() => {})]), new Promise(resolve => { wait = setTimeout(resolve, 500); })]);
    clearTimeout(wait);
  }
}
