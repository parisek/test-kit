// The setup script of the cloud environment links the pinned browser revision to the present one (issue #490).
// Runs the script on a temporary copy: no network, no browser. All tests but one use --browsers-only, so no npm runs.
// The test of the installs runs the full script with a fake npm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, lstatSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../../', import.meta.url).pathname;
const hasBash = (() => { try { execFileSync('bash', ['-c', 'true']); return true; } catch { return false; } })();

function setup({ pinned = 1254, present = [1243], real = [] } = {}) {
	const dir = mkdtempSync(join(tmpdir(), 'cloud-setup-'));
	mkdirSync(join(dir, 'scripts/process'), { recursive: true });
	copyFileSync(join(root, 'scripts/process/cloud-setup.sh'), join(dir, 'scripts/process/cloud-setup.sh'));
	mkdirSync(join(dir, 'node_modules/playwright-core'), { recursive: true });
	writeFileSync(join(dir, 'node_modules/playwright-core/browsers.json'), JSON.stringify({ browsers: [
		{ name: 'chromium', revision: String(pinned) },
		{ name: 'chromium-headless-shell', revision: String(pinned) },
		{ name: 'firefox', revision: '1500' },
	] }));
	const browsers = join(dir, 'browsers');
	for (const rev of present) for (const name of ['chromium', 'chromium_headless_shell']) mkdirSync(join(browsers, `${name}-${rev}`), { recursive: true });
	for (const rev of real) mkdirSync(join(browsers, `chromium-${rev}`), { recursive: true });
	const run = () => execFileSync('bash', [join(dir, 'scripts/process/cloud-setup.sh'), '--browsers-only'], { env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsers }, encoding: 'utf8' });
	return { dir, browsers, run };
}

test('links the pinned revision to the newest present revision, for both chromium folders', { skip: !hasBash && 'no bash' }, () => {
	const { dir, browsers, run } = setup({ present: [1200, 1243] });
	try {
		const out = run();
		assert.match(out, /linked chromium-1254 to chromium-1243/);
		assert.equal(readlinkSync(join(browsers, 'chromium-1254')), join(browsers, 'chromium-1243'));
		assert.equal(readlinkSync(join(browsers, 'chromium_headless_shell-1254')), join(browsers, 'chromium_headless_shell-1243'));
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a second run changes nothing (idempotent)', { skip: !hasBash && 'no bash' }, () => {
	const { dir, run } = setup();
	try {
		run();
		const out = run();
		assert.match(out, /chromium-1254 is present/);
		assert.doesNotMatch(out, /linked/);
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a real folder of the pinned revision is never replaced', { skip: !hasBash && 'no bash' }, () => {
	const { dir, browsers, run } = setup({ real: [1254] });
	try {
		run();
		assert.ok(lstatSync(join(browsers, 'chromium-1254')).isDirectory());
		assert.ok(!lstatSync(join(browsers, 'chromium-1254')).isSymbolicLink());
		assert.deepEqual(readdirSync(join(browsers, 'chromium-1254')), [], 'no link inside the real folder');
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

test('without a browser folder the script exits 0 and says why', { skip: !hasBash && 'no bash' }, () => {
	const { dir } = setup();
	try {
		const out = execFileSync('bash', ['-c', `"${join(dir, 'scripts/process/cloud-setup.sh')}" --browsers-only 2>&1`], { env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: join(dir, 'missing') }, encoding: 'utf8' });
		assert.match(out, /no browser folder/);
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a dangling link at the pinned name is replaced', { skip: !hasBash && 'no bash' }, () => {
	const { dir, browsers, run } = setup();
	try {
		symlinkSync(join(browsers, 'chromium-1100'), join(browsers, 'chromium-1254'));
		const out = run();
		assert.match(out, /linked chromium-1254 to chromium-1243/);
		assert.equal(readlinkSync(join(browsers, 'chromium-1254')), join(browsers, 'chromium-1243'));
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

test('a link or a non-numeric folder is not taken as the present revision', { skip: !hasBash && 'no bash' }, () => {
	const { dir, browsers, run } = setup({ present: [1243] });
	try {
		mkdirSync(join(browsers, 'chromium-9999x'));
		mkdirSync(join(browsers, 'chromium-2000-old'));
		symlinkSync(join(browsers, 'chromium-1243'), join(browsers, 'chromium-5000'));
		run();
		assert.equal(readlinkSync(join(browsers, 'chromium-1254')), join(browsers, 'chromium-1243'));
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

test('installs the same packages as `setup` in .agent/project.conf, without install scripts', { skip: !hasBash && 'no bash' }, () => {
	const { dir, browsers } = setup();
	try {
		// A fake npm writes its arguments, one call for each line.
		const bin = join(dir, 'bin');
		const calls = join(dir, 'calls');
		mkdirSync(bin);
		writeFileSync(join(bin, 'npm'), '#!/bin/sh\necho "$@" >> "$NPM_CALLS"\n', { mode: 0o755 });
		execFileSync('bash', [join(dir, 'scripts/process/cloud-setup.sh')], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, NPM_CALLS: calls, PLAYWRIGHT_BROWSERS_PATH: browsers }, encoding: 'utf8' });
		const ran = readFileSync(calls, 'utf8').trim().split('\n');
		for (const call of ran) assert.match(call, /(?:^|\s)ci(?:\s.*)?\s--ignore-scripts(?:\s|$)/);
		// The package folder of an npm call. The root has none.
		const folder = (call) => /--prefix (\S+)/.exec(call)?.[1] ?? '.';
		const conf = /^setup = (.+)$/m.exec(readFileSync(join(root, '.agent/project.conf'), 'utf8'))[1];
		assert.deepEqual(ran.map(folder), conf.split(' && ').map(folder));
	} finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the script calls no find and no sort -V (GNU-only options; the owner machine is macOS)', () => {
	const script = readFileSync(join(root, 'scripts/process/cloud-setup.sh'), 'utf8').replace(/^\s*#.*$/gm, '');
	assert.doesNotMatch(script, /(?:^|[\s;|&(])find\s/m);
	assert.doesNotMatch(script, /sort\s+-V/);
});
