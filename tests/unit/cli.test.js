import test from 'node:test';
import assert from 'node:assert/strict';
import { run, COMMANDS, parseCommand } from '../../src/cli/run.js';

const sink = () => { let text = ''; return { write: (chunk) => { text += chunk; }, get text() { return text; } }; };

test('help lists every command', async () => {
	const out = sink();
	assert.equal(await run(['--help'], { out, err: sink() }), 0);
	for (const name of Object.keys(COMMANDS)) assert.match(out.text, new RegExp(`\\b${name}\\b`));
});

test('the help says what --store takes, with the exception of status and query --durations (R12.1, R6.41, #689)', async () => {
	const out = sink();
	await run(['--help'], { out, err: sink() });
	const line = out.text.split('\n').find((text) => text.startsWith('  --store PATH '));
	assert.match(line, /relative to the folder of the config file/);
	assert.match(line, /status and query --durations read it from the working directory/);
});

test('no argument prints the help', async () => {
	const out = sink();
	assert.equal(await run([], { out, err: sink() }), 0);
	assert.match(out.text, /Usage: test-kit/);
});

test('version prints the version', async () => {
	const out = sink();
	assert.equal(await run(['--version'], { out, err: sink() }, '1.2.3'), 0);
	assert.equal(out.text, '1.2.3\n');
});

test('an unknown command is a usage error', async () => {
	const err = sink();
	assert.equal(await run(['nope'], { out: sink(), err }), 1);
	assert.match(err.text, /Unknown command: nope/);
});

test('capture without a side fails before dispatch', async () => {
	const err = sink();
	assert.equal(await run(['capture'], { out: sink(), err }), 1);
	assert.match(err.text, /requires --side/);
});

test('strict flags reject duplicates, unsupported flags and numeric errors', () => {
  for (const args of [['serve', 'report', '--port', 'NaN'], ['serve', 'report', '--port', '65536'], ['summary', 'report', '--max-targets', '0'], ['capture', '--side', 'local', '--side', 'other'], ['capture', '--side'], ['capture', '--side', 'local', '--unknown', 'value'], ['diff', 'a', 'b'], ['summary', 'report', 'extra']]) assert.throws(() => parseCommand(args));
});

test('command parsing keeps explicit configuration and scoped queries', () => {
  assert.equal(parseCommand(['capture', '--side', 'local', '--label', 'Before']).options.label, 'Before');
  assert.equal(parseCommand(['summary', 'report.json', '--max-targets', '3', '--filter', 'unexplained']).options.maxTargets, 3);
  assert.equal(parseCommand(['serve', 'report.json', '--port', '0']).options.port, 0);
});

test('JSON output preserves an operational failure exit', async () => {
  const out = sink();
  const code = await run(['capture', '--side', 'local'], { out, err: sink() }, '0.1.0', async request => {
    assert.equal(request.options.side, 'local');
    return { output: { state: 'partial' }, exitCode: 1 };
  });
  assert.equal(code, 1);
  assert.deepEqual(JSON.parse(out.text), { state: 'partial' });
});

test('pixel differences do not change successful command exit codes', async () => {
  assert.equal(await run(['diff', 'a', 'b', '--output', 'report'], { out: sink(), err: sink() }, '0.1.0', async () => ({ output: { ratio: 100 }, exitCode: 0 })), 0);
});

test('dispatch failures become concise operational errors', async () => {
  const err = sink();
  assert.equal(await run(['serve', 'report.json'], { out: sink(), err }, '0.1.0', async () => { throw new Error('Report is missing'); }), 1);
  assert.equal(err.text, 'Report is missing\n');
});

test('record-known requires exact selectors and explicit evidence text', () => {
  const args = ['record-known', 'report.json', '--config', 'config.json', '--target', 'home', '--viewport', 'wide', '--artifact', 'html', '--cause', 'expected', '--reason', 'Observed difference'];
  assert.equal(parseCommand(args).command, 'record-known');
  assert.throws(() => parseCommand(args.slice(0, -2)), /requires/);
  assert.equal(parseCommand(args.map(value => value === 'html' ? 'status' : value)).options.artifact, 'status');
  assert.throws(() => parseCommand(args.map(value => value === 'html' ? 'lighthouse' : value)), /requires/);
});

