// The browser side of the `consent` artifact (R6.60 to R6.62). The route of the capture passes each decided request to
// `request`. After the read-only steps, `act` waits for the end of the window, reads the cookies of that moment, and runs
// the consent action. The groups and the record are pure (`src/consent/collect.js`).
import { createConsentLog, markLoaded, recordConsentRequest, failConsent, consentRecord, cookieBarSettings, AFTER_MS, FIND_MS, STEP_EXTRA_MS, STEP_MARGIN_MS } from '../consent/collect.js';

const layerError = message => Object.assign(new Error(message), { layerMessage: message });
const sleep = ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));

export function watchConsent({ config, side, startedAt, clock = () => performance.now() }) {
  const { accept, waitMs } = cookieBarSettings(config);
  const log = createConsentLog({ origin: config.sides[side].origin, remote: config.sides[side].remote === true, startedAt });
  let cookieTimer = null;
  let cookies = null;
  // R6.62: a new document of the page that the click causes ends the after window. A same-document URL change
  // (pushState, a hash) sends no navigation request, so it does not end it. From the navigation on, no request goes
  // into `after`, but a write or a navigation to another origin still fails consent (`log.navigated`).
  let onNavigation = null;
  return {
    log,
    request: ({ url, resourceType, outcome }) => recordConsentRequest(log, { url, resourceType, outcome, at: clock() }),
    fail: reason => failConsent(log, reason),
    popup: () => { log.popup = true; },
    // The route calls it for a top-level navigation request of the page while the click acts.
    navigation: () => { if (!log.clicked) return; log.navigated = true; if (log.stage === 'after') log.stage = 'closed'; onNavigation?.(); },
    // The load event of the navigation. The cookies of the context are read at the end of the window, also when a
    // read-only step still runs then (R6.61).
    loaded(context) {
      markLoaded(log, clock(), waitMs);
      cookies = new Promise(resolve => {
        cookieTimer = setTimeout(() => { context.cookies().then(resolve, () => resolve(null)); }, Math.max(0, log.windowEnd - clock()));
      });
    },
    dispose() { if (cookieTimer) clearTimeout(cookieTimer); },
    // `left()` gives the milliseconds left before the cell deadline. Returns { record, failure }.
    async act({ page, left, sweep }) {
      if (log.windowEnd === null) throw layerError('The consent window has no load event.');
      // Section 6: the rest of the window plus 8000 ms, also without `accept` (the cookies are read at the window end).
      const limit = Math.max(0, log.windowEnd - clock()) + STEP_EXTRA_MS;
      if (left() < limit + STEP_MARGIN_MS) throw layerError('The consent step did not start: no time left in the cell.');
      let timer;
      let over = false;
      const limited = new Promise((_, reject) => { timer = setTimeout(() => { over = true; log.stage = 'closed'; reject(layerError('The consent step reached its time limit.')); }, limit); });
      try {
        return await Promise.race([limited, (async () => {
          // When the read-only steps end early, the step waits for the rest of the window (R6.61).
          await sleep(log.windowEnd - clock());
          const list = await cookies;
          if (!Array.isArray(list)) throw layerError('The cookies of the window could not be read.');
          log.stage = 'late';
          let action = 'none';
          if (accept) {
            const button = page.locator(accept).filter({ visible: true }).first();
            let found = true;
            try { await button.waitFor({ state: 'visible', timeout: FIND_MS }); }
            catch (error) {
              if (error?.name !== 'TimeoutError') { failConsent(log, 'The cookieBar.accept selector is invalid.'); return { record: consentRecord(log, { waitMs, sweep, cookies: list, action: 'failed' }), failure: log.failure }; }
              found = false;
            }
            if (!found) action = 'not-found';
            else {
              // R6.62: the requests of the next 3000 ms are `after`. A navigation that the click causes ends this window.
              const ended = new Promise(resolve => { onNavigation = resolve; });
              // After the limit the step does nothing more: no click, and no exception of R6.62.
              if (over) return { record: consentRecord(log, { waitMs, sweep, cookies: list, action }), failure: log.failure };
              log.stage = 'after';
              log.clicked = true;
              try {
                await button.click({ timeout: FIND_MS });
                action = 'clicked';
                const afterEnd = clock() + AFTER_MS;
                // A navigation of the click ends the after window, so the requests of the new document are not
                // `after` groups. A write of that document still belongs to the click (R6.62), so the step waits for
                // its load, at most to the end of the after window, before it stores the record.
                const loaded = page.waitForEvent('load', { timeout: AFTER_MS }).catch(() => {});
                if (await Promise.race([sleep(AFTER_MS).then(() => false), ended.then(() => true)])) await Promise.race([loaded, sleep(afterEnd - clock())]);
              } catch {
                action = 'failed';
                failConsent(log, 'The click on the cookieBar.accept button failed.');
              } finally { onNavigation = null; log.stage = 'closed'; }
            }
          }
          return { record: consentRecord(log, { waitMs, sweep, cookies: list, action }), failure: log.failure };
        })()]);
      } finally { clearTimeout(timer); log.stage = 'closed'; }
    },
  };
}
