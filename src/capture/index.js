import { settlePage, countUnloadedLazyImages, countSelectorMatches, readMaskCover, afterSweepError } from './settle.js';
import { masksCoveringTarget } from './mask-cover.js';
import { hideStyle } from './hide.js';
import { captureWarnings, warningFields, withWarning } from '../report/warnings.js';
import { captureScopedScreenshot } from './scope.js';
import { captureRecipe, settleRecipe } from '../config/settings.js';
import { runBehavior, loadBehaviorSource, BEHAVIOR_VERSION } from '../behavior/index.js';
import { gzipSync } from 'node:zlib';
import { extractContentSnapshot, scopeElements } from '../content/extract.js';
import { contentSettings, layoutSettings } from '../config/settings.js';
import { extractLayoutSnapshot } from '../layout/extract.js';
import { partsForSide } from '../layout/declaration.js';
import { LAYOUT_VERSION } from '../layout/record.js';
import { MAX_LAYOUT_BYTES } from '../layout/snapshot.js';
import { createHash, randomUUID } from 'node:crypto';
import { responseSettings } from '../config/settings.js';
import { storeResponse } from '../artifacts/response.js';
import { mkdir, writeFile, rename, readFile, access, unlink } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { ensureDefaultRunsIgnore } from '../config/store.js';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readComponents } from '../styleguide/index.js';
import { loadConfig, normalizeConfig, captureSettings, settingsHash } from '../config/index.js';
import { splitSiteFiles, runSiteFiles } from '../site-files/capture.js';
import { recordSelection, cellSelected, withoutSkippedTargets } from './selection.js';
import { isLocalUrl, isOwnOrigin, isAllowedOriginRequest, allowedOriginFailure, allowedOriginStatusFailure, cssImportOf, thirdPartyResponseHeaders, decideRequest, redirectPermitted, redirectLeavesOrigin, originBoundMessage, describeBlockedRequest, blockedRequestMessage, createDroppedLog, droppedFields, edgeStop, userAgentOption, createRunId, assertImageBounds, targetPath, ddevMatchesOrigin, ddevStatusProblem, captureChromiumArgs, CAPTURE_GLOBALS_SCRIPT } from './helpers.js';
import { startDeadProxy } from '../design/claude-design.js';
import { planPackRun } from '../packs/select.js';
import { createCellTimer, elapsedMs } from './timings.js';
import { createProgressWriter, PROGRESS_FILE } from './progress.js';
import { previousMeanMs } from './progress-history.js';
import { runPagePacks } from './packs.js';
import { gitSha } from './git.js';
import { LAYERS, LAYER_KINDS, layerTool } from '../layers/index.js';
import { storeLayer } from '../layers/store.js';
import { watchConsent } from './consent.js';
import { runInteraction } from './interaction.js';
import { skippedRecord } from '../interaction/collect.js';
import { consentPlanProblem } from '../consent/plan.js';
import { watchConsole } from './console.js';
import { watchSecurity } from './security.js';
import { readAria } from './aria.js';
import { createKeepFinder } from './keep-store.js';
import { DEADLINE_CODE, deadlineError, isTransientFailure, markTransient, navigationAbortCode, captureWithRetries, parseRetries } from './retry.js';

const execute = promisify(execFile);
const require = createRequire(import.meta.url);
const BROWSER_SETTINGS = Object.freeze({ name: 'chromium', headless: true, ignoreHTTPSErrors: true, serviceWorkers: 'block', webSockets: 'block' });
// A local DDEV certificate is self-signed, so a local side ignores certificate errors.
// A remote side verifies the certificate: an invalid one is a defect to see, not to skip.
// Only the context option differs. The recorded settings and their hashes stay the same,
// so a remote run stays comparable with a local run: certificate checks do not change pixels.
const ignoreHTTPSErrors = (config, side) => config.sides[side].remote !== true;

