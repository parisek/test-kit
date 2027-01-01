import { mkdir, writeFile, rename, realpath, rm } from 'node:fs/promises';
import { resolve, join, relative, dirname, isAbsolute } from 'node:path';
import { openForRead } from '../artifacts/open-file.js';
import { loadConfig, designSettings, settingsHash } from '../config/index.js';
import { screenshotScope, settleRecipe } from '../config/settings.js';
import { recordSelection, cellSelected } from '../capture/selection.js';
import { createRunId } from '../capture/helpers.js';
import { gitSha } from '../capture/git.js';
import { designPathProblem } from './paths.js';
import { ensureDefaultRunsIgnore } from '../config/store.js';
import { MAX_DESIGN_BYTES, designProvenance } from './png.js';
import { downloadFigmaImages, readToken, FigmaError } from './figma.js';
import { figmaScale } from './figma-ids.js';
import { parseArtboardRef } from './claude-design-refs.js';
import { prepareCanvas, renderCanvas } from './claude-design.js';
import { partsForSide } from '../layout/declaration.js';
import { LAYOUT_VERSION } from '../layout/record.js';
import { createHash } from 'node:crypto';

export const DESIGN_IMPORT_VERSION = '1.0.0';

// Resolve one image under the side root. The real path must stay inside the real root (R4.6):
// a symlink that leaves the root, in the root or in the path, is refused. Run bytes come from this one read.
export async function readDesignFile(root, source) {
  const problem = designPathProblem(source);
  if (problem) throw new Error(`Design path ${problem}.`);
  let base;
  try { base = await realpath(root); } catch { throw new Error('The design root does not exist.'); }
  let file;
  try { file = await realpath(resolve(base, source)); } catch { throw new Error(`Design image is missing: ${source}`); }
  const offset = relative(base, file);
  if (!offset || offset.startsWith('..') || isAbsolute(offset)) throw new Error(`Design image escapes its root: ${source}`);
  const handle = await openForRead(file);
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error(`Design image is not a regular file: ${source}`);
    if (info.size > MAX_DESIGN_BYTES) throw new Error(`Design image exceeds the file size limit: ${source}`);
    const bytes = await handle.readFile();
    if (bytes.length > MAX_DESIGN_BYTES) throw new Error(`Design image exceeds the file size limit: ${source}`);
    return bytes;
  } finally { await handle.close(); }
}

async function fileImages(root, cells, importedAt) {
  const images = [];
  for (const { target, viewport, source } of cells) {
    const bytes = await readDesignFile(root, source);
    let provenance;
    try { provenance = designProvenance({ source, importedAt, bytes }); } catch (error) { throw new Error(`${error.message} (${source})`); }
    images.push({ target, viewport, bytes, provenance });
  }
  return images;
}

// R5.5: the `figma` provider. The token check comes first, so a missing token makes no request.
// The scale of an export is the device scale of the viewport, so the image has the width the viewport needs (R8.15).
async function figmaImages(design, cells, importedAt, env, hooks) {
  const token = readToken(env);
  const planned = cells.map(cell => ({ ...cell, scale: figmaScale(cell.viewport) }));
  let downloaded;
  try {
    downloaded = await downloadFigmaImages({ ...hooks, fileKey: design.fileKey, requests: planned.map(cell => ({ nodeId: cell.source, scale: cell.scale })), token });
  } catch (error) {
    // Only an error with a known code reaches the caller. Its text was cleaned of the token.
    if (error instanceof FigmaError) throw error;
    throw new FigmaError('FIGMA_NETWORK', 'The Figma import failed.');
  }
  return planned.map(({ target, viewport, source, scale }) => {
    const bytes = downloaded.get(`${scale}|${source}`);
    let provenance;
    try { provenance = designProvenance({ source, importedAt, bytes, provider: 'figma', extra: { fileKey: design.fileKey, scale } }); } catch (error) { throw new Error(`${error.message} (node ${source})`); }
    return { target, viewport, bytes, provenance };
  });
}

