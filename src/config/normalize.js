import { builtinChecks, expandCheckGroups, needsServerHtml, CHECK_GROUPS } from '../checks/index.js';
import { validateContractSelection } from '../behavior/contracts.js';
import { normalizeRules, normalizeKnown } from '../rules/model.js';
import { BUILTIN_PACK_IDS } from '../packs/ids.js';
import { DEFAULT_MOUNT, MAX_COMPONENTS, validMount } from '../styleguide/index.js';
import { ALLOW_ORIGIN_TYPES } from '../capture/helpers.js';
import { hideSelectorProblem } from '../capture/hide.js';
import { designPathProblem, designRootProblem } from '../design/paths.js';
import { fileKeyProblem, nodeIdProblem } from '../design/figma-ids.js';
import { artboardRefProblem } from '../design/claude-design-refs.js';
import { DEFAULT_RUNS_ROOT, DEFAULT_INPUTS, namesDefaultInputs } from './store.js';
import { normalizeLayoutParts, normalizeLayoutConfig } from '../layout/declaration.js';
import { COMPONENT_PREFIX } from '../compare/components.js';
import { LAYER_ARTIFACTS } from '../report/catalog.js';
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

function fail(message) { throw new Error(`Invalid configuration: ${message}`); }
function object(value, name, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${name} must be an object`);
  if (keys) for (const key of Object.keys(value)) if (!keys.includes(key)) fail(`${name}.${key} is unsupported`);
  return value;
}
function id(value, name) {
  if (typeof value !== 'string' || !ID.test(value)) fail(`${name} must be a safe ID`);
  return value;
}
function text(value, name, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f\x7f]/.test(value)) fail(`${name} must be bounded text`);
  return value;
}
function number(value, name, min, max, integer = true) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) fail(`${name} must be ${min}..${max}`);
  return value;
}
function bool(value, name) {
  if (typeof value !== 'boolean') fail(`${name} must be boolean`);
  return value;
}
function list(value, name, max, min = 0) {
  if (!Array.isArray(value) || value.length < min || value.length > max) fail(`${name} must have ${min}..${max} items`);
  return value;
}
function dense(values, name) {
  for (let index = 0; index < values.length; index += 1) if (!Object.hasOwn(values, index)) fail(`${name} has a hole at index ${index}`);
  return values;
}
function unique(values, name) {
  if (new Set(values).size !== values.length) fail(`${name} IDs must be unique`);
}
function origin(value, name, remote = false) {
  text(value, name, 300);
  let url;
  try { url = new URL(value); } catch { fail(`${name} must be a URL`); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) fail(`${name} must be an HTTP origin without credentials or a path`);
  const host = url.hostname;
  if (!remote && !(host === 'localhost' || host.endsWith('.localhost') || host === '[::1]' || /^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(host) || host.endsWith('.ddev.site'))) fail(`${name} must be local`);
  return url.origin;
}
// R3.4: a header value. Printable ASCII only, so no value can add a header line.
function userAgent(value, name) {
  if (typeof value !== 'string' || !/^[\x21-\x7e](?:[\x20-\x7e]{0,510}[\x21-\x7e])?$/.test(value)) fail(`${name} must be 1..512 printable ASCII characters without leading or trailing space`);
  return value;
}
// R3.9: extra origins a side (local or remote) may read. Each entry names one HTTPS origin and the
// resource types it may load. GET and HEAD only is a rule of the request policy, not a key.
const ALLOW_ORIGINS_MAX = 20;
function allowOrigins(value, name) {
  const items = dense(list(value, name, ALLOW_ORIGINS_MAX, 1), name);
  const result = items.map((entry, index) => {
    const label = `${name}[${index}]`;
    object(entry, label, ['origin', 'types']);
    text(entry.origin, `${label}.origin`, 300);
    if (entry.origin.includes('*')) fail(`${label}.origin must not hold a wildcard`);
    let url;
    try { url = new URL(entry.origin); } catch { fail(`${label}.origin must be a URL`); }
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) fail(`${label}.origin must be an HTTPS origin without credentials, path, query or fragment`);
    const types = dense(list(entry.types, `${label}.types`, ALLOW_ORIGIN_TYPES.length, 1), `${label}.types`);
    for (const type of types) if (typeof type !== 'string' || !ALLOW_ORIGIN_TYPES.includes(type)) fail(`${label}.types must be from: ${ALLOW_ORIGIN_TYPES.join(', ')}`);
    unique(types, `${label}.types`);
    return { origin: url.origin, types: [...types] };
  });
  unique(result.map(entry => entry.origin), `${name} origin`);
  return result;
}
// R6.16 (#383): paths of the own origin that a speed run blocks, for example a first-party analytics endpoint.
// Each path is a Lighthouse URL pattern after the origin: it starts with "/" and may hold "*". Capture ignores the key.
const PERF_BLOCK_PATHS_MAX = 20;
function perfBlockPaths(value, name) {
  const items = dense(list(value, name, PERF_BLOCK_PATHS_MAX, 1), name);
  for (const [index, path] of items.entries()) {
    if (typeof path !== 'string' || !/^\/[\x21-\x7e]{0,199}$/.test(path)) fail(`${name}[${index}] must start with "/" and hold 1..200 printable ASCII characters without spaces`);
  }
  unique(items, name);
  return [...items];
}
function targetPath(value, name) {
  text(value, name, 2000);
  if (!value.startsWith('/') || value.startsWith('//') || /[\\\s]/.test(value)) fail(`${name} must be origin-relative`);
  let url;
  try { url = new URL(value, 'http://localhost'); } catch { fail(`${name} must be origin-relative`); }
  if (url.origin !== 'http://localhost') fail(`${name} must stay on its origin`);
  return value;
}
export function normalizeSettlement(value, name = 'settle', partial = false) {
  const source = object(value, name, ['waitMs', 'selectors', 'disableMotion', 'masks', 'reveal', 'lazyImages', 'pin', 'afterSweep', 'hide']);
  const result = {};
  for (const key of ['waitMs', 'selectors', 'disableMotion', 'masks']) {
    if (partial && !Object.hasOwn(source, key)) continue;
    if (key === 'waitMs') result[key] = number(partial ? source[key] : source[key] ?? 0, `${name}.${key}`, 0, 10000);
    else if (key === 'disableMotion') result[key] = bool(partial ? source[key] : source[key] ?? true, `${name}.${key}`);
    else result[key] = list(partial ? source[key] : source[key] ?? [], `${name}.${key}`, 50).map(value => text(value, `${name}.${key}`, 1000));
  }
  if (Object.hasOwn(source, 'reveal')) result.reveal = list(source.reveal, `${name}.reveal`, 20).map(step => {
    object(step, `${name}.reveal step`, ['action', 'selector']);
    if (!['click', 'hover', 'focus'].includes(step.action)) fail(`${name}.reveal action must be click, hover or focus`);
    return { action: step.action, selector: text(step.selector, `${name}.reveal selector`, 2048) };
  });
  if (Object.hasOwn(source, 'lazyImages')) result.lazyImages = bool(source.lazyImages, `${name}.lazyImages`);
  // R5.12: plain selectors only. The capture sets one fixed declaration on the matches and runs no script.
  if (Object.hasOwn(source, 'pin')) result.pin = list(source.pin, `${name}.pin`, 20).map(value => text(value, `${name}.pin selector`, 2048));
  // R5.15: plain selectors that capture waits for after the lazy-image sweep restores the scroll. `[]` clears an inherited list.
  if (Object.hasOwn(source, 'afterSweep')) result.afterSweep = list(source.afterSweep, `${name}.afterSweep`, 20).map(value => text(value, `${name}.afterSweep selector`, 2048));
  // R5.21: plain selectors that the screenshot hides with `visibility: hidden`. A value that could end its rule, start another or leave a bracket or a quote open fails (hide.js).
  if (Object.hasOwn(source, 'hide')) result.hide = list(source.hide, `${name}.hide`, 50).map((value) => {
    text(value, `${name}.hide selector`, 1000);
    const problem = hideSelectorProblem(value);
    if (problem) fail(`${name}.hide selector ${problem}`);
    return value;
  });
  return result;
}

// R5.15: `afterSweep` waits after the restore of the lazy-image sweep, so it needs the sweep.
// The check reads the effective recipe, because the two keys can sit in different layers (R5.8).
function checkAfterSweep(recipe, name) {
  if ((recipe.afterSweep ?? []).length > 0 && recipe.lazyImages !== true) fail(`${name}.afterSweep needs lazyImages true in the effective settle recipe`);
}

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

// R5.5: a side of kind `design` holds supplied images. It has no origin and opens no browser.
// Provider `files`: `root` is a plain relative directory, resolved from the configuration directory. No network.
// Provider `figma`: `fileKey` names the file. The token is never a key here: it comes from the environment (R5.5).
// Provider `claude-design`: `root` as for `files`. It holds an exported canvas under `project/`, with the runtime as `project/support.js`.
function normalizeDesignSide(side, name) {
  object(side, name, ['kind', 'provider', 'root', 'fileKey']);
  if (side.kind !== 'design') fail(`${name}.kind must be "design"`);
  if (!['files', 'figma', 'claude-design'].includes(side.provider)) fail(`${name}.provider must be "files", "figma" or "claude-design"`);
  if (side.provider === 'figma') {
    if (Object.hasOwn(side, 'root')) fail(`${name}.root is unsupported with the provider "figma"`);
    const keyProblem = fileKeyProblem(side.fileKey);
    if (keyProblem) fail(`${name}.fileKey ${keyProblem}`);
    return { kind: 'design', provider: 'figma', fileKey: side.fileKey };
  }
  if (Object.hasOwn(side, 'fileKey')) fail(`${name}.fileKey is unsupported with the provider "${side.provider}"`);
  const problem = designRootProblem(side.root);
  if (problem) fail(`${name}.root ${problem}`);
  return { kind: 'design', provider: side.provider, root: side.root };
}

// R5.5: the map from viewport ID to a PNG path under the `root` of a `files` side, to a node ID of a `figma` side,
// or to an artboard reference (`Example.dc.html` or `Example.dc.html#<selector>`) of a `claude-design` side.
// The provider decides the value check. Viewport IDs are checked later.
function normalizeDesignMap(value, provider) {
  object(value, 'target.design');
  const entries = Object.entries(value);
  if (!entries.length || entries.length > 20) fail('target.design must have 1..20 entries');
  return Object.fromEntries(entries.map(([viewportId, mapped]) => {
    id(viewportId, 'target.design viewport ID');
    const problem = provider === 'figma' ? nodeIdProblem(mapped) : provider === 'claude-design' ? artboardRefProblem(mapped) : designPathProblem(mapped);
    if (problem) fail(`target.design.${viewportId} ${problem}`);
    return [viewportId, mapped];
  }));
}

// R13.3: `targetSource` reads component targets from the styleguide catalogue of one side.
// Validation is pure: it reads no network and imports no styleguide code (R4.4, R13.4).
function normalizeTargetSource(value, sides) {
  object(value, 'targetSource', ['source', 'side', 'mount', 'include', 'variants', 'pages']);
  if (value.source !== 'styleguide') fail('targetSource.source must be "styleguide"');
  const side = id(value.side, 'targetSource.side');
  if (!Object.hasOwn(sides, side)) fail(`targetSource.side has unknown side ${side}`);
  if (sides[side].remote === true || sides[side].kind === 'design') fail('targetSource.side must be a local side');
  const mount = value.mount === undefined ? DEFAULT_MOUNT : value.mount;
  if (!validMount(mount)) fail('targetSource.mount must be an origin-relative path');
  const result = { source: 'styleguide', side, mount };
  if (value.include !== undefined) {
    const include = dense(list(value.include, 'targetSource.include', MAX_COMPONENTS, 1), 'targetSource.include').map(item => id(item, 'targetSource.include ID'));
    unique(include, 'targetSource.include');
    result.include = include;
  }
  // R13.52: the variants of an entry and the page previews are opt-in. Absent means false.
  for (const key of ['variants', 'pages']) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== 'boolean') fail(`targetSource.${key} must be a boolean`);
    if (value[key]) result[key] = true;
  }
  return result;
}