async function writeManifest(path, run) {
  const temporary = `${path}.tmp`;
  await writeFile(temporary, `${JSON.stringify(run, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, path);
}

async function projectRoot(directory) {
  let current = directory;
  while (true) {
    try { await access(join(current, '.ddev')); return current; } catch { /* Check the next ancestor. */ }
    const parent = dirname(current);
    if (parent === current) throw new Error('A DDEV origin requires a project with a .ddev directory');
    current = parent;
  }
}

async function playwright() {
  try {
    const module = await import('@playwright/test');
    const path = require.resolve('@playwright/test/package.json');
    const { version } = JSON.parse(await readFile(path, 'utf8'));
    return { chromium: module.chromium, request: module.request, version };
  } catch {
    throw new Error('Install @playwright/test in the test-kit runtime and run npx playwright install chromium');
  }
}

// The provenance of the artifacts of one target. The content settings depend on the target.
function targetProvenance(config, side, target, provenance) {
  const result = { ...provenance };
  if (provenance.content) result.content = { ...provenance.content, settingsHash: settingsHash({ ...contentSettings(config, side, target), browser: BROWSER_SETTINGS }) };
  // R6.14: the layout read binds the settle recipe of the target, like the content snapshot.
  if (provenance.layout) result.layout = { ...provenance.layout, settingsHash: settingsHash({ ...layoutSettings(config, side, target, LAYOUT_VERSION), browser: BROWSER_SETTINGS }) };
  // R6.71, R8.9: the aria record depends on its scope (the body, or the first match of each selector), so a component
  // snapshot never compares with a page snapshot (as for content, R7.9).
  if (provenance.aria) result.aria = { ...provenance.aria, settingsHash: settingsHash({ layer: provenance.aria.settingsHash, scope: target.selector ?? null }) };
  return result;
}

// R6.14: a target without layout parts stores no layout entry, so the artifact does not apply to it.
const applies = (kind, target) => kind !== 'layout' || Boolean(target?.layout);

async function captureOne(browser, config, side, target, viewport, runDir, provenance, behaviorSource, packRun = null, { originBound = false, onStep = null } = {}) {
  const recipe = settleRecipe(config, side, target);
  const identity = { targetId: target.id, viewportId: viewport.id, settleHash: settingsHash(recipe) };
  // R5.6: a captured entry stores its effective recipe, also when it is the default. Its parts hash to `scopeHash` and `settleHash`.
  const stored = () => {
    const effective = captureRecipe(config, side, target);
    return { scopeHash: settingsHash(effective.scope), recipe: effective };
  };
  const remote = config.sides[side].remote === true;
  const allowedUrl = value => remote ? isOwnOrigin(value, config.sides[side].origin) : isLocalUrl(value);
  // R13.13, #436: with --ddev the page must also end on the side origin, so each gate on the page URL checks the origin itself.
  // A page that ends on another origin names it as the failure (DDEV_REDIRECT_LEFT_ORIGIN), unless R3.7 already named a
  // blocked request.
  const onSide = value => {
    if (!allowedUrl(value)) return false;
    if (!originBound || isOwnOrigin(value, config.sides[side].origin)) return true;
    if (!firstBlocked) { try { leftOrigin ??= new URL(value).origin; } catch { leftOrigin ??= 'another origin'; } }
    return false;
  };
  provenance = targetProvenance(config, side, target, provenance);
  let artifacts = {};
  let statusCode;
  let finalPath;
  let unexpectedNavigation = false;
  let context;
  let verifier;
  // R3.13: a context with no cookie of the own side, for the redirect hops that capture follows to an allowed origin.
  let hopContext;
  let blocked = false;
  // The first blocked request, for the error text. Later ones do not replace it.
  let firstBlocked = null;
  // R13.13, #348: the target origin of a top-level redirect that leaves a --ddev origin.
  let leftOrigin = null;
  // R3.8: the requests a remote side aborts and keeps the capture.
  const droppedLog = createDroppedLog();
  // R3.6: the reason a remote edge challenges or limits the capture. It stops the run.
  let edge = null;
  let phase = 'navigation';
  const relativePath = `screenshots/${target.id}/${viewport.id}.png`;
  const file = resolve(runDir, relativePath);
  let timer;
  let expired = false;
  const settleProgress = {};
  // R6.40: the durations of the cell. The timer starts with the navigation step; each return and each failure stores them.
  const cellTimer = createCellTimer(() => performance.now(), onStep);
  const cellStart = performance.now();
  // R6.60: the consent log of the cell. It starts with the navigation.
  let consentWatch = null;
  // R6.62: the exceptions of the consent action hold only for what the click causes: from the click to the end of the
  // consent step, and after a navigation of the click to the end of the cell (the page is then no evidence of the side,
  // and interaction is skipped). Before the click R3.3 and R3.10 apply as always.
  const consentActing = () => Boolean(consentWatch?.log.clicked) && (phase === 'consent' || consentWatch.log.navigated);
  cellTimer.step('navigate');
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => { expired = true; reject(deadlineError()); }, config.screenshot.timeoutMs);
  });
  try {
    return await Promise.race([deadline, (async () => {
    context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height }, deviceScaleFactor: viewport.deviceScaleFactor,
      ignoreHTTPSErrors: ignoreHTTPSErrors(config, side), ...userAgentOption(config.sides[side]), serviceWorkers: BROWSER_SETTINGS.serviceWorkers,
      reducedMotion: config.artifacts.includes('behavior') ? config.behavior.emulate.reducedMotion ?? (recipe.disableMotion ? 'reduce' : 'no-preference') : recipe.disableMotion ? 'reduce' : 'no-preference',
      ...(config.artifacts.includes('behavior') && config.behavior.emulate.colorScheme ? { colorScheme: config.behavior.emulate.colorScheme } : {}),
    });
    // R3.9: a local context ignores certificate errors, so an allowed origin gets a verifying context.
    if (config.sides[side].allowOrigins?.length && ignoreHTTPSErrors(config, side)) verifier = await browser.newContext({ ignoreHTTPSErrors: false });
    // R3.13: the hops of a redirect to an allowed origin go out without the own cookies. A verifying context also checks the certificate.
    if (config.sides[side].allowOrigins?.length) hopContext = verifier ?? await browser.newContext({ ignoreHTTPSErrors: false });
    if (expired) { await context.close(); await verifier?.close().catch(() => {}); await hopContext?.close().catch(() => {}); throw deadlineError(); }
    if (typeof context.routeWebSocket !== 'function') throw new Error('Playwright WebSocket routing is unavailable');
    await context.routeWebSocket('**/*', socket => socket.close());
    // R3.13: WebRTC, WebTransport, WebSocketStream, fetchLater and shared workers do not pass the route. The script removes them from
    // every frame before a page script runs. The proxy of the browser is the guard in a worker, where no init script runs.
    await context.addInitScript(CAPTURE_GLOBALS_SCRIPT);
    const page = await context.newPage();
    context.on('page', extra => {
      // R6.62: a popup of the consent action is closed and recorded. The cell keeps its other artifacts.
      if (consentActing()) {
        consentWatch.popup();
        extra.close().catch(() => {});
        return;
      }
      if ((recipe.reveal?.length || recipe.lazyImages) && phase !== 'behavior') {
        unexpectedNavigation = true;
        extra.close().catch(() => {});
      }
    });
    // R6.65: the console window starts with the navigation of the cell. The listeners exist before the first request.
    const consoleWatch = config.artifacts.includes('console') ? watchConsole(page) : null;
    // R6.68: the `http:` requests of the cell count as mixed content on an https page.
    const securityWatch = config.artifacts.includes('security') ? watchSecurity(page) : null;
    const assets = { requests: 0, failed: 0, httpErrors: 0 };
    page.on('request', request => { if (!request.isNavigationRequest()) assets.requests++; });
    page.on('requestfailed', request => { if (!request.isNavigationRequest()) assets.failed++; });
    page.on('response', response => { if (!response.request().isNavigationRequest() && response.status() >= 400) assets.httpErrors++; });
    if (remote) page.on('response', response => {
      if (edge || !isOwnOrigin(response.url(), config.sides[side].origin)) return;
      let main = false;
      try { main = response.request().isNavigationRequest() && response.frame().parentFrame() === null; } catch { /* A response without a frame is not the page. */ }
      edge = edgeStop({ status: response.status(), headers: response.headers(), main });
    });
    page.setDefaultTimeout(config.screenshot.timeoutMs);
    page.setDefaultNavigationTimeout(config.screenshot.timeoutMs);
    await context.route('**/*', async route => {
      const request = route.request();
      // The handler waits for the network below. The consent state at the start of the request decides it, so a
      // redirect that arrives later is judged as the request was.
      const acting = consentActing();
      // R3.6: after an edge stop the capture sends no further request.
      if (edge) { await route.abort('blockedbyclient'); return; }
      if ((recipe.reveal?.length || recipe.lazyImages) && phase !== 'navigation' && phase !== 'behavior' && !acting
        && request.isNavigationRequest()) {
        // A popup can request its first URL before Playwright creates its frame.
        let topLevel = true;
        try { topLevel = request.frame().parentFrame() === null; } catch { /* Abort a navigation without a frame. */ }
        if (topLevel) {
          unexpectedNavigation = true;
          await route.abort('blockedbyclient');
          return;
        }
      }
      let topLevel = true;
      try { topLevel = !request.isNavigationRequest() ? false : request.frame().parentFrame() === null; } catch { /* A popup requests its first URL before its frame exists. Fail closed. */ }
      const decision = decideRequest(droppedLog, { url: request.url(), method: request.method(), topLevel, navigation: request.isNavigationRequest(), origin: config.sides[side].origin, remote, challenge: config.sides[side].challenge, resourceType: request.resourceType(), allowOrigins: config.sides[side].allowOrigins, thirdParty: config.sides[side].thirdParty });
      if (consentWatch) {
        let ownPage = true;
        try { ownPage = request.frame().page() === page; } catch { ownPage = false; }
        // R6.62: the route still aborts a write and a navigation to another origin of the consent action, so nothing
        // leaves the machine. They fail the consent artifact only, and the cell keeps its other artifacts. A popup of the
        // consent action is closed and recorded.
        if (acting && !ownPage) { consentWatch.popup(); await route.abort('blockedbyclient'); return; }
        if (acting && topLevel && request.isNavigationRequest()) consentWatch.navigation();
        const leaves = originBound && topLevel && request.isNavigationRequest() && !isOwnOrigin(request.url(), config.sides[side].origin);
        if (acting && (decision === 'block' || (decision === 'allow' && leaves))) {
          consentWatch.fail(!['GET', 'HEAD'].includes(request.method()) ? 'The consent action sends a request that writes data.' : 'The consent action navigates to another origin.');
          await route.abort('blockedbyclient');
          return;
        }
        // R6.61: the navigation of the page is not a request of the window.
        if (!(topLevel && request.isNavigationRequest()) && decision !== 'block')
          consentWatch.request({ url: request.url(), resourceType: request.resourceType(),
            outcome: decision === 'drop' ? 'dropped' : isAllowedOriginRequest({ url: request.url(), resourceType: request.resourceType(), allowOrigins: config.sides[side].allowOrigins }) ? 'allowed' : 'loaded' });
      }
      // R13.13, #436: on a --ddev side a top-level navigation must stay on the side origin, also when it is not an HTTP
      // redirect (a meta refresh, `location.replace`, a `target=_top` link). Only a navigation that the policy allows gets
      // this code; a refused one keeps the R3.7 code.
      if (decision === 'allow' && originBound && topLevel && request.isNavigationRequest() && !isOwnOrigin(request.url(), config.sides[side].origin)) {
        blocked = true;
        if (!firstBlocked) leftOrigin ??= new URL(request.url()).origin;
        await route.abort('blockedbyclient');
        return;
      }
      if (decision !== 'allow') {
        if (decision === 'block') {
          blocked = true;
          firstBlocked ??= describeBlockedRequest({ url: request.url(), method: request.method(), resourceType: request.resourceType(), topLevel, navigation: request.isNavigationRequest() });
        }
        await route.abort('blockedbyclient');
      } else {
        // Fetch one response without following redirects. Check Location before
        // the browser can issue a request to its destination.
        // `current` is the URL of the last hop that capture fetched in Node (R3.13), so a failure names that hop.
        let current = request.url();
        try {
          // R3.9: a local context ignores certificate errors. A request to an allowed origin goes through
          // a context that verifies them, so a bad certificate of a third party fails the request.
          const viaVerifier = verifier && isAllowedOriginRequest({ url: request.url(), resourceType: request.resourceType(), allowOrigins: config.sides[side].allowOrigins });
          const response = viaVerifier
            ? await verifier.request.fetch(request.url(), { method: request.method(), headers: request.headers(), maxRedirects: 0, timeout: config.screenshot.timeoutMs })
            : await route.fetch({ maxRedirects: 0, timeout: config.screenshot.timeoutMs });
          const location = response.headers().location;
          // R3.5: a redirect of an allowed write could repeat it on another path, so it fails the capture.
          const write = !['GET', 'HEAD'].includes(request.method());
          // R3.9: a subresource may also redirect to an allowed origin, for its own resource type.
          // A redirect from an allowed origin may lead only to an allowed origin.
          const permitted = href => redirectPermitted({ from: request.url(), to: href, ownTarget: allowedUrl(href), navigation: request.isNavigationRequest(), resourceType: request.resourceType(), allowOrigins: config.sides[side].allowOrigins });
          const redirect = response.status() >= 300 && response.status() < 400;
          const refused = redirect && (write || (location && !permitted(new URL(location, request.url()).href)));
          // R13.13, #348: on a --ddev side a top-level redirect must stay on the side origin, also when the port alone
          // differs. Only a redirect that R3.10 permits gets this code; a refused one keeps the R3.7 code.
          const left = originBound && topLevel && location && redirect && !refused
            ? redirectLeavesOrigin({ from: request.url(), location, origin: config.sides[side].origin }) : null;
          if ((left || refused) && acting && topLevel && request.isNavigationRequest()) {
            // R6.62: a redirect of the click navigation that leaves the side fails consent only, with the reason.
            consentWatch.fail(write ? 'The consent action sends a request that writes data.' : 'The consent action navigates to another origin.');
            await route.abort('blockedbyclient');
          } else if (left) {
            blocked = true;
            // The first blocked request names the failure (R3.7).
            if (!firstBlocked) leftOrigin ??= left;
            await route.abort('blockedbyclient');
          } else if (refused) {
            blocked = true;
            let target = request.url();
            try { if (location) target = new URL(location, request.url()).href; } catch { /* Keep the request URL. */ }
            firstBlocked ??= describeBlockedRequest({ url: target, method: request.method(), resourceType: request.resourceType(), topLevel, navigation: request.isNavigationRequest(), redirect: true });
            await route.abort('blockedbyclient');
          } else {
            // R3.13: the browser follows a redirect itself, and only the own hosts that a redirect may reach skip the closing
            // proxy. An `allowOrigins` origin is not one of them (Codex review of #510). So capture looks ahead: for a
            // subresource on a side with `allowOrigins` it follows the chain in Node, one hop at a time: at most 20 hops in all
            // (the limit of Chromium) and at most 5 of them on allowed origins. Each hop passes
            // `redirectPermitted`. A chain that stays on the own side goes back to the browser unchanged, so a relative URL in
            // its answer keeps its base. A chain that reaches an allowed origin continues there with the checks of R3.9 (a
            // verifying context, the HTTP status), and the browser gets the final answer. A hop to an allowed origin carries
            // no cookie of the own side: it goes out through `hopContext` with a minimal set of headers and the own origin
            // as Referer, as a browser sends it to a third party. A navigation never reaches an allowed origin (R3.9), so
            // the browser follows its redirect.
            let final = response;
            let from = request.url();
            let crossed = false;
            const original = request.headers();
            const hopHeaders = {
              ...Object.fromEntries(['accept', 'accept-language', 'user-agent'].filter(name => original[name]).map(name => [name, original[name]])),
              referer: `${new URL(config.sides[side].origin).origin}/`,
            };
            // The look-ahead runs only on a side with `allowOrigins`. Elsewhere no redirect can reach an allowed origin, and
            // the browser alone requests the own hops, as before R3.13.
            const lookAhead = !request.isNavigationRequest() && config.sides[side].allowOrigins?.length > 0;
            for (let hop = 0, crossedHops = 0; lookAhead && final.status() >= 300 && final.status() < 400 && final.headers().location; hop++) {
              const next = new URL(final.headers().location, from).href;
              const own = !crossed && allowedUrl(next);
              if (!redirectPermitted({ from, to: next, ownTarget: own, navigation: false, resourceType: request.resourceType(), allowOrigins: config.sides[side].allowOrigins })) {
                const error = new Error('redirect refused');
                error.refusedTarget = next;
                throw error;
              }
              // Chromium follows at most 20 redirects, so an own chain that is longer never reaches an allowed origin in
              // the browser either. It goes back to the browser, which stops it itself.
              if (own && hop === 20) break;
              if (!own && (crossedHops === 5 || hop >= 20)) {
                const error = new Error('too many redirects');
                error.refusedTarget = next;
                error.failure = 'too many redirects';
                throw error;
              }
              current = next;
              if (!crossed && allowedUrl(next)) {
                final = await route.fetch({ url: next, maxRedirects: 0, timeout: config.screenshot.timeoutMs });
              } else {
                crossed = true;
                crossedHops += 1;
                final = await hopContext.request.fetch(next, { method: request.method(), headers: hopHeaders, maxRedirects: 0, timeout: config.screenshot.timeoutMs });
              }
              from = next;
            }
            // A chain that stays on the own side goes back to the browser as it came.
            if (!crossed) { final = response; from = request.url(); }
            // R3.9: an HTTP error answer of an allowed origin fails the capture, so a missing font does not pass in silence.
            const httpFailure = allowedOriginStatusFailure({ url: from, method: request.method(), resourceType: request.resourceType(), allowOrigins: config.sides[side].allowOrigins, status: final.status() });
            // R3.13: the browser request belongs to the own side. A stylesheet imports the final URL, so the browser asks the
            // allowed origin for it again through the route and resolves its references against it. A font gets the final
            // body without the headers that would act on the own side (a cookie, Clear-Site-Data).
            if (httpFailure) { blocked = true; firstBlocked ??= httpFailure; await route.abort('blockedbyclient'); }
            else if (crossed && request.resourceType() === 'stylesheet') await route.fulfill({ status: 200, contentType: 'text/css', body: cssImportOf(from) });
            else if (crossed) await route.fulfill({ response: final, headers: thirdPartyResponseHeaders(final.headers()) });
            else await route.fulfill({ response: final });
          }
        } catch (error) {
          if (error?.refusedTarget) {
            blocked = true;
            firstBlocked ??= describeBlockedRequest({ url: error.refusedTarget, method: request.method(), resourceType: request.resourceType(), topLevel, navigation: request.isNavigationRequest(), redirect: true, failure: error.failure ?? null });
            await route.abort('blockedbyclient').catch(() => {});
            return;
          }
          // R3.9: any failed fetch of an allowed origin fails the capture, so no page renders in silence without its font.
          const failed = allowedOriginFailure({ url: current, method: request.method(), resourceType: request.resourceType(), allowOrigins: config.sides[side].allowOrigins, error });
          if (failed) { blocked = true; firstBlocked ??= failed; }
          // R5.14: a failed fetch of the page itself reaches Chromium as a named network error, so the retry check can tell a reset from other faults.
          await route.abort(request.isNavigationRequest() ? navigationAbortCode(error) : 'failed').catch(() => {});
        }
      }
    });
    const url = new URL(targetPath(target, side), config.sides[side].origin);
    if (!allowedUrl(url.href)) throw new Error('Nonlocal navigation');
    if (config.artifacts.includes('consent')) {
      consentWatch = watchConsent({ config, side, startedAt: performance.now() });
      page.once('load', () => consentWatch.loaded(context));
    }
    const response = await page.goto(url.href, { waitUntil: 'load' });
    if (!response) throw new Error('No HTTP navigation response');
    statusCode = response.status();
    finalPath = new URL(response.url()).pathname;
    if (remote) edge ??= edgeStop({ status: statusCode, headers: response.headers(), main: true });
    if (edge) throw new Error('Remote edge stop');
    // R13.13, #436: the browser follows the later hops of a redirect chain outside the route (#511). With --ddev, a page
    // that ends on another origin fails here, before any artifact of it is stored.
    if (originBound && !onSide(response.url())) throw new Error('Nonlocal navigation');
    artifacts = await storeResponse({ response, origin: config.sides[side].origin, requested: config.artifacts, runDir, targetId: target.id, viewportId: viewport.id, provenance, assets, active: () => !expired, artifacts, onStep: kind => cellTimer.step(kind) });
    if (!config.artifacts.includes('screenshot') && !config.artifacts.includes('content') && !config.artifacts.includes('behavior') && !(config.artifacts.includes('layout') && target.layout) && !packRun?.ids.length
      && !LAYER_KINDS.some(kind => config.artifacts.includes(kind))) {
      if (edge || blocked || unexpectedNavigation || !onSide(page.url())) throw new Error('Nonlocal navigation');
      return { ...identity, state: 'captured', statusCode, finalPath, ...stored(), artifacts, ...droppedFields(droppedLog), timings: cellTimer.timings() };
    }
    phase = 'settlement';
    cellTimer.step('settle');
    await settlePage({ page, recipe, active: () => !expired && !edge && !blocked && !unexpectedNavigation, progress: settleProgress });
    if (edge || blocked || unexpectedNavigation || !onSide(page.url())) throw new Error('Nonlocal navigation');
    if (config.artifacts.includes('content')) {
      phase = 'content';
      cellTimer.step('content');
      const index = { kind: 'content', ...provenance.content };
      let contentFile;
      let bodyFile;
      try {
        // #442: a selector target stores the content of the first match of each selector (R5.17). The body joins their outerHTML.
        const roots = target.selector ? await scopeElements(page, target.selector) : null;
        const snapshot = await extractContentSnapshot(page, roots);
        const body = await page.evaluate(roots => {
          const html = roots === null ? document.documentElement.outerHTML : roots.map(node => node.outerHTML).join('\n');
          if (html.length > 2 * 1024 * 1024) throw new Error('DOM body exceeds its limit.');
          return html;
        }, roots);
        const bodyBytes = Buffer.from(body);
        if (bodyBytes.length > 2 * 1024 * 1024) throw new Error('DOM body exceeds its limit.');
        const bytes = Buffer.from(JSON.stringify(snapshot));
        if (bytes.length > 2 * 1024 * 1024 || expired || blocked || unexpectedNavigation || !onSide(page.url())) throw new Error('Content capture is unavailable.');
        const path = `content/${target.id}/${viewport.id}.json.gz`;
        contentFile = join(runDir, path);
        const bodyPath = `content/${target.id}/${viewport.id}.body.html.gz`;
        bodyFile = join(runDir, bodyPath);
        await mkdir(dirname(join(runDir, path)), { recursive: true });
        if (expired || blocked || unexpectedNavigation) throw new Error('Content capture is unavailable.');
        const compressed = gzipSync(bytes);
        await writeFile(contentFile, compressed, { mode: 0o600 });
        await writeFile(bodyFile, gzipSync(bodyBytes), { mode: 0o600 });
        if (expired || blocked || unexpectedNavigation || !onSide(page.url())) throw new Error('Content capture is unavailable.');
        artifacts.content = { ...index, state: 'captured', path, bodyPath, bodyBytes: bodyBytes.length, bytes: compressed.length }; 
      } catch {
        if (contentFile) await unlink(contentFile).catch(() => {});
        if (bodyFile) await unlink(bodyFile).catch(() => {});
        artifacts.content = { ...index, state: 'failed', error: { code: 'CONTENT_CAPTURE_FAILED', message: target.selector ? 'Component content is unavailable: a selector matches no element, or the content exceeds its limit.' : 'Content snapshot is unavailable or exceeds its limit.' } };
      }
    }
    // R13.51: the selected page packs run on this page. With a screenshot they run after it, so they cannot change its pixels.
    const runPackStep = async () => {
      if (!packRun?.ids.length) return;
      phase = 'packs';
      cellTimer.step('packs');
      Object.assign(artifacts, await runPagePacks({ page, ids: packRun.ids, runDir, targetId: target.id, viewportId: viewport.id,
        timeoutMs: config.screenshot.timeoutMs, settingsHash: packRun.settingsHash, browserVersion: packRun.browserVersion }));
      if (expired || edge || blocked || unexpectedNavigation || !onSide(page.url())) throw new Error('Nonlocal navigation');
    };
    // R6.14: the layout read runs after the screenshot, so its probe element cannot change the pixels.
    const captureLayout = async () => {
      if (!config.artifacts.includes('layout') || !target.layout) return;
      phase = 'layout';
      cellTimer.step('layout');
      const index = { kind: 'layout', ...provenance.layout };
      const path = `layout/${target.id}/${viewport.id}.json`;
      let layoutFile;
      try {
        const bytes = Buffer.from(JSON.stringify(await extractLayoutSnapshot(page, partsForSide(target.layout, side))));
        if (bytes.length > MAX_LAYOUT_BYTES || expired || blocked || unexpectedNavigation || !onSide(page.url())) throw new Error('Layout capture is unavailable.');
        layoutFile = join(runDir, path);
        await mkdir(dirname(layoutFile), { recursive: true });
        await writeFile(layoutFile, bytes, { mode: 0o600 });
        artifacts.layout = { ...index, state: 'captured', path, bytes: bytes.length, sha256: 'sha256:' + createHash('sha256').update(bytes).digest('hex') };
      } catch (error) {
        if (layoutFile) await unlink(layoutFile).catch(() => {});
        artifacts.layout = { ...index, state: 'failed', error: { code: 'LAYOUT_CAPTURE_FAILED', message: error?.code === 'LAYOUT_SELECTOR_INVALID' ? error.message : 'Layout record is unavailable or exceeds its limit.' } };
      }
    };
    // Section 6, "New layers": the read-only steps of the 1.9 capture artifacts run after the screenshot, so they cannot
    // change its pixels. The console window ends with the last read-only step (R6.65).
    const valid = () => !expired && !edge && !blocked && !unexpectedNavigation && onSide(page.url());
    const captureLayers = async () => {
      if (config.artifacts.includes('aria')) {
        phase = 'aria';
        artifacts.aria = await storeLayer({ kind: 'aria', provenance: provenance.aria, runDir, targetId: target.id, viewportId: viewport.id, valid, read: () => readAria(page, target, () => config.screenshot.timeoutMs - (performance.now() - cellStart)) });
      }
      if (securityWatch) {
        phase = 'security';
        artifacts.security = await storeLayer({ kind: 'security', provenance: provenance.security, runDir, targetId: target.id, viewportId: viewport.id, valid, read: () => securityWatch.read({ context, response }) });
      }
      if (consoleWatch) {
        phase = 'console';
        artifacts.console = await storeLayer({ kind: 'console', provenance: provenance.console, runDir, targetId: target.id, viewportId: viewport.id, valid, read: () => consoleWatch.stop() });
      }
    };
    // R6.62: the consent action changes the page, so it runs after every read-only step. Its time does not count as an
    // R6.40 step of its own.
    const captureConsent = async () => {
      if (!consentWatch) return;
      phase = 'consent';
      try {
        // R6.62: a navigation to another origin that the route aborted leaves an error document. That is the failure of the
        // consent action itself, so its record and its reason are stored; the cell keeps its other artifacts.
        const consentValid = () => !expired && !edge && !blocked && !unexpectedNavigation && (consentWatch.log.failure !== null || onSide(page.url()));
        artifacts.consent = await storeLayer({ kind: 'consent', provenance: provenance.consent, runDir, targetId: target.id, viewportId: viewport.id, valid: consentValid, failing: true,
          read: () => consentWatch.act({ page, left: () => config.screenshot.timeoutMs - (performance.now() - cellStart), sweep: Boolean(recipe.lazyImages) }) });
      } finally { consentWatch.dispose(); }
    };
    // R6.62: a write or a navigation to another origin of the click can reach the route after the record was stored,
    // for example from the document that the click loaded. The route aborted it. At the end of the cell its reason
    // still fails the consent artifact; the sidecar stays.
    const settleConsent = () => {
      const failure = consentWatch?.log.failure;
      if (artifacts.consent?.state === 'captured' && failure)
        artifacts.consent = { ...artifacts.consent, state: 'failed', error: { code: 'CONSENT_CAPTURE_FAILED', message: String(failure).slice(0, 300) } };
    };
    // R6.74: the probes change focus and the viewport, so they run last, after the consent action.
    const captureInteraction = async () => {
      if (!config.artifacts.includes('interaction')) return;
      phase = 'interaction';
      // R6.62: after a navigation of the consent action the probes would read another document.
      // A navigation to another origin that the route aborted also commits a document (an error page): `navigated`.
      const skip = Boolean(consentWatch?.log.navigated);
      const read = skip
        ? async () => ({ record: skippedRecord('the consent action navigated'), failure: null })
        : () => runInteraction({ page, viewport, left: () => config.screenshot.timeoutMs - (performance.now() - cellStart) });
      // A skipped record reads nothing of the page, so an error document left by the consent action does not fail it.
      const skipValid = () => !expired && !edge && !blocked && !unexpectedNavigation;
      artifacts.interaction = await storeLayer({ kind: 'interaction', provenance: provenance.interaction, runDir, targetId: target.id, viewportId: viewport.id, valid: skip ? skipValid : valid, failing: true, read });
    };
    const captureBehavior = async () => {
      if (!config.artifacts.includes('behavior')) return;
      phase = 'behavior';
      cellTimer.step('behavior');
      const relativeDir = `behavior/${target.id}/${viewport.id}`;
      try {
        const result = await runBehavior({ page, ...behaviorSource, projectName: config.behavior.projects[viewport.id] ?? viewport.id,
          emulate: { reducedMotion: config.behavior.emulate.reducedMotion ?? (recipe.disableMotion ? 'reduce' : 'no-preference'), ...config.behavior.emulate },
          artifactDir: join(runDir, relativeDir), relativeDir, timeoutMs: config.behavior.timeoutMs, maxInstances: config.behavior.maxInstances, trace: config.behavior.trace });
        const bytes = Buffer.byteLength(JSON.stringify(result));
        if (bytes > 2 * 1024 * 1024) throw new Error('Behavior result exceeds its limit.');
        // R13.13, #436: with --ddev a behavior that ends on another origin is not evidence of the side.
        const away = originBound && !isOwnOrigin(page.url(), config.sides[side].origin);
        const complete = result.state === 'complete' && !blocked && !away;
        artifacts.behavior = { kind: 'behavior', tool: result.tool, version: result.version, settingsHash: result.settingsHash,
          browserVersion: provenance.behavior.browserVersion, state: complete ? 'captured' : 'failed', path: `${relativeDir}/results.json`, bytes,
          ...(complete ? {} : { error: { code: 'BEHAVIOR_INCOMPLETE', message: blocked ? 'A behavior request leaves the local environment or submits data.' : away ? 'A behavior step leaves the DDEV origin.' : 'Behavior steps are failed, skipped, or incompatible.' } }) };
      } catch { artifacts.behavior = { kind: 'behavior', ...provenance.behavior, state: 'failed', error: { code: 'BEHAVIOR_CAPTURE_FAILED', message: 'Behavior evidence is unavailable or exceeds its limit.' } }; }
    };
    if (!config.artifacts.includes('screenshot')) {
      if (edge || blocked || expired || !onSide(page.url())) throw new Error('Capture is unavailable.');
      await captureLayout();
      await runPackStep();
      await captureLayers();
      await captureConsent();
      // R3.3, R3.10: with consent, a refused request outside the click (the wait for the window end) still fails the cell.
      if (consentWatch && (edge || blocked || unexpectedNavigation)) throw new Error('Nonlocal navigation');
      await captureInteraction();
      // R3.3, R3.10: with interaction, a request that a probe makes the route refuse fails the cell.
      if (config.artifacts.includes('interaction') && (edge || blocked || unexpectedNavigation)) throw new Error('Nonlocal navigation');
      await captureBehavior();
      if (edge) throw new Error('Remote edge stop');
      settleConsent();
      return { ...identity, state: 'captured', statusCode, finalPath, ...stored(), artifacts, ...droppedFields(droppedLog), timings: cellTimer.timings() };
    }
    phase = 'screenshot';
    cellTimer.step('screenshot');
    // R5.11: a target without the lazy-image sweep may hold images that never loaded. Read the count; it is no hash input.
    // A selector target counts only the images inside the selected elements.
    // R5.17: a scope selector with more than one match warns. Capture takes the first match. The count is no hash input.
    // R5.18: masks that cover at least 95 % of the captured area warn. The read changes nothing and is no hash input.
    const cover = await readMaskCover(page, { selector: target.selector, masks: recipe.masks, fullPage: config.screenshot.fullPage });
    const warnings = captureWarnings({ lazyImages: recipe.lazyImages, unloaded: await countUnloadedLazyImages(page, target.selector),
      matches: await countSelectorMatches(page, target.selector), covering: cover ? masksCoveringTarget(cover.masks, cover.area) : 0 });
    let locator;
    let size;
    if (target.selector && !Array.isArray(target.selector) && target.box !== 'content') {
      locator = page.locator(target.selector).first();
      await locator.waitFor({ state: 'visible' });
      size = await locator.boundingBox();
      if (!size) throw new Error('Selector has no visible area');
    } else if (!target.selector) {
      size = config.screenshot.fullPage ? await page.evaluate(() => ({
        width: Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth ?? 0, innerWidth),
        height: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0, innerHeight),
      })) : { width: viewport.width, height: viewport.height };
    }
    if (size) assertImageBounds(size.width, size.height, viewport.deviceScaleFactor);
    await mkdir(dirname(file), { recursive: true });
    const options = { path: file, type: 'png', timeout: config.screenshot.timeoutMs,
      animations: recipe.disableMotion ? 'disabled' : 'allow', mask: recipe.masks.map(selector => page.locator(selector)),
      // R5.21: the screenshot hides the matches of `hide`. Playwright applies the style for the screenshot only.
      ...(recipe.hide?.length ? { style: hideStyle(recipe.hide) } : {}) };
    const bytes = target.selector && !locator
      ? (await captureScopedScreenshot({ page, selector: target.selector, box: target.box ?? 'border', options })).bytes
      : locator ? await locator.screenshot(options) : await page.screenshot({ ...options, fullPage: config.screenshot.fullPage });
    // Verify actual PNG dimensions as well as the pre-capture estimate.
    if (bytes.length < 24 || bytes.toString('hex', 0, 8) !== '89504e470d0a1a0a') throw new Error('Invalid screenshot PNG');
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    assertImageBounds(width, height);
    if (edge || blocked || unexpectedNavigation || !onSide(page.url())) throw new Error('Nonlocal navigation');
    const final = new URL(page.url());
    await captureLayout();
    await runPackStep();
    await captureLayers();
    await captureConsent();
    // R3.3, R3.10: with consent, a refused request outside the click (the wait for the window end) still fails the cell.
    if (consentWatch && (edge || blocked || unexpectedNavigation)) throw new Error('Nonlocal navigation');
    await captureInteraction();
    // R3.3, R3.10: with interaction, a request that a probe makes the route refuse fails the cell.
    if (config.artifacts.includes('interaction') && (edge || blocked || unexpectedNavigation)) throw new Error('Nonlocal navigation');
    await captureBehavior();
    // R3.6: a behavior step can also meet the edge.
    if (edge) throw new Error('Remote edge stop');
    settleConsent();
    return { ...identity, state: 'captured', path: relativePath, statusCode: response.status(), finalPath: final.pathname,
      width, height, deviceScaleFactor: viewport.deviceScaleFactor, ...stored(), artifacts, ...droppedFields(droppedLog), ...warningFields(warnings), timings: cellTimer.timings() };
    })()]);
  } catch (caught) {
    // R5.15: the capture deadline and the page timeout are one value, so the deadline usually ends a hidden afterSweep wait.
    // The failure still names the selector, and it is not transient.
    const error = caught?.code === DEADLINE_CODE && phase === 'settlement' && settleProgress.afterSweep !== undefined ? afterSweepError(settleProgress.afterSweep) : caught;
    if (context) await context.close().catch(() => {});
    if (verifier) await verifier.close().catch(() => {});
    if (hopContext && hopContext !== verifier) await hopContext.close().catch(() => {});
    await unlink(file).catch(() => {});
    // R5.14: the verdict on the real error, before the message is generalized. The mark stays out of run.json.
    const transient = isTransientFailure({ error, edge, blocked, unexpectedNavigation, phase, statusCode });
    return markTransient({ ...identity, state: 'failed', artifacts, statusCode, finalPath, ...droppedFields(droppedLog), timings: cellTimer.timings(), error: edge ? { code: 'REMOTE_EDGE_STOP', message: `The remote edge challenges or limits the capture (${edge}). The run stops.` } : leftOrigin ? { code: 'DDEV_REDIRECT_LEFT_ORIGIN', message: originBoundMessage(leftOrigin) } : { code: unexpectedNavigation ? 'SETTLEMENT_NAVIGATION_REQUIRED' : blocked ? 'LOCAL_NAVIGATION_REQUIRED' : `CAPTURE_${phase.toUpperCase()}_FAILED`,
      message: unexpectedNavigation ? 'A settlement action requests another page. Capture keeps one navigation.' : blocked ? blockedRequestMessage(firstBlocked) : ['PIN_NO_MATCH', 'AFTER_SWEEP_NOT_VISIBLE', 'LAZY_PAGE_GROWS'].includes(error?.code) ? error.message : `The ${phase} step fails. Check the local page and capture recipe.` } }, transient);
  } finally { clearTimeout(timer); if (context) await context.close().catch(() => {}); if (verifier) await verifier.close().catch(() => {}); if (hopContext && hopContext !== verifier) await hopContext.close().catch(() => {}); }
}

// R13.3: one GET to the side origin for the component list. Same certificate policy as the capture contexts.
async function readStyleguideTargets(tool, config, side) {
  const source = config.targetSource;
  if (source.side !== side) throw new Error(`targetSource reads the styleguide of side ${source.side}. Capture that side.`);
  const origin = config.sides[side].origin;
  const context = await tool.request.newContext({ baseURL: origin, ignoreHTTPSErrors: true });
  try {
    const { targets, noFixture } = await readComponents({ origin, mount: source.mount, include: source.include, variants: source.variants === true, pages: source.pages === true, get: async url => {
      const response = await context.get(url, { headers: { accept: 'application/json' }, timeout: 30000, maxRedirects: 0 });
      return { status: response.status(), body: (await response.body()).toString('utf8') };
    } });
    // The stored settings read as a plain target list, so every reader of a run keeps working.
    // The source and what it found go in the run manifest, next to the settings.
    const { targetSource, ...rest } = config;
    return { config: { ...rest, targets }, found: { ...source, resolved: targets.length, ...(noFixture.length ? { noFixture } : {}) } };
  } finally { await context.dispose().catch(() => {}); }
}

export async function capture({ configPath, side, label = '', runsRoot, artifacts: requested, targets: selectedTargets, viewports: selectedViewports, packs: runPacks = false, retries: retryInput, keepExisting = false, baseDir, originBound = false, command = 'capture', onStarted = null }, dependencies = {}) {
  // R5.14: the retry bound is checked before anything starts.
  const retries = parseRetries(retryInput);
  // R6.40: the run duration counts from the start of the capture to the last write of run.json.
  const clock = dependencies.clock ?? (() => performance.now());
  const started = clock();
  const loaded = await loadConfig(configPath, { baseDir });
  let config = requested ? normalizeConfig({ ...loaded.config, artifacts: requested }) : loaded.config;
  // R11.50: `site-files` is an artifact of the run. The cells see the other artifacts only.
  const siteFiles = splitSiteFiles(config); config = siteFiles.config;
  if (!Object.hasOwn(config.sides, side)) throw new Error(`Unknown side: ${side}`);
  if (config.sides[side].kind === 'design') throw new Error(`Side ${side} is a design side. Use import, not capture.`);
  // R3.13: the switches are checked before any run directory or browser exists, so a refused origin names its cause.
  captureChromiumArgs(1, config.sides[side]);
  // R5.13: keep-existing needs a remote side. The command fails before any run directory or browser exists.
  if (keepExisting && config.sides[side].remote !== true) throw new Error('--keep-existing needs a side with remote: true. A local side captures fresh every time.');
  // R13.51: --packs needs a packs key. Without the flag nothing here runs (R5.1).
  const packPlan = runPacks ? planPackRun(config.packs, { remote: config.sides[side].remote === true }) : null;
  // R4.5: the selection is checked against the full lists before any run directory or browser exists.
  // With targetSource the target list is unknown until the catalogue is read, so the check runs after that read.
  const fromCatalogue = Boolean(config.targetSource);
  // R6.60: the thirdParty rule of the consent artifact does not depend on the targets, so it fails before the browser starts.
  const consentSideProblem = consentPlanProblem(config, side, []);
  if (consentSideProblem) throw new Error(consentSideProblem);
  let selection = fromCatalogue ? null : withoutSkippedTargets(config, side, recordSelection(config, { targets: selectedTargets, viewports: selectedViewports }));
  if (typeof label !== 'string' || label.length > 200 || /[\x00-\x1f\x7f]/.test(label)) throw new Error('Run label must be bounded text');
  const behaviorSource = config.artifacts.includes('behavior') ? await loadBehaviorSource({ projectRoot: loaded.configDir, directory: config.behavior.source, lockfile: config.behavior.lockfile, enabled: config.behavior.enabled }) : null;
  // Verify DDEV before Playwright loads, so a stopped project starts no browser.
  if (new URL(config.sides[side].origin).hostname.endsWith('.ddev.site')) {
    const cwd = await projectRoot(loaded.configDir);
    let description;
    try {
      const { stdout } = await execute('ddev', ['describe', '--json-output'], { cwd, timeout: 30000 });
      description = JSON.parse(stdout);
    } catch { throw new Error('Cannot verify the DDEV project for the configured origin'); }
    if (!ddevMatchesOrigin(description, config.sides[side].origin)) throw new Error('The nearest DDEV checkout does not serve the configured origin');
    // Stop before the first page when DDEV is stopped. This sits outside the describe try/catch.
    const stopped = ddevStatusProblem(description);
    if (stopped) throw new Error(stopped);
    try { await execute('ddev', ['mutagen', 'sync'], { cwd, timeout: 60000 }); }
    catch { throw new Error('ddev mutagen sync fails. Fix DDEV synchronization before capture.'); }
  }
  const tool = await (dependencies.playwright ?? playwright)();
  // The catalogue is read before any run directory exists, so a bad catalogue leaves no partial run.
  let found;
  if (config.targetSource) ({ config, found } = await readStyleguideTargets(tool, config, side));
  if (fromCatalogue) selection = withoutSkippedTargets(config, side, recordSelection(config, { targets: selectedTargets, viewports: selectedViewports }));
  // R6.60, R6.61: a consent run needs dropped third-party requests and no reveal step. It fails before any run directory exists.
  const consentProblem = consentPlanProblem(config, side, config.targets.filter(target => !selection?.targets || selection.targets.includes(target.id)));
  if (consentProblem) throw new Error(consentProblem);
  const at = new Date();
  const id = createRunId(at, process.pid, await gitSha(loaded.configDir));
  const root = runsRoot ? resolve(loaded.configDir, runsRoot) : loaded.runsRoot;
  const runDir = join(root, id);
  await mkdir(root, { recursive: true });
  await ensureDefaultRunsIgnore(loaded.configDir, root);
  await mkdir(runDir);
  const manifestPath = join(runDir, 'run.json');
  const effectiveSettings = { ...captureSettings(config, side), browser: BROWSER_SETTINGS, ...(behaviorSource ? { behavior: { ...config.behavior, fingerprint: behaviorSource.fingerprint } } : {}) };
  const hash = settingsHash(effectiveSettings);
  const run = { schemaVersion: 2, id, side, label, at: at.toISOString(), state: 'partial', settings: config, ...(found ? { targetSource: found } : {}),
    captureSettings: effectiveSettings, settingsHash: hash, ...(selection ? { selection } : {}), tools: [{ name: 'playwright', version: tool.version, settingsHash: hash }], captures: [] };
  await writeManifest(manifestPath, run);
  // R6.44: the progress file of the run. It is written by default and never changes the capture or its result.
  const progress = createProgressWriter({ runId: id, command, side, total: config.targets.reduce((sum, target) => sum + config.viewports.filter(viewport => cellSelected(selection, target.id, viewport.id)).length, 0),
    previousMeanMs: await previousMeanMs(root, { side, settingsHash: hash, excludeId: id }).catch(() => null),
    write: async (text) => { const temp = join(runDir, `.progress-${randomUUID()}.tmp`); try { await writeFile(temp, text); await rename(temp, join(runDir, PROGRESS_FILE)); } catch (error) { await unlink(temp).catch(() => {}); throw error; } },
    warn: dependencies.warn ?? (line => process.stderr.write(`${line}\n`)), ...(dependencies.progressClock ?? {}) });
  const firstWrite = progress.start();
  // R10.24: the caller refreshes the store viewer once, so its index lists the running run. It never fails the capture.
  if (onStarted) { await firstWrite; await onStarted(id); }
  let browser;
  let proxy;
  try {
    // R3.13: a proxy that closes every connection. The browser reaches no server without the context route.
    proxy = await startDeadProxy();
    browser = await tool.chromium.launch({ headless: true, args: captureChromiumArgs(proxy.port, config.sides[side]) });
    const probe = await browser.newContext();
    try {
      if (typeof probe.routeWebSocket !== 'function') {
        const error = new Error('Playwright 1.49 or newer is required for local-only WebSocket guards');
        error.code = 'PLAYWRIGHT_VERSION_UNSUPPORTED';
        throw error;
      }
    } finally { await probe.close(); }
    run.tools.push({ name: 'chromium', version: browser.version(), settingsHash: hash });
    // Section 6, "New layers": the settings hash of a 1.9 capture artifact binds its version and its own settings only (R6.4).
    const layerProvenance = kind => ({ tool: layerTool(kind), version: LAYERS[kind].version, browserVersion: browser.version(),
      settingsHash: settingsHash({ artifact: kind, version: LAYERS[kind].version, settings: LAYERS[kind].settings(config, side, { playwrightVersion: tool.version }), browser: BROWSER_SETTINGS }) });
    const provenance = Object.fromEntries(config.artifacts.filter(kind => kind !== 'screenshot').map(kind => [kind, LAYER_KINDS.includes(kind) ? layerProvenance(kind) : {
      tool: kind === 'behavior' ? 'test-kit-behavior' : kind === 'layout' ? 'test-kit-layout' : 'playwright', version: kind === 'behavior' ? BEHAVIOR_VERSION : kind === 'layout' ? LAYOUT_VERSION : tool.version, browserVersion: browser.version(),
      settingsHash: settingsHash({ ...(kind === 'content' ? contentSettings(config, side) : kind === 'layout' ? layoutSettings(config, side, undefined, LAYOUT_VERSION) : responseSettings(config, kind)), browser: BROWSER_SETTINGS }),
    }]));
    for (const [artifact, index] of Object.entries(provenance)) run.tools.push({ name: index.tool, version: index.version, settingsHash: index.settingsHash, artifact });
    // The pack selection is not a capture setting. It stays out of the settings hash and out of the comparable tools (R13.44).
    const packRun = packPlan?.page.length ? { ids: packPlan.page, browserVersion: browser.version(),
      settingsHash: settingsHash({ pack: 'a11y', options: {}, browser: BROWSER_SETTINGS }) } : null;
    if (packPlan) run.packs = { selected: packPlan.selected, skipped: packPlan.skipped };
    await writeManifest(manifestPath, run);
    // R5.13: with --keep-existing, a cell may come from an earlier run of the store. The decision comes after the configuration is checked.
    const keepFinder = keepExisting ? createKeepFinder({ root, excludeId: id,
      current: { side, declaration: config.sides[side], settingsHash: hash, tools: run.tools },
      describe: (target) => ({ requested: config.artifacts, provenance: targetProvenance(config, side, target, provenance),
        recipe: captureRecipe(config, side, target), settleHash: settingsHash(settleRecipe(config, side, target)) }) }) : null;
    let stopped = false;
    stopped = await runSiteFiles({ selected: siteFiles.selected, run, runDir, side: config.sides[side], write: () => writeManifest(manifestPath, run) });
    for (const target of config.targets) for (const viewport of config.viewports) {
      if (!cellSelected(selection, target.id, viewport.id)) continue;
      // R3.6: after an edge stop, no further request goes to the remote side.
      if (stopped) {
        run.captures.push({ targetId: target.id, viewportId: viewport.id, settleHash: settingsHash(settleRecipe(config, side, target)), state: 'failed', artifacts: {},
          error: { code: 'RUN_STOPPED', message: 'An earlier capture met a remote edge stop. This capture did not run.' } });
        progress.cellEnd(run.captures.at(-1));
        continue;
      }
      const kept = keepFinder ? await keepFinder({ target, viewport, runDir }) : null;
      if (kept) { run.captures.push(kept); await writeManifest(manifestPath, run); progress.cellEnd(kept); continue; }
      // R5.14: with --retries 0 (the default) this is one plain attempt.
      // R6.40: with retries, `ms` covers every attempt, the waits included; `steps` stays that of the last attempt.
      const cellStarted = clock();
      run.captures.push(await captureWithRetries(() => captureOne(browser, config, side, target, viewport, runDir, provenance, behaviorSource, packRun, { originBound: originBound === true, onStep: step => progress.step(target.id, viewport.id, step) }),
        { retries, sleep: dependencies.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms))), addWarning: withWarning }));
      if (run.captures.at(-1).timings) run.captures.at(-1).timings.ms = elapsedMs(clock, cellStarted);
      stopped = run.captures.at(-1).error?.code === 'REMOTE_EDGE_STOP';
      const behaviorIndex = run.captures.at(-1).artifacts?.behavior;
      if (behaviorIndex?.path && !run.tools.some(item => item.settingsHash === behaviorIndex.settingsHash)) run.tools.push({ name: behaviorIndex.tool, version: behaviorIndex.version, settingsHash: behaviorIndex.settingsHash, artifact: 'behavior' });
      for (const [kind, index] of Object.entries(run.captures.at(-1).artifacts ?? {})) {
        if (packRun?.ids.includes(kind) && index.path && index.version !== 'unknown' && !run.tools.some(item => item.artifact === kind)) run.tools.push({ name: index.tool, version: index.version, settingsHash: index.settingsHash, artifact: kind });
      }
      await writeManifest(manifestPath, run);
      progress.cellEnd(run.captures.at(-1));
    }
    // With a selection, `complete` means every selected cell is captured. `run.selection` tells the reader (R4.5).
    const targetOf = result => config.targets.find(target => target.id === result.targetId);
    if (run.captures.every(result => result.state === 'captured' && config.artifacts.filter(kind => kind !== 'screenshot' && applies(kind, targetOf(result))).every(kind => result.artifacts?.[kind]?.state === 'captured')
      && (packRun?.ids ?? []).every(kind => result.artifacts?.[kind]?.state === 'captured'))) run.state = 'complete';
    run.timings = { ms: elapsedMs(clock, started) };
    await writeManifest(manifestPath, run);
    // R6.44: the last write carries the state of the run.
    await progress.finish(run.state);
  } catch (error) {
    // R6.40: a capture that stops still records the time up to its last write of run.json. A failed write changes nothing.
    run.timings = { ms: elapsedMs(clock, started) };
    await writeManifest(manifestPath, run).catch(() => {});
    // R6.44: a command that stops with an error writes the state `failed` once more if it can.
    await progress.finish('failed');
    if (error.code === 'PLAYWRIGHT_VERSION_UNSUPPORTED') throw error;
    throw new Error(`Capture stops before completion. Evidence remains in ${manifestPath}. Check Chromium installation and local browser resources.`);
  } finally {
    try { if (browser) await browser.close(); } finally { await proxy?.close(); }
  }
  return { run, runDir, manifestPath };
}