// R5.5: the `claude-design` provider. Every file check runs first: the export layout, the runtime, each artboard and
// the snapshot of every file under `project/`, which is all the server serves. Only then does the render start, and only then on a loopback server (no connection leaves the machine).
// The screenshot is a band at x = 0, the viewport wide, so the image is viewport width x scale wide (R8.15).
// With the layout artifact selected, a target that declares `layout.parts` also gets its layout records, read with
// the selectors of this side (`selectorBySide`, #350 part C).
async function claudeDesignImages(root, cells, importedAt, timeoutMs, hooks, { side, layout }) {
  const planned = cells.map(cell => {
    const { artboard, selector, problem } = parseArtboardRef(cell.source);
    if (problem) throw new Error(`Design reference ${problem}.`);
    return { ...cell, artboard, selector, layout: layout && cell.target.layout ? partsForSide(cell.target.layout, side) : null };
  });
  const canvas = await prepareCanvas(root, planned.map(cell => cell.artboard), hooks.limits);
  const { images, version } = await renderCanvas({ canvas, cells: planned, timeoutMs, chromium: hooks.chromium });
  return images.map(({ target, viewport, source, artboard, bytes, layoutBytes }) => {
    let provenance;
    try {
      provenance = designProvenance({ source, importedAt, bytes, provider: 'claude-design', extra: { artboardSha256: canvas.artboards.get(artboard).sha256, runtimeSha256: canvas.runtimeSha256, projectSha256: canvas.projectSha256 } });
    } catch (error) { throw new Error(`${error.message} (${source})`); }
    return { target, viewport, bytes, provenance, ...(layoutBytes ? { layout: { bytes: layoutBytes, browserVersion: version } } : {}) };
  });
}

// R6.14 on a design run (#350 part C): the layout read of the canvas. Its hash binds the extractor, the bounds, the
// provider and the viewports. A design side has no settle recipe that decides anything (R8.15), so none enters it.
export function designLayoutSettings(config, side) {
  return { mode: 'computed-style', version: LAYOUT_VERSION, provider: config.sides[side].provider, viewports: config.viewports,
    maxParts: 50, maxRepeat: 50, maxTokens: 2000, maxBytes: 2 * 1024 * 1024 };
}

