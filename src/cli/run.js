import { builtinChecks, expandCheckGroups } from '../checks/index.js';
import { parseIdList } from '../capture/selection.js';
import { CAPTURE_ARTIFACTS } from '../config/normalize.js';
import { PAIR_KINDS } from '../report/model.js';
import { LAYER_ARTIFACTS } from '../report/catalog.js';
export const COMMANDS = Object.fromEntries(['capture', 'diff', 'summary', 'serve', 'query', 'record-known', 'record-allowed', 'record-decision', 'perf', 'run', 'before', 'after', 'report', 'history', 'import', 'note', 'bundle', 'delta', 'tests', 'status'].map(name => [name, {}]));
const HELP = `test-kit: testing and comparison tool for sites
Usage: test-kit <command> [options]
  run|before|after [--config FILE] [--side ID] [--target ID,ID|--path PATH] [--selector CSS] [--viewport ID] [--suite all|visual|content|behavior] [--checks ID,ID] [--contracts NAME,NAME] [--store PATH] [--ddev]
  run [--artifacts screenshot,html,status,content,behavior,layout,site-files,console,security,aria,consent,interaction]   Capture these artifacts for this run only. Do not combine with --suite or --selector.
  after [--allowlist FILE]   Also read the allowlist from FILE. The default is test-kit.allowlist.json beside the config.
  after [--standing FILE]   Also read the standing known differences from FILE. The default is test-kit.standing.json beside the config.
  report [--config FILE] [--store PATH] [--run ID] [--port N|--export DIR]
  history [--config FILE] [--store PATH] [--port N|--export DIR|--publish DIR]
  history --prune [--keep N] [--reports] [--yes] [--config FILE] [--store PATH]   List the runs it would remove. With --yes, remove the oldest runs beyond --keep (default 20) for each side. With --reports, first the oldest reports beyond --keep for each pair of sides.
  capture --side ID [--config FILE] [--label TEXT] [--artifacts screenshot,html,status,content,behavior,layout,site-files,console,security,aria,consent,interaction] [--target ID,ID] [--viewport ID,ID] [--packs] [--retries 0..2] [--keep-existing]
  import --side ID [--config FILE] [--label TEXT] [--target ID,ID] [--viewport ID,ID]
  diff RUN_A RUN_B --output DIRECTORY [--config FILE] [--kind KIND] [--checks ID,ID] [--target ID,ID] [--viewport ID,ID] [--allowlist FILE] [--decisions FILE] [--standing FILE]
  summary REPORT [--max-targets N] [--filter FILTER] [--target ID]
  query REPORT --target ID [--viewport ID] --artifact html|status|content|behavior|layout|lighthouse|console|lint|a11y [--max-lines N]
  query REPORT --artifact site-files [--max-lines N]   robots.txt and llms.txt of both sides and the changed lines
  query REPORT --target ID --durations [--viewport ID] [--store PATH] [--config FILE]   Durations of each viewport from run.json (R6.41), measured on the machine of each run.
  query REPORT --components [--target ID] [--component ID] [--max-targets N]   The components in the server HTML of each page (R6.52), with components.classPrefix.
  query REPORT --changes [--max-targets N]   The findings to decide, grouped into changes (R11.34).
  query REPORT --near [--target ID] [--kind speed|layout|contrast|pixel|standing] [--within P] [--max-targets N] [--max-lines N]   Results that pass within P percent of their limit (R9.26, R9.27). Never a finding.
  query REPORT --exceptions --check ID [--max-targets N]   Where one check fails against where it matches, and the facts of the report that differ (R9.23 to R9.25). A correlation, not a cause.
  query REPORT --layer contrast|speed|readability|health [--max-targets N] [--max-lines N]   One fact over all pages, by page and by cause (R11.33). Never a score.
  record-known REPORT --config FILE --target ID --viewport ID --artifact screenshot|html|status|content --cause ID --reason TEXT
  record-known REPORT --standing --target ID --viewport ID --max-ratio N [--max-size-delta PX] --cause ID --reason TEXT --ref TEXT --owner TEXT [--review-by YYYY-MM-DD] [--id ID] [--config FILE] [--standing-file FILE]   Add a standing known difference (R9.15): it explains this cell while the ratio and the size stay inside the bound.
  record-allowed REPORT --target ID --check ID [--viewport ID] [--fingerprint HASH] --reason TEXT --owner TEXT [--expires YYYY-MM-DD] [--config FILE] [--allowlist FILE]
  record-decision REPORT --target ID --viewport ID --part ID --property P --decision implement|report-only --reason TEXT --owner TEXT [--config FILE] [--decisions FILE]
  perf --side ID [--targets ID,ID|--path PATH] [--ddev] [--store PATH] [--config FILE] [--runs 3..5] [--form-factor desktop|mobile] [--throttling simulated|devtools|provided] [--budget METRIC=VALUE] [--consent] [--allow-high-load] [--fail-on-budget]
  serve REPORT [--port N] [--live [--live-remote] [--config FILE]]   With --live, start one loopback proxy for each side with an origin and without remote: true, for the Live page. --live-remote also proxies the remote sides. A proxied page and its third-party scripts run on a 127.0.0.1 origin: local dev servers and other services on 127.0.0.1 trust it, Local Network Access treats it as local, and it shares the cookies of host 127.0.0.1 (#465). Use it only with pages you trust.
  bundle REPORT [--finding ID --output DIR] [--config FILE]   Without --finding, list the findings of the report. With it, write the evidence of one finding to DIR/ID/ for a task: finding.json, finding.md and, for a screenshot, the cropped A, B and difference images. It uploads nothing.
  tests --component ID [--config FILE] [--store PATH] [--last N]   The test inventory of one component (R11.30): its configured targets and its results in the newest N reports (default 5, at most 20). It writes nothing.
  tests --page ID [--config FILE] [--store PATH] [--last N]   The same for one page target, with its component map in the newest report (R11.32).
  tests --atlas [--config FILE] [--store PATH]   The rows of the Tests atlas of the newest report, with the history of 10 reports and the time against the median (R11.32). It writes nothing.
  delta REPORT [--since REPORT|previous] [--store PATH] [--config FILE]   The delta of REPORT against an earlier report (R9.20 to R9.22): fixed, new, changed, open, explained, unmeasured. Without --since, the stored delta, else --since previous. An incompatible delta exits 0.
  after --delta   Also store in the report its delta against the newest comparable report of the store (R9.22).
  diff --since REPORT   Also store in the report its delta against REPORT (R9.22).
  status [--config FILE] [--store PATH] [--run ID] [--watch]   The progress of a run from its progress.json (R11.20): one JSON line, or NDJSON with --watch until the run ends. It writes nothing.
  note RUN [--file FILE] [--config FILE] [--store PATH]   Attach the JSON object in FILE to a stored run as server facts. Without --file, list the notes of the run.
  --store PATH   The folder of runs, reports and the store viewer: a plain path relative to the folder of the config file, never absolute and without "..". Default test-kit. status and query --durations read it from the working directory instead, take any path, and without it use the runs folder of the configuration.
  -h, --help     Show this help.
  -v, --version  Show the version.
`;
const FLAGS = { perf: ['ddev', 'store', 'path', 'config', 'side', 'targets', 'label', 'runs', 'form-factor', 'throttling', 'budget', 'consent', 'allow-high-load', 'fail-on-budget'], capture: ['config', 'side', 'label', 'artifacts', 'packs'], diff: ['config', 'output', 'kind', 'checks', 'fail-on-budget'], summary: ['max-targets', 'filter', 'target'], serve: ['port', 'live', 'live-remote', 'config'], query: ['target', 'viewport', 'artifact', 'max-lines', 'durations', 'store', 'config', 'components', 'component', 'max-targets', 'exceptions', 'check', 'near', 'kind', 'within', 'layer', 'changes'], 'record-known': ['config', 'target', 'viewport', 'artifact', 'cause', 'reason'],
  'record-allowed': ['config', 'target', 'check', 'viewport', 'fingerprint', 'reason', 'owner', 'expires', 'allowlist'] };