test('performance selection and budget flags are explicit and scoped', () => {
  const parsed = parseCommand(['perf', '--side', 'local', '--targets', 'home', '--runs', '3', '--consent', '--fail-on-budget']);
  assert.equal(parsed.options.runs, 3);
  assert.equal(parsed.options.consent, true);
  assert.equal(parsed.options['fail-on-budget'], true);
  assert.throws(() => parseCommand(['perf', '--side', 'local']), /targets/);
  assert.throws(() => parseCommand(['perf', '--side', 'local', '--targets', 'home', '--runs', '1']), /3..5/);
});

test('scoped workflow options stay explicit and action-specific', () => {
  const request = parseCommand(['run', '--target', 'home', '--suite', 'behavior', '--contracts', 'navigation', '--ddev', '--store', '.test-kit']);
  assert.equal(request.options.ddev, true);
  assert.equal(request.options.contracts, 'navigation');
  assert.throws(() => parseCommand(['history', '--target', 'home']));
  assert.throws(() => parseCommand(['report', '--suite', 'content']));
  assert.throws(() => parseCommand(['run', '--checks', 'unknown']));
});

test('run takes --artifacts, before and after do not (R5.20, #443)', () => {
  assert.equal(parseCommand(['run', '--side', 'local', '--target', 'home', '--checks', 'expect-text', '--artifacts', 'content']).options.artifacts, 'content');
  assert.throws(() => parseCommand(['run', '--artifacts', 'pdf']), /Unknown capture artifact/);
  for (const command of ['before', 'after']) assert.throws(() => parseCommand([command, '--artifacts', 'content']), /Unknown option/);
});

test('project performance routing keeps low-level requirements compatible', () => {
  assert.throws(() => parseCommand(['perf', '--side', 'local', '--ddev']));
  assert.equal(parseCommand(['perf', '--side', 'local', '--ddev', '--targets', 'home']).options.ddev, true);
  assert.equal(parseCommand(['perf', '--side', 'local', '--path', '/example']).options.path, '/example');
  assert.throws(() => parseCommand(['perf', '--side', 'local', '--targets', 'home', '--path', '/example']));
  assert.equal(parseCommand(['run', '--suite', 'content', '--checks', 'none']).options.checks, 'none');
});

test('static export is explicit and does not combine with a listening port', () => {
  assert.equal(parseCommand(['report', '--export', 'exports/pair']).options.export, 'exports/pair');
  assert.equal(parseCommand(['history', '--export', 'exports/history']).options.export, 'exports/history');
  assert.throws(() => parseCommand(['report', '--export', 'out', '--port', '0']));
  assert.throws(() => parseCommand(['history', '--export', 'out', '--port', '1234']));
  assert.throws(() => parseCommand(['run', '--export', 'out']));
});

// #349 item 1: `summary DIR` names the report file, not the size limit.
test('summary of a directory asks for report.json, not the size limit (#349)', async () => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'test-kit-summary-'));
  try {
    const err = sink();
    assert.equal(await run(['summary', `${dir}/`], { out: sink(), err }), 1);
    assert.equal(err.text, `summary reads a report file, not a directory. Pass ${dir}/report.json.\n`);
    assert.doesNotMatch(err.text, /size limit/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('summary of a path that is not a regular file says so (#349)', { skip: process.platform === 'win32' }, async () => {
  const err = sink();
  assert.equal(await run(['summary', '/dev/null'], { out: sink(), err }), 1);
  assert.equal(err.text, 'summary reads a report file. The path is not a regular file.\n');
});

test('a command with switches and then --help shows the help (#564)', async () => {
	const out = sink();
	assert.equal(await run(['record-known', '--standing', '--help'], { out, err: sink() }), 0);
	assert.match(out.text, /record-known REPORT --standing/);
	// A value before --help is not a switch: the command parses as before and fails on the unknown option.
	const err = sink();
	assert.equal(await run(['record-known', 'report.json', '--help'], { out: sink(), err }), 1);
});