// R4.6: import the images of one design side into an immutable run.
// The work is all-or-nothing: any path, file, token or request problem fails the import before a run directory exists.
// The providers `files` and `figma` open no browser. The provider `claude-design` opens Chromium on a loopback server only.
// Only the provider `figma` opens a network connection that leaves the machine, and only here (R5.5).
// `env`, `figma` and `claudeDesign` are test hooks. The command line passes neither, so the token comes from `process.env`
// and the API base is the fixed Figma host. The configuration cannot set an endpoint.
export async function importDesign({ configPath, side, label = '', runsRoot, targets: selectedTargets, viewports: selectedViewports, baseDir, env = process.env, figma = {}, claudeDesign = {} }) {
  const loaded = await loadConfig(configPath, { baseDir });
  const config = loaded.config;
  if (!Object.hasOwn(config.sides, side)) throw new Error(`Unknown side: ${side}`);
  const design = config.sides[side];
  if (design.kind !== 'design') throw new Error(`Side ${side} is not a design side. Use capture for a browser side.`);
  if (typeof label !== 'string' || label.length > 200 || /[\x00-\x1f\x7f]/.test(label)) throw new Error('Run label must be bounded text');
  if (config.targetSource) throw new Error('import reads targets from the configuration only. Remove targetSource or list the targets.');
  const selection = recordSelection(config, { targets: selectedTargets, viewports: selectedViewports });
  const at = new Date();
  const importedAt = at.toISOString();
  // R5.1: the layout artifact runs only when the config key `artifacts` selects it. Only `claude-design` renders a
  // document to read it from; `files` and `figma` supply raster images (#350 part C).
  const layoutSelected = design.provider === 'claude-design' && config.artifacts.includes('layout');
  const cells = [];
  for (const target of config.targets) for (const viewport of config.viewports) {
    const source = target.design?.[viewport.id];
    if (source !== undefined && cellSelected(selection, target.id, viewport.id)) cells.push({ target, viewport, source });
  }
  // Read and check every image first.
  const read = () => {
    if (design.provider === 'figma') return figmaImages(design, cells, importedAt, env, figma);
    if (design.provider === 'claude-design') return claudeDesignImages(resolve(loaded.configDir, design.root), cells, importedAt, config.screenshot.timeoutMs, claudeDesign, { side, layout: layoutSelected });
    return fileImages(resolve(loaded.configDir, design.root), cells, importedAt);
  };
  const images = cells.length ? await read() : [];
  if (!images.length) throw new Error('No design image to import. Map a file, a node or an artboard in target.design for a selected target and viewport.');
  const id = createRunId(at, process.pid, await gitSha(loaded.configDir));
  const runs = runsRoot ? resolve(loaded.configDir, runsRoot) : loaded.runsRoot;
  const runDir = join(runs, id);
  const settings = designSettings(config, side);
  const hash = settingsHash(settings);
  // The stored settings read like those of a capture, so every reader of a run keeps working.
  // A design run holds screenshots, and layout records when a `claude-design` import read them. No other artifact is claimed.
  const withLayout = images.some(image => image.layout);
  const stored = { ...config, artifacts: withLayout ? ['screenshot', 'layout'] : ['screenshot'], checks: [], packs: [] };
  const layoutHash = withLayout ? settingsHash(designLayoutSettings(config, side)) : null;
  const run = { schemaVersion: 2, id, side, label, at: importedAt, state: 'complete', settings: stored, captureSettings: settings, settingsHash: hash,
    ...(selection ? { selection } : {}), tools: [{ name: 'test-kit-design', version: DESIGN_IMPORT_VERSION, settingsHash: hash },
      ...(withLayout ? [{ name: 'test-kit-layout', version: LAYOUT_VERSION, settingsHash: layoutHash, artifact: 'layout' }] : [])], captures: [] };
  await mkdir(runs, { recursive: true });
  await ensureDefaultRunsIgnore(loaded.configDir, runs);
  await mkdir(runDir);
  try {
    for (const { target, viewport, bytes, provenance, layout } of images) {
      const path = `screenshots/${target.id}/${viewport.id}.png`;
      await mkdir(dirname(join(runDir, path)), { recursive: true });
      await writeFile(join(runDir, path), bytes, { mode: 0o600 });
      const artifacts = {};
      if (layout) {
        // The layout file and its entry have the shape of a browser capture (R6.14), so the comparison reads both alike.
        const layoutPath = `layout/${target.id}/${viewport.id}.json`;
        await mkdir(dirname(join(runDir, layoutPath)), { recursive: true });
        await writeFile(join(runDir, layoutPath), layout.bytes, { mode: 0o600 });
        artifacts.layout = { kind: 'layout', tool: 'test-kit-layout', version: LAYOUT_VERSION, settingsHash: layoutHash, browserVersion: layout.browserVersion,
          state: 'captured', path: layoutPath, bytes: layout.bytes.length, sha256: 'sha256:' + createHash('sha256').update(layout.bytes).digest('hex') };
      }
      // The scope and settle hashes keep the record readable like a capture (known differences bind them).
      run.captures.push({ targetId: target.id, viewportId: viewport.id, settleHash: settingsHash(settleRecipe(config, side, target)),
        scopeHash: settingsHash(screenshotScope(target, side)), state: 'captured', path, width: provenance.width, height: provenance.height,
        deviceScaleFactor: viewport.deviceScaleFactor, artifacts, design: provenance });
    }
    const manifestPath = join(runDir, 'run.json');
    await writeFile(`${manifestPath}.tmp`, `${JSON.stringify(run, null, 2)}\n`, { mode: 0o600 });
    await rename(`${manifestPath}.tmp`, manifestPath);
    return { run, runDir, manifestPath };
  } catch (error) {
    await rm(runDir, { recursive: true, force: true });
    throw error;
  }
}