const workflowFlags = ['config', 'side', 'target', 'path', 'selector', 'viewport', 'suite', 'checks', 'contracts', 'label', 'store', 'ddev'];
for (const name of ['run', 'before', 'after']) FLAGS[name] = workflowFlags;
// R4.5: a separate line, so the FLAGS literal above stays easy to merge.
for (const name of ['capture', 'diff']) FLAGS[name] = [...FLAGS[name], 'target', 'viewport'];
// R5.13, R5.14: `capture` only. `run`, `before` and `after` do not pass the flags in 1.3 (ADR 0009, answer 8).
FLAGS.capture = [...FLAGS.capture, 'retries', 'keep-existing'];
// R9.12: `diff` and `after` write a report, so they take the path of the allowlist.
FLAGS.diff = [...FLAGS.diff, 'allowlist'];
// R9.14: `diff` reads the decisions file. `record-decision` adds one entry to it.
FLAGS.diff = [...FLAGS.diff, 'decisions'];
FLAGS['record-decision'] = ['config', 'target', 'viewport', 'part', 'property', 'decision', 'reason', 'owner', 'decisions'];
FLAGS.after = [...workflowFlags, 'allowlist'];
// R9.15: `diff` and `after` read the standing file. In `record-known`, `--standing` is a switch and `--standing-file` the path.
FLAGS.diff = [...FLAGS.diff, 'standing'];
FLAGS.after = [...FLAGS.after, 'standing'];
FLAGS['record-known'] = [...FLAGS['record-known'], 'standing', 'standing-file', 'max-ratio', 'max-size-delta', 'ref', 'owner', 'review-by', 'id'];
// R5.20: `run` only. A baseline of `before` must match its later `after`, so the two take no `--artifacts`.
FLAGS.run = [...workflowFlags, 'artifacts'];
FLAGS.import = ['config', 'side', 'label', 'target', 'viewport'];
FLAGS.report = ['config', 'store', 'run', 'port', 'export'];
FLAGS.history = ['config', 'store', 'port', 'export', 'publish', 'prune', 'keep', 'yes', 'reports'];
// R12.7: `note` reads and writes the notes of one run in the store.
FLAGS.note = ['config', 'store', 'file'];
// R11.10, #149: `bundle` reads one report and writes one new directory. `--config` only locates the store for R12.6.
FLAGS.bundle = ['finding', 'output', 'config'];
// R9.22, R11.40 (#522): the delta. `after --delta` and `diff --since` store it; `delta` prints it and writes nothing.
FLAGS.after = [...FLAGS.after, 'delta'];
FLAGS.diff = [...FLAGS.diff, 'since'];
FLAGS.delta = ['since', 'store', 'config'];
// R11.30 (#524): the test inventory of one component. It reads the configuration and the store and writes nothing.
FLAGS.tests = ['component', 'page', 'atlas', 'config', 'store', 'last'];
// R11.20 (#521): `status` reads the progress file of a run. It writes nothing and takes no lock.
FLAGS.status = ['config', 'store', 'run', 'watch'];
function integer(value, name, min, max) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max) throw new Error(`${name} must be ${min}..${max}`);
  return Number(value);
}
export function parseCommand(argv) {
  const [command, ...args] = argv;
  if (!Object.hasOwn(COMMANDS, command)) throw new Error(`Unknown command: ${command}`);
  const options = {};
  const positions = [];
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (!argument.startsWith('-')) { positions.push(argument); continue; }
    const name = argument.slice(2);
    if (!argument.startsWith('--') || !FLAGS[command].includes(name)) throw new Error(`Unknown option: ${argument}`);
    if (Object.hasOwn(options, name)) throw new Error(`Duplicate option: ${argument}`);
    if (['consent', 'allow-high-load', 'fail-on-budget', 'ddev', 'packs', 'keep-existing', 'prune', 'yes', 'reports', 'live', 'live-remote'].includes(name) || (command === 'record-known' && name === 'standing') || (command === 'query' && ['durations', 'components', 'exceptions', 'near', 'changes'].includes(name)) || (command === 'after' && name === 'delta') || (command === 'status' && name === 'watch') || (command === 'tests' && name === 'atlas')) { options[name] = true; continue; }
    const value = args[++index];
    if (value == null || value.startsWith('--') || value === '') throw new Error(`Missing value: ${argument}`);
    options[name] = value;
  }
  const expected = { capture: 0, diff: 2, summary: 1, serve: 1, query: 1, 'record-known': 1, 'record-allowed': 1, 'record-decision': 1, perf: 0, run: 0, before: 0, after: 0, report: 0, history: 0, import: 0, note: 1, bundle: 1, delta: 1, tests: 0, status: 0 }[command];
  if (options.publish !== undefined && (options.export !== undefined || options.port !== undefined)) throw new Error('Use --publish alone. Do not combine it with --export or --port.');
  // R12.5: --prune deletes on request only. --keep, --yes and --reports mean nothing without it.
  if ((options.keep !== undefined || options.yes || options.reports) && !options.prune) throw new Error('--keep, --yes and --reports need --prune.');
  if (options.prune && (options.publish !== undefined || options.export !== undefined || options.port !== undefined)) throw new Error('Use --prune alone. Do not combine it with --export, --port or --publish.');
  // R10.18 item 1 (#465): a side with `remote: true` gets a proxy only with `--live-remote`.
  if (options['live-remote'] && !options.live) throw new Error('--live-remote needs --live');
  if (options.keep !== undefined) options.keep = integer(options.keep, '--keep', 1, 100000);
  if (options.export && options.port !== undefined) throw new Error('Use --export or --port.');
  if (positions.length !== expected) throw new Error(`${command} requires ${expected} positional arguments`);
  if (command === 'perf' && options.targets && options.path) throw new Error('Use --targets or --path.');
  if (command === 'perf' && (!options.side || (!options.targets && !options.path))) throw new Error('perf requires --side and --targets');
  if (options.runs) options.runs = integer(options.runs, '--runs', 3, 5);
  if (options.retries !== undefined) options.retries = integer(options.retries, '--retries', 0, 2);
  if (options['form-factor'] && !['desktop', 'mobile'].includes(options['form-factor'])) throw new Error('Unknown performance form factor');
  if (options.throttling && !['simulated', 'devtools', 'provided'].includes(options.throttling)) throw new Error('Unknown performance throttling');
  if (command === 'capture' && !options.side) throw new Error('capture requires --side');
  if (command === 'import' && !options.side) throw new Error('import requires --side');
  if (command === 'diff' && !options.output) throw new Error('diff requires --output');
  // R11.32: `tests` takes one of --component ID, --page ID or --atlas. --atlas answers for the newest report only.
  if (command === 'tests' && [options.component, options.page, options.atlas].filter((value) => value !== undefined && value !== false).length !== 1) throw new Error('tests requires one of --component ID, --page ID or --atlas');
  if (command === 'tests' && options.atlas && options.last !== undefined) throw new Error('tests --atlas takes no --last. It answers for the newest report.');
  if (options.last !== undefined) options.last = integer(options.last, '--last', 1, 20);
  if (command === 'diff' && options.since === 'previous') throw new Error('diff --since takes a report file. after --delta finds the previous report of the store.');
  if (command === 'bundle' && Boolean(options.finding) !== Boolean(options.output)) throw new Error('bundle takes --finding and --output together. Without both, it lists the findings of the report.');
  // An absolute result (lint, a11y) may sit at target scope, so --viewport is optional for it (R9.9).
  // R6.41: `query --durations` reads the durations of each viewport from run.json. It takes no artifact.
  // R6.52: `query --components` reads the page to component map of the report. It is the one query that needs no target.
  if (command === 'query' && options.components && (options.durations || options.viewport !== undefined || options.artifact !== undefined || options['max-lines'] !== undefined || options.store !== undefined || options.config !== undefined)) throw new Error('query --components takes only --target, --component and --max-targets');
  if (command === 'query' && options.exceptions && (options.components || options.durations || options.target !== undefined || options.viewport !== undefined || options.artifact !== undefined || options['max-lines'] !== undefined || options.store !== undefined || options.config !== undefined || options.component !== undefined)) throw new Error('query --exceptions takes only --check and --max-targets');
  if (command === 'query' && options.near && (options.components || options.durations || options.exceptions || options.viewport !== undefined || options.artifact !== undefined || options.store !== undefined || options.config !== undefined || options.component !== undefined || options.check !== undefined)) throw new Error('query --near takes only --target, --kind, --within, --max-targets and --max-lines');
  if (command === 'query' && options.changes && Object.keys(options).some(name => !['changes', 'max-targets'].includes(name))) throw new Error('query --changes takes only --max-targets');
  if (command === 'query' && options.layer !== undefined && Object.keys(options).some(name => !['layer', 'max-targets', 'max-lines'].includes(name))) throw new Error('query --layer takes only --max-targets and --max-lines');
  if (command === 'query' && options.layer !== undefined && !['contrast', 'speed', 'readability', 'health'].includes(options.layer)) throw new Error('--layer must be contrast, speed, readability or health');
  if (command === 'query' && !options.near && (options.kind !== undefined || options.within !== undefined)) throw new Error('--kind and --within need --near');
  if (command === 'query' && options.near && options.kind !== undefined && !['speed', 'layout', 'contrast', 'pixel', 'standing'].includes(options.kind)) throw new Error('--kind must be speed, layout, contrast, pixel or standing');
  if (command === 'query' && options.exceptions && options.check === undefined) throw new Error('query --exceptions needs --check ID');
  if (command === 'query' && !options.exceptions && options.check !== undefined) throw new Error('--check needs --exceptions');
  if (command === 'query' && !options.components && !options.exceptions && !options.near && !options.layer && !options.changes && (options.component !== undefined || options['max-targets'] !== undefined)) throw new Error('--component and --max-targets need --components, --exceptions, --near, --changes or --layer');
  if (command === 'query' && options.component !== undefined && !/^[A-Za-z0-9_-]{1,64}$/.test(options.component)) throw new Error('--component must be a component ID: 1 to 64 letters, digits, _ and -');
  if (command === 'query' && options.durations && (!options.target || options.artifact !== undefined || options['max-lines'] !== undefined)) throw new Error('query --durations requires --target and takes no --artifact or --max-lines');
  if (command === 'query' && !options.durations && !options.components && !options.exceptions && !options.near && (options.store !== undefined || options.config !== undefined)) throw new Error('--store and --config need --durations');
  // R11.52: `query --artifact site-files` reads the project entry. It takes no target and no viewport.
  if (command === 'query' && options.artifact === 'site-files' && (options.target !== undefined || options.viewport !== undefined || options.durations || options.components)) throw new Error('query --artifact site-files takes only --max-lines');
  if (command === 'query' && !options.durations && !options.components && !options.exceptions && !options.near && !options.layer && !options.changes && options.artifact !== 'site-files' && (!options.target || (!options.viewport && !['lint', 'a11y'].includes(options.artifact)) || !['html', 'status', 'content', 'behavior', 'layout', 'lighthouse', ...LAYER_ARTIFACTS, 'lint', 'a11y'].includes(options.artifact))) throw new Error(`query requires --target, --artifact html|status|content|behavior|layout|lighthouse|${LAYER_ARTIFACTS.join('|')}|lint|a11y, and --viewport (optional for lint and a11y)`);
  // R9.15: `record-known --standing` takes its own flags. Without the switch, they are refused.
  const STANDING_ONLY = ['standing-file', 'max-ratio', 'max-size-delta', 'ref', 'owner', 'review-by', 'id'];
  if (command === 'record-known' && !options.standing && STANDING_ONLY.some(name => options[name] !== undefined)) throw new Error('--standing-file, --max-ratio, --max-size-delta, --ref, --owner, --review-by and --id need --standing.');
  if (command === 'record-known' && options.standing && (!options.target || !options.viewport || !options['max-ratio'] || !options.cause || !options.reason || !options.ref || !options.owner)) throw new Error('record-known --standing requires target, viewport, max-ratio, cause, reason, ref and owner');
  if (command === 'record-known' && !options.standing && (!options.config || !options.target || !options.viewport || !['screenshot', 'html', 'status', 'content'].includes(options.artifact) || !options.cause || !options.reason)) throw new Error('record-known requires config, target, viewport, artifact, cause, and reason');
  if (command === 'record-allowed' && (!options.target || !options.check || !options.reason || !options.owner)) throw new Error('record-allowed requires target, check, reason, and owner');
  if (command === 'record-decision' && (!options.target || !options.viewport || !options.part || !options.property || !['implement', 'report-only'].includes(options.decision) || !options.reason || !options.owner)) throw new Error('record-decision requires target, viewport, part, property, decision implement|report-only, reason, and owner');
  // R4.5: `capture` and `diff` take lists of ids. The same parser as the workflow commands checks them.
  if (['capture', 'diff', 'import'].includes(command)) for (const name of ['target', 'viewport']) if (options[name]) parseIdList(options[name], name);
  if (options.artifacts && options.artifacts.split(',').some(kind => !CAPTURE_ARTIFACTS.includes(kind))) throw new Error('Unknown capture artifact');
  if (options.checks && !(options.checks === 'none' && ['run', 'before', 'after'].includes(command))) {
    // R6.53: a group name expands here, so every later step reads check IDs only.
    const ids = expandCheckGroups(options.checks.split(','));
    if (ids.length > Object.keys(builtinChecks).length || new Set(ids).size !== ids.length || ids.some(id => !Object.hasOwn(builtinChecks, id))) throw new Error('Unknown or duplicate content check');
    options.checks = ids.join(',');
  }
  if (options['max-lines']) options.maxLines = integer(options['max-lines'], '--max-lines', 1, 100);
  if (options.within !== undefined) options.within = integer(options.within, '--within', 1, 50);
  if (options.kind && !(command === 'query' && options.near) && !PAIR_KINDS.includes(options.kind)) throw new Error('Unknown pair kind');
  if (options.filter && !['all', 'match', 'explained', 'unexplained', 'oracle', 'incomplete', 'availability'].includes(options.filter)) throw new Error('Unknown summary filter');
  if (options['max-targets']) options.maxTargets = integer(options['max-targets'], '--max-targets', 1, 1000);
  if (options.port) options.port = integer(options.port, '--port', 0, 65535);
  return { command, positions, options };
}
// capture, import and plain perf refresh the viewer when they wrote the default store (#312). diff refreshes it only when
// its --output is in reports/ of the default store (#566).
async function refreshLowLevel(result, options) {
  const { refreshDefaultStoreViewer } = await import('../workflow/index.js');
  return refreshDefaultStoreViewer(result, options.config ?? 'test-kit.config.json');
}
export async function dispatch({ command, positions, options }, dependencies = {}) {
  if (['run', 'before', 'after', 'report'].includes(command)) {
    const { runWorkflow } = await import('../workflow/index.js');
    return runWorkflow(command, options);
  }
  if (command === 'history' && options.prune) {
    // R12.5: read the store, remove only on --yes, and refresh the store viewer after a removal (R10.16).
    const { resolveStore, refreshViewerAfter } = await import('../workflow/index.js');
    const { pruneHistory, assertPlainStorePath } = await import('../history/prune.js');
    const { resolve, dirname } = await import('node:path');
    const store = resolveStore(options);
    await assertPlainStorePath(dirname(resolve(options.config ?? 'test-kit.config.json')), store);
    let knownPairKeys;
    if (options.reports === true) {
      // A report whose pair has a known difference stays, so the configuration must be readable (R12.5, item 8).
      const { readFile } = await import('node:fs/promises');
      const { knownPairKeysOf } = await import('../history/prune.js');
      let config;
      try { config = JSON.parse(await readFile(resolve(options.config ?? 'test-kit.config.json'), 'utf8')); }
      catch { throw new Error('The configuration is not readable, so its known differences are unknown. Nothing was removed.'); }
      knownPairKeys = knownPairKeysOf(config);
    }
    const result = await pruneHistory({ local: store, keep: options.keep, yes: options.yes === true, reports: options.reports === true, knownPairKeys });
    const changed = result.output.removed.length || result.output.failed || result.output.reports?.removed.length || result.output.reports?.failed;
    if (options.yes !== true || !changed) return result;
    return refreshViewerAfter(result, dependencies, result.output.store);
  }
  if (command === 'history' && options.publish !== undefined) {
    // Publish reads the store and writes nothing before its preflight passes (R10.12), so it does not call ensureStore.
    const { resolveStore } = await import('../workflow/index.js');
    const { publishHistory } = await import('../export/publish.js');
    const { resolve, dirname } = await import('node:path');
    const { DEFAULT_STORE, assertOutsideInputs } = await import('../config/store.js');
    const configDir = dirname(resolve(options.config ?? 'test-kit.config.json'));
    const local = resolveStore(options);
    const dir = resolve(configDir, options.publish);
    // R12.6: no output goes into `inputs/` of a store.
    assertOutsideInputs(dir, [resolve(configDir, DEFAULT_STORE), local], '--publish');
    const result = await publishHistory({ local, dir });
    return { output: { published: result.dir, reportCount: result.reportCount, runCount: result.runCount, unavailableReports: result.unavailable }, exitCode: 0, stderr: result.messages };
  }
  if (command === 'history') {
    const { ensureStore } = await import('../workflow/index.js');
    const { startHistory } = await import('../history/index.js');
    let outputDir;
    if (options.export) {
      // R12.6: no output goes into `inputs/` of a store. The check runs before the store is written.
      const { resolveStore } = await import('../workflow/index.js');
      const { resolve, dirname } = await import('node:path');
      const { DEFAULT_STORE, assertOutsideInputs } = await import('../config/store.js');
      const configDir = dirname(resolve(options.config ?? 'test-kit.config.json'));
      outputDir = resolve(configDir, options.export);
      assertOutsideInputs(outputDir, [resolve(configDir, DEFAULT_STORE), resolveStore(options)], '--export');
    }
    const local = await ensureStore(options);
    if (options.export) {
      const { exportHistory } = await import('../export/history.js');
      const result = await exportHistory({ local, outputDir });
      return { output: result, exitCode: 0 };
    }
    const result = await startHistory({ local, port: options.port ?? 0 });
    return { output: { url: result.origin, storePath: local }, exitCode: 0 };
  }
  if (command === 'note') {
    // R12.7: a note is a new file beside the run. It changes no evidence and no verdict.
    const { resolveStore } = await import('../workflow/index.js');
    const { addNote, listNotes, readBounded, MAX_NOTE_BYTES } = await import('../history/note.js');
    const { resolve, dirname } = await import('node:path');
    const configDir = dirname(resolve(options.config ?? 'test-kit.config.json'));
    const store = resolveStore(options);
    if (options.file === undefined) return { output: await listNotes({ configDir, store, run: positions[0] }), exitCode: 0 };
    let text;
    try { text = await readBounded(resolve(options.file), MAX_NOTE_BYTES); }
    catch (error) { throw new Error(`--file: ${error.code === 'ENOENT' ? 'the file does not exist.' : error.message}`); }
    return { output: await addNote({ configDir, store, run: positions[0], text }), exitCode: 0 };
  }
  if (command === 'perf') {
    const { runPerfCommand } = await import('./perf.js');
    const budgets = {};
    for (const item of options.budget?.split(',') ?? []) {
      const [metric, raw, extra] = item.split('=');
      if (extra !== undefined || !raw || Object.hasOwn(budgets, metric) || !Number.isFinite(Number(raw)) || Number(raw) < 0) throw new Error('Invalid performance budget');
      budgets[metric] = Number(raw);
    }
    if (options.ddev || options.store || options.path) {
      const { runProjectPerformance } = await import('../workflow/performance.js');
      return (dependencies.runProjectPerformance ?? runProjectPerformance)(options, budgets);
    }
    return refreshLowLevel(await (dependencies.runPerfCommand ?? runPerfCommand)({ configPath: options.config, side: options.side, targetIds: options.targets.split(','), label: options.label, runs: options.runs, formFactor: options['form-factor'], throttling: options.throttling, budgets, consent: options.consent ?? false, allowHighLoad: options['allow-high-load'] ?? false, failOnBudget: options['fail-on-budget'] ?? false }), options);
  }
  if (command === 'capture') {
    const capture = dependencies.capture ?? (await import('../capture/index.js')).capture;
    const { defaultStartedRefresh } = await import('../workflow/index.js');
    const started = await defaultStartedRefresh(options.config ?? 'test-kit.config.json', dependencies);
    let result;
    try {
      result = await capture({ configPath: options.config ?? 'test-kit.config.json', onStarted: started?.onStarted ?? null, side: options.side, label: options.label ?? '', artifacts: options.artifacts?.split(','), targets: options.target?.split(','), viewports: options.viewport?.split(','), packs: options.packs === true, retries: options.retries, keepExisting: options['keep-existing'] === true });
    } catch (error) { started?.failed(); throw error; }
    // R13.51: the output names a pack that did not run. A skipped pack is never reported as run.
    const packs = result.run.packs ? { packs: result.run.packs } : {};
    // R5.11: one stderr line when a capture stored lazy images that did not load. Stdout stays one JSON line.
    const { captureWarningLines } = await import('../report/warnings.js');
    // R5.16: one stderr line for each failed cell, at most 20.
    const { failedCellLines } = await import('../report/failures.js');
    const lines = [...captureWarningLines(result.run), ...failedCellLines(result.run)];
    // R5.13: the count of kept captures appears only above zero.
    const { keptCount } = await import('../capture/keep.js');
    const kept = keptCount(result.run) ? { kept: keptCount(result.run) } : {};
    const refreshed = await refreshLowLevel({ output: { id: result.run.id, state: result.run.state, manifestPath: result.manifestPath, ...packs, ...kept }, exitCode: result.run.state === 'complete' ? 0 : 1 }, options);
    return lines.length ? { ...refreshed, stderr: [...(refreshed.stderr ?? []), ...lines] } : refreshed;
  }
  if (command === 'import') {
    // R4.6: `files` reads images from the side root. `figma` downloads them. `claude-design` renders artboards on a loopback server.
    const { importDesign } = await import('../design/import.js');
    const result = await importDesign({ configPath: options.config ?? 'test-kit.config.json', side: options.side, label: options.label ?? '', targets: options.target?.split(','), viewports: options.viewport?.split(',') });
    return refreshLowLevel({ output: { id: result.run.id, state: result.run.state, images: result.run.captures.length, manifestPath: result.manifestPath }, exitCode: 0 }, options);
  }
  if (command === 'diff') {
    const { loadConfig } = await import('../config/index.js');
    // A test may pass `compareRuns`, as for `perf` and `capture`.
    const compareRuns = dependencies.compareRuns ?? (await import('../compare/runs.js')).compareRuns;
    const { resolve } = await import('node:path');
    const loaded = await loadConfig(options.config ?? 'test-kit.config.json');
    // R12.6: the comparison output never goes into `inputs/` of the default store.
    const { DEFAULT_STORE, assertOutsideInputs } = await import('../config/store.js');
    assertOutsideInputs(resolve(loaded.configDir, options.output), [resolve(loaded.configDir, DEFAULT_STORE)], '--output');
    // R9.12: read the allowlist before the comparison. A bad file fails the run before any report exists.
    const { allowlistPath, readAllowlist } = await import('../allowlist/file.js');
    const { entries: allowlistEntries } = await readAllowlist(allowlistPath({ configPath: options.config, override: options.allowlist }));
    // R9.14: read the decisions the same way. A bad file fails the run before any report exists.
    const { decisionsPath, readDecisions } = await import('../decisions/file.js');
    const { entries: decisionEntries } = await readDecisions(decisionsPath({ configPath: options.config, override: options.decisions }));
    // R9.15: read the standing known differences the same way. An entry must name configured sides.
    const { standingPath, readStanding } = await import('../standing/file.js');
    const { entries: standingEntries } = await readStanding(standingPath({ configPath: options.config, override: options.standing }), { sideIds: new Set(Object.keys(loaded.config.sides ?? {})) });
    // R9.22: with --since, read report A before the comparison, so a bad file fails before any report exists.
    let since;
    if (options.since !== undefined) {
      const { readReportFile, storeReportId } = await import('../delta/store.js');
      const { computeDelta } = await import('../delta/compute.js');
      const storePath = resolve(loaded.configDir, DEFAULT_STORE);
      const { report: reportA } = await readReportFile(options.since, { roots: [storePath, process.cwd()] });
      const reportId = storeReportId(options.since, storePath);
      since = (report) => computeDelta(reportA, report, { reportId });
    }
    const result = await compareRuns({ allowlistEntries, decisionEntries, standingEntries, runsRoot: loaded.runsRoot, runA: positions[0], runB: positions[1], outputDir: resolve(loaded.configDir, options.output), kind: options.kind, rules: loaded.config.rules, known_diffs: loaded.config.known_diffs, contentChecks: options.checks?.split(','), contentExpectedLanguage: loaded.config.content?.expectedLanguage, componentClassPrefix: loaded.config.components?.classPrefix, failOnBudget: options['fail-on-budget'] ?? false, filter: options.target || options.viewport ? { targets: options.target?.split(','), viewports: options.viewport?.split(',') } : undefined, ...(since ? { delta: since } : {}) });
    const output = { output: { reportPath: result.reportPath }, exitCode: result.exitCode ?? 0 };
    // #566: a report that diff writes into `reports/<id>/` of the default store refreshes the store viewer, so the Home
    // lists it. Any other --output folder is outside the store, and diff refreshes nothing (R10.16).
    const { DEFAULT_RUNS_ROOT } = await import('../config/store.js');
    const { dirname, join } = await import('node:path');
    const store = dirname(resolve(loaded.configDir, DEFAULT_RUNS_ROOT));
    if (loaded.runsRoot === join(store, 'runs') && dirname(resolve(loaded.configDir, options.output)) === join(store, 'reports')) return refreshLowLevel(output, options);
    return output;
  }
  if (command === 'tests') {
    const { testInventory } = await import('../query/inventory.js');
    const { pageInventory, atlasInventory } = await import('../query/atlas.js');
    if (options.atlas) return { output: await atlasInventory({ config: options.config, store: options.store }), exitCode: 0 };
    if (options.page !== undefined) return { output: await pageInventory({ page: options.page, config: options.config, store: options.store, last: options.last ?? 5 }), exitCode: 0 };
    return { output: await testInventory({ component: options.component, config: options.config, store: options.store, last: options.last ?? 5 }), exitCode: 0 };
  }
  if (command === 'delta') {
    const { queryDelta } = await import('../delta/query.js');
    return { output: await queryDelta(positions[0], { since: options.since, store: options.store, config: options.config }), exitCode: 0 };
  }
  if (command === 'status') {
    const { status } = await import('../status/index.js');
    // R11.20: a person stops --watch with an interrupt; it then exits 130.
    let stop = false;
    const onInterrupt = () => { stop = true; };
    if (options.watch) process.once('SIGINT', onInterrupt);
    try { return await status({ config: options.config, store: options.store, run: options.run, watch: options.watch === true }, { ...(dependencies.out ? { write: text => dependencies.out.write(text) } : {}), interrupted: () => stop }); }
    finally { process.off('SIGINT', onInterrupt); }
  }
  if (command === 'summary') {
    const { openForRead } = await import('../artifacts/open-file.js');
    const { summarizeReport } = await import('../query/summary.js');
    const handle = await openForRead(positions[0]);
    let bytes;
    try {
      const info = await handle.stat();
      // #349 item 1: a directory or another non-file gets its own message, not the size message.
      if (info.isDirectory()) throw new Error(`summary reads a report file, not a directory. Pass ${positions[0].replace(/[\/]+$/, '')}/report.json.`);
      if (!info.isFile()) throw new Error('summary reads a report file. The path is not a regular file.');
      if (info.size > 64 * 1024 * 1024) throw new Error('Report exceeds the size limit');
      const buffer = Buffer.alloc(info.size + 1);
      let length = 0;
      while (length < buffer.length) {
        const result = await handle.read(buffer, length, buffer.length - length, null);
        if (!result.bytesRead) break;
        length += result.bytesRead;
      }
      if (length > info.size) throw new Error('Report changes during reading');
      bytes = buffer.subarray(0, length);
    } finally { await handle.close(); }
    return { output: summarizeReport(JSON.parse(bytes), { maxTargets: options.maxTargets ?? 20, filter: options.filter ?? 'all', target: options.target }), exitCode: 0 };
  }
  if (command === 'record-allowed') {
    const { recordAllowed } = await import('../allowlist/record.js');
    return { output: await recordAllowed({ reportPath: positions[0], target: options.target, check: options.check, viewport: options.viewport, fingerprint: options.fingerprint, reason: options.reason, owner: options.owner, expires: options.expires, configPath: options.config, allowlist: options.allowlist }), exitCode: 0 };
  }
  if (command === 'record-decision') {
    const { recordDecision } = await import('../decisions/record.js');
    return { output: await recordDecision({ reportPath: positions[0], target: options.target, viewport: options.viewport, part: options.part, property: options.property, decision: options.decision, reason: options.reason, owner: options.owner, configPath: options.config, decisions: options.decisions }), exitCode: 0 };
  }
  if (command === 'record-known' && options.standing) {
    const { recordStanding } = await import('../standing/record.js');
    return { output: await recordStanding({ reportPath: positions[0], target: options.target, viewport: options.viewport, artifact: options.artifact, maxRatio: options['max-ratio'], maxSizeDelta: options['max-size-delta'], cause: options.cause, reason: options.reason, ref: options.ref, owner: options.owner, reviewBy: options['review-by'], id: options.id, configPath: options.config, standing: options['standing-file'] }), exitCode: 0 };
  }
  if (command === 'record-known') {
    const { recordKnown } = await import('../rules/record.js');
    return { output: await recordKnown({ reportPath: positions[0], configPath: options.config, target: options.target, viewport: options.viewport, artifact: options.artifact, cause: options.cause, reason: options.reason }), exitCode: 0 };
  }
  if (command === 'bundle') {
    const { writeBundle, listFindings } = await import('../export/bundle.js');
    if (!options.finding) return { output: await listFindings({ reportPath: positions[0] }), exitCode: 0 };
    const { resolve, dirname } = await import('node:path');
    const { DEFAULT_STORE, assertOutsideInputs } = await import('../config/store.js');
    const { realpath } = await import('node:fs/promises');
    // The real path of the nearest existing folder, plus the rest: a link in the path cannot hide inputs/.
    const real = async path => { try { return await realpath(path); } catch { const parent = dirname(path); return parent === path ? path : resolve(await real(parent), path.slice(parent.length).replace(/^[\\/]/, '')); } };
    // R12.6: no output goes into `inputs/` of the default store beside the config, also through a link.
    const store = resolve(dirname(resolve(options.config ?? 'test-kit.config.json')), DEFAULT_STORE);
    assertOutsideInputs(resolve(options.output), [store, await real(store)], '--output');
    assertOutsideInputs(await real(resolve(options.output)), [store, await real(store)], '--output');
    return { output: await writeBundle({ reportPath: positions[0], findingId: options.finding, output: options.output }), exitCode: 0 };
  }
  if (command === 'query') {
    if (options.layer) {
      const { queryLayer } = await import('../query/layer.js');
      return { output: await queryLayer(positions[0], { layer: options.layer, maxTargets: options.maxTargets ?? 20, maxLines: options.maxLines ?? 20 }), exitCode: 0 };
    }
    if (options.changes) {
      const { queryChanges } = await import('../query/changes.js');
      return { output: await queryChanges(positions[0], { maxTargets: options.maxTargets ?? 20 }), exitCode: 0 };
    }
    if (options.near) {
      const { queryNear } = await import('../query/near.js');
      return { output: await queryNear(positions[0], { target: options.target, kind: options.kind, within: options.within ?? 10, maxTargets: options.maxTargets ?? 50, maxLines: options.maxLines }), exitCode: 0 };
    }
    if (options.exceptions) {
      const { queryExceptions } = await import('../query/exceptions.js');
      return { output: await queryExceptions(positions[0], { check: options.check, maxTargets: options.maxTargets ?? 50 }), exitCode: 0 };
    }
    if (options.components) {
      const { queryComponents } = await import('../query/components.js');
      return { output: await queryComponents(positions[0], { target: options.target, component: options.component, maxTargets: options.maxTargets ?? 20 }), exitCode: 0 };
    }
    if (options.durations) {
      const { queryDurations } = await import('../query/durations.js');
      return { output: await queryDurations(positions[0], { target: options.target, viewport: options.viewport, store: options.store, config: options.config }), exitCode: 0 };
    }
    if (options.artifact === 'site-files') {
      const { querySiteFiles } = await import('../query/site-files.js');
      return { output: await querySiteFiles(positions[0], { maxLines: options.maxLines }), exitCode: 0 };
    }
    const { queryArtifact } = await import('../query/artifact.js');
    return { output: await queryArtifact(positions[0], { target: options.target, viewport: options.viewport, artifact: options.artifact, maxLines: options.maxLines }), exitCode: 0 };
  }
  const { serve, serveOutput } = await import('../server/serve.js');
  // R10.18: `--live` loads and validates the config as `capture` does. `--config` alone changes nothing.
  if (options.config !== undefined && !options.live) throw new Error('--config needs --live');
  let live = null;
  if (options.live) {
    const { loadConfig } = await import('../config/index.js');
    live = (await loadConfig(options.config ?? 'test-kit.config.json')).config;
  }
  const result = await serve({ reportPath: positions[0], port: options.port ?? 0, live, liveRemote: options['live-remote'] === true });
  return { output: serveOutput(result), exitCode: 0 };
}
const STORE_COMMANDS = ['run', 'before', 'after', 'report', 'history', 'note'];
const RUNSROOT_COMMANDS = ['capture', 'import', 'diff'];
// One line per invocation when the default store is in use and an old `.test-kit/` sits beside the config (#312).
async function legacyNotice({ command, options }) {
  try {
    const usesStore = STORE_COMMANDS.includes(command) || (command === 'perf' && (options.ddev || options.store || options.path));
    if (!usesStore && !RUNSROOT_COMMANDS.includes(command) && command !== 'perf') return null;
    const { resolve, dirname } = await import('node:path');
    const { readFile } = await import('node:fs/promises');
    const { legacyStoreNotice } = await import('../config/store.js');
    const configPath = resolve(options.config ?? 'test-kit.config.json');
    let explicit = options.store !== undefined;
    if (!usesStore && !explicit) {
      try { explicit = Object.hasOwn(JSON.parse(await readFile(configPath, 'utf8')), 'runsRoot'); } catch { return null; }
    }
    return await legacyStoreNotice(dirname(configPath), { explicit });
  } catch { return null; }
}
// Unit tests inject dispatch. Dependencies load only for the selected command.
export async function run(argv, { out, err }, version = '0.0.0', execute = dispatch) {
  if (!argv.length || argv.length === 1 && ['-h', '--help'].includes(argv[0])) { out.write(HELP); return 0; }
  if (argv.length === 1 && ['-v', '--version'].includes(argv[0])) { out.write(`${version}\n`); return 0; }
  // #564: a command, then only flags, then `--help` shows the help, so `record-known --standing --help` works as `record-known --help`.
  if (argv.length >= 2 && Object.hasOwn(COMMANDS, argv[0]) && ['-h', '--help'].includes(argv.at(-1)) && argv.slice(1, -1).every(arg => arg.startsWith('-'))) { out.write(HELP); return 0; }
  try {
    const parsed = parseCommand(argv);
    const notice = await legacyNotice(parsed);
    if (notice) err.write(`${notice}\n`);
    const result = await execute(parsed, { out });
    // R11.20: `status --watch` prints its NDJSON lines itself.
    if (!result.streamed) out.write(`${JSON.stringify(result.output)}\n`);
    for (const line of result.stderr ?? []) err.write(`${line}\n`);
    return result.exitCode;
  } catch (error) { err.write(`${error.message}\n`); return 1; }
}