export const DEFAULT_ARTIFACTS = Object.freeze(['screenshot']);
// The artifacts a capture accepts. `layout` is an addition (R6.14): it runs only when a run selects it (R5.1).
// The 1.9 capture artifacts (section 6, "New layers") are additions too: each runs only when a run selects it.
export const CAPTURE_ARTIFACTS = Object.freeze(['screenshot', 'html', 'status', 'content', 'behavior', 'layout', 'site-files', ...LAYER_ARTIFACTS]);

export function normalizeConfig(input) {
  object(input, 'config', ['schemaVersion', 'sides', 'targets', 'viewports', 'artifacts', 'checks', 'runsRoot', 'screenshot', 'rules', 'known_diffs', 'content', 'behavior', 'packs', 'targetSource', 'layout', 'components', 'cookieBar']);
  if (input.schemaVersion !== 1) fail('schemaVersion must be 1');
  object(input.sides, 'sides');
  const sideEntries = Object.entries(input.sides);
  if (!sideEntries.length || sideEntries.length > 20) fail('sides must have 1..20 entries');
  const sides = Object.fromEntries(sideEntries.map(([sideId, side]) => {
    id(sideId, 'side ID');
    // R5.5: a side with a `kind` key is a design side. A side without it is a browser side, as before.
    if (side && typeof side === 'object' && !Array.isArray(side) && Object.hasOwn(side, 'kind')) return [sideId, normalizeDesignSide(side, `sides.${sideId}`)];
    object(side, `sides.${sideId}`, ['origin', 'settle', 'remote', 'production', 'userAgent', 'challenge', 'allowOrigins', 'thirdParty', 'role', 'perfBlockPaths']);
    if (Object.hasOwn(side, 'remote') && typeof side.remote !== 'boolean') fail(`sides.${sideId}.remote must be a boolean`);
    // R6.5: the flag, not the side id, marks a production side.
    if (Object.hasOwn(side, 'production') && typeof side.production !== 'boolean') fail(`sides.${sideId}.production must be a boolean`);
    const remote = side.remote === true;
    if (Object.hasOwn(side, 'userAgent') && !remote) fail(`sides.${sideId}.userAgent requires remote true`);
    // R3.5: one known CDN challenge. A local side never meets one.
    if (Object.hasOwn(side, 'challenge') && !remote) fail(`sides.${sideId}.challenge requires remote true`);
    if (Object.hasOwn(side, 'challenge') && side.challenge !== 'cloudflare') fail(`sides.${sideId}.challenge must be "cloudflare"`);
    // R3.10: the mode for a frame or subresource of another origin. Both sides accept it.
    if (Object.hasOwn(side, 'thirdParty') && !['block', 'drop'].includes(side.thirdParty)) fail(`sides.${sideId}.thirdParty must be "block" or "drop"`);
    // R3.11, #387: the role of a side in a pair. A reference side against a local side gives `convergence`.
    if (Object.hasOwn(side, 'role') && side.role !== 'reference') fail(`sides.${sideId}.role must be "reference"`);
    return [sideId, { origin: origin(side.origin, `sides.${sideId}.origin`, remote),
      ...(remote ? { remote: true } : {}),
      ...(Object.hasOwn(side, 'userAgent') ? { userAgent: userAgent(side.userAgent, `sides.${sideId}.userAgent`) } : {}),
      ...(Object.hasOwn(side, 'challenge') ? { challenge: side.challenge } : {}),
      ...(Object.hasOwn(side, 'allowOrigins') ? { allowOrigins: allowOrigins(side.allowOrigins, `sides.${sideId}.allowOrigins`) } : {}),
      ...(Object.hasOwn(side, 'thirdParty') ? { thirdParty: side.thirdParty } : {}),
      ...(Object.hasOwn(side, 'perfBlockPaths') ? { perfBlockPaths: perfBlockPaths(side.perfBlockPaths, `sides.${sideId}.perfBlockPaths`) } : {}),
      ...(side.production === true ? { production: true } : {}),
      ...(side.role === 'reference' ? { role: 'reference' } : {}),
      settle: normalizeSettlement(side.settle ?? {}, `sides.${sideId}.settle`) }];
  }));
  // R5.5: one map serves every design side, so all design sides share one provider (paths, node IDs and artboard references do not mix).
  const designProviders = [...new Set(Object.values(sides).filter(side => side.kind === 'design').map(side => side.provider))];
  if (designProviders.length > 1) fail('design sides must all use one provider, because target.design holds one kind of value (paths, node IDs or artboard references)');
  // R13.3: components from the styleguide are an opt-in target source. It replaces the list.
  const targetSource = Object.hasOwn(input, 'targetSource') ? normalizeTargetSource(input.targetSource, sides) : undefined;
  if (targetSource && input.targets !== undefined && !(Array.isArray(input.targets) && input.targets.length === 0)) fail('targets must be absent or empty when targetSource is set');
  const targets = list(targetSource ? [] : input.targets, 'targets', 1000, targetSource ? 0 : 1).map(target => {
    object(target, 'target', ['id', 'kind', 'title', 'path', 'paths', 'selector', 'box', 'settle', 'settleBySide', 'design', 'layout', 'expectStatus', 'expectText']);
    const targetId = id(target.id, 'target ID');
    if (!['page', 'component'].includes(target.kind)) fail('target.kind must be page or component');
    const result = { id: targetId, kind: target.kind, title: text(target.title ?? targetId, 'target.title') };
    if (Object.hasOwn(target, 'settle')) result.settle = normalizeSettlement(target.settle, 'target.settle', true);
    if (Object.hasOwn(target, 'settleBySide')) {
      result.settleBySide = Object.fromEntries(Object.entries(object(target.settleBySide, 'target.settleBySide')).map(([sideId, recipe]) => {
        if (!Object.hasOwn(sides, sideId)) fail(`target.settleBySide has unknown side ${sideId}`);
        return [sideId, normalizeSettlement(recipe, `target.settleBySide.${sideId}`, true)];
      }));
    }
    if (target.selector !== undefined) {
      result.selector = Array.isArray(target.selector)
        ? list(target.selector, 'target.selector', 50, 1).map(value => text(value, 'target.selector', 2048))
        : text(target.selector, 'target.selector', 2048);
      if (Array.isArray(result.selector)) unique(result.selector, 'target.selector');
    }
    if (target.box !== undefined) {
      if (!target.selector || !['border', 'content'].includes(target.box)) fail('target.box requires a selector and must be border or content');
      result.box = target.box;
    }
    if (target.path !== undefined) result.path = targetPath(target.path, 'target.path');
    if (target.paths !== undefined) {
      object(target.paths, 'target.paths');
      result.paths = Object.fromEntries(Object.entries(target.paths).map(([sideId, path]) => {
        if (!Object.hasOwn(sides, sideId)) fail(`target.paths has unknown side ${sideId}`);
        // #414 (owner decision 2026-11-17, option A): null means the target does not run on that browser side.
        if (path === null) {
          if (sides[sideId].kind === 'design') fail(`target.paths.${sideId} cannot be null: ${sideId} is a design side`);
          return [sideId, null];
        }
        return [sideId, targetPath(path, 'target.paths')];
      }));
      const browserSides = Object.entries(sides).filter(([, side]) => side.kind !== 'design').map(([sideId]) => sideId);
      if (browserSides.length && browserSides.every(sideId => result.paths[sideId] === null)) fail(`target ${targetId} is null on every browser side`);
    }
    // A design side holds images, not pages, so it needs no path.
    for (const [sideId, side] of Object.entries(sides)) if (side.kind !== 'design' && !result.path && !(result.paths && Object.hasOwn(result.paths, sideId))) fail(`target ${targetId} has no path for ${sideId}`);
    if (target.design !== undefined) {
      if (!designProviders.length) fail('target.design needs a side of kind "design"');
      result.design = normalizeDesignMap(target.design, designProviders[0]);
    }
    // R8.17, #349 item 4: the one HTTP status that this target answers on purpose (for example a 404 page). It enters no hash.
    if (target.expectStatus !== undefined) {
      if (!Number.isInteger(target.expectStatus) || target.expectStatus < 100 || target.expectStatus > 599) fail('target.expectStatus must be an HTTP status code from 100 to 599');
      result.expectStatus = target.expectStatus;
    }
    // R7.8, #378: strings that the page of this target must contain. The key enters no hash.
    if (target.expectText !== undefined) {
      if (!Array.isArray(target.expectText) || target.expectText.length < 1 || target.expectText.length > 20) fail('target.expectText must be a list of 1 to 20 strings');
      result.expectText = target.expectText.map(value => {
        if (typeof value !== 'string' || !value.length || value.length > 500 || /[\x00-\x1f\x7f]/.test(value)) fail('target.expectText entries must be text of 1 to 500 characters without control characters');
        return value;
      });
      if (new Set(result.expectText).size !== result.expectText.length) fail('target.expectText entries must be unique');
    }
    // R6.14: the parts of the layout artifact. The key is optional and enters no hash.
    if (target.layout !== undefined) {
      try { result.layout = normalizeLayoutParts(target.layout, Object.keys(sides)); } catch (error) { fail(error.message); }
    }
    return result;
  });
  unique(targets.map(target => target.id), 'target');
  for (const [sideId, side] of Object.entries(sides)) {
    if (side.kind === 'design') continue;
    // A static target list: the check reads only effective recipes, so a side list may rely on target lazyImages.
    // With targetSource the targets come from the catalogue and set no settle, so the side recipe is the effective one.
    if (targetSource) checkAfterSweep(side.settle, `every targetSource target on side ${sideId}: settle`);
    for (const target of targets) checkAfterSweep({ ...side.settle, ...target.settle, ...target.settleBySide?.[sideId] }, `target ${target.id} on side ${sideId}: settle`);
  }
  const viewports = list(input.viewports, 'viewports', 20, 1).map(viewport => {
    object(viewport, 'viewport', ['id', 'width', 'height', 'deviceScaleFactor']);
    const result = { id: id(viewport.id, 'viewport ID'), width: number(viewport.width, 'width', 1, 4096), height: number(viewport.height, 'height', 1, 4096), deviceScaleFactor: number(viewport.deviceScaleFactor ?? 1, 'deviceScaleFactor', 0.5, 3, false) };
    if (result.width * result.height * result.deviceScaleFactor ** 2 > 32_000_000) fail('viewport exceeds 32 million pixels');
    return result;
  });
  unique(viewports.map(viewport => viewport.id), 'viewport');
  for (const target of targets) for (const viewportId of Object.keys(target.design ?? {})) if (!viewports.some(viewport => viewport.id === viewportId)) fail(`target ${target.id} design has unknown viewport ${viewportId}`);
  const artifacts = list(input.artifacts ?? DEFAULT_ARTIFACTS, 'artifacts', CAPTURE_ARTIFACTS.length, 1);
  if (artifacts.some(kind => !CAPTURE_ARTIFACTS.includes(kind))) fail('unsupported artifact');
  unique(artifacts, 'artifact');
  // R6.53: a group name expands where the selection is read, so the settings hold the check IDs only.
  const checks = expandCheckGroups(list(input.checks ?? [], 'checks', Object.keys(builtinChecks).length + Object.keys(CHECK_GROUPS).length).map(value => id(value, 'check ID')));
  unique(checks, 'check');
  if (checks.some(check => !Object.hasOwn(builtinChecks, check))) fail('unknown content check');
  if (checks.length && !artifacts.includes('content')) fail('checks require the content artifact');
  if (needsServerHtml(checks) && !artifacts.includes('html')) fail('the machine readability checks require the html artifact as well as content');
  const packs = (input.packs === undefined ? [] : dense(list(input.packs, 'packs', BUILTIN_PACK_IDS.length), 'packs')).map(value => id(value, 'pack ID'));
  unique(packs, 'pack');
  if (packs.some(pack => !BUILTIN_PACK_IDS.includes(pack))) fail(`unknown pack (known: ${BUILTIN_PACK_IDS.join(', ')})`);
  const contentInput = object(input.content ?? {}, 'content', ['expectedLanguage']);
  const content = {};
  if (contentInput.expectedLanguage !== undefined) content.expectedLanguage = text(contentInput.expectedLanguage, 'content.expectedLanguage', 100);
  const behaviorInput = object(input.behavior ?? {}, 'behavior', ['source', 'lockfile', 'projects', 'timeoutMs', 'maxInstances', 'trace', 'emulate', 'enabled']);
  const behavior = {};
  if (behaviorInput.enabled !== undefined) behavior.enabled = validateContractSelection(behaviorInput.enabled);
  for (const key of ['source', 'lockfile']) if (behaviorInput[key] !== undefined) {
    const value = text(behaviorInput[key], `behavior.${key}`, 500);
    if (!/^[a-zA-Z0-9_-]+(?:[a-zA-Z0-9._/-]*[a-zA-Z0-9_-])?$/.test(value) || value.split('/').some(part => !part || part === '.' || part === '..')) fail('behavior source paths must be plain relative paths');
    behavior[key] = value;
  }
  if (artifacts.includes('behavior') && !behavior.source) fail('behavior requires a trusted source directory');
  // Section 6, "New layers": the consent action and the interaction probes change the page, and so does a behavior
  // contract. A run that selects one of the two must not select behavior.
  for (const kind of ['consent', 'interaction']) if (artifacts.includes(kind) && artifacts.includes('behavior')) fail(`the artifacts ${kind} and behavior cannot run together: both change the page. Capture them in two runs`);
  // R6.60: the optional cookie bar of the consent artifact. It enters the settings hash of that artifact only.
  let cookieBar;
  if (input.cookieBar !== undefined) {
    const bar = object(input.cookieBar, 'cookieBar', ['accept', 'waitMs']);
    cookieBar = {};
    if (bar.accept !== undefined) cookieBar.accept = text(bar.accept, 'cookieBar.accept', 2048);
    if (bar.waitMs !== undefined) cookieBar.waitMs = number(bar.waitMs, 'cookieBar.waitMs', 0, 10000);
  }
  behavior.lockfile ??= 'package-lock.json';
  behavior.projects = {};
  for (const [key, value] of Object.entries(object(behaviorInput.projects ?? {}, 'behavior.projects'))) {
    if (!viewports.some(viewport => viewport.id === key)) fail('behavior project has unknown viewport');
    behavior.projects[key] = id(value, 'behavior project');
  }
  behavior.timeoutMs = number(behaviorInput.timeoutMs ?? 10000, 'behavior.timeoutMs', 1, 120000);
  behavior.maxInstances = number(behaviorInput.maxInstances ?? 20, 'behavior.maxInstances', 1, 100);
  behavior.trace = bool(behaviorInput.trace ?? false, 'behavior.trace');
  behavior.emulate = { ...object(behaviorInput.emulate ?? {}, 'behavior.emulate', ['reducedMotion', 'colorScheme']) };
  if (behavior.emulate.reducedMotion !== undefined && !['reduce', 'no-preference'].includes(behavior.emulate.reducedMotion)) fail('unsupported behavior reducedMotion');
  if (behavior.emulate.colorScheme !== undefined && !['light', 'dark', 'no-preference'].includes(behavior.emulate.colorScheme)) fail('unsupported behavior colorScheme');
  // R6.15: the comparison policy of the layout artifact. The key is optional and enters no hash.
  let layout;
  if (input.layout !== undefined) { try { layout = normalizeLayoutConfig(input.layout); } catch (error) { fail(error.message); } }
  // R6.50: the class prefix of the page to component map. The key changes no capture and enters no hash.
  let components;
  if (input.components !== undefined) {
    const componentsInput = object(input.components, 'components', ['classPrefix']);
    if (typeof componentsInput.classPrefix !== 'string' || !COMPONENT_PREFIX.test(componentsInput.classPrefix)) fail('components.classPrefix must be 1 to 64 characters: a letter, then letters, digits, _ and -');
    components = { classPrefix: componentsInput.classPrefix };
  }
  const runsRoot = text(input.runsRoot ?? DEFAULT_RUNS_ROOT, 'runsRoot', 500);
  if (!/^[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)*$/.test(runsRoot) || runsRoot.split('/').some(segment => segment === '.' || segment === '..')) fail('runsRoot must be a plain relative path');
  // R12.6: the store keeps `inputs/` for project files. Runs never go there.
  if (namesDefaultInputs(runsRoot)) fail(`runsRoot must not be inside ${DEFAULT_INPUTS}`);
  const shot = object(input.screenshot ?? {}, 'screenshot', ['timeoutMs', 'fullPage']);
  const screenshot = { timeoutMs: number(shot.timeoutMs ?? 30000, 'timeoutMs', 1, 120000), fullPage: bool(shot.fullPage ?? true, 'fullPage') };
  return freeze({ schemaVersion: 1, sides, targets, ...(targetSource ? { targetSource } : {}), viewports, artifacts: [...artifacts], checks, packs, content, behavior, runsRoot, screenshot, ...(layout ? { layout } : {}), ...(components ? { components } : {}), ...(cookieBar ? { cookieBar } : {}), rules: normalizeRules(input.rules), known_diffs: normalizeKnown(input.known_diffs) });
}
