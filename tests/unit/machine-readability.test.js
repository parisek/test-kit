// The machine readability checks (R6.53 to R6.56, #528). Pure logic: no DOM, no browser, no network (R4.4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { builtinChecks, MACHINE_READABILITY, expandCheckGroups, CHECK_VERSION, READABLE_CHECK_VERSIONS } from '../../src/checks/index.js';
import { parseServerHtml, decodeText } from '../../src/checks/builtin/server-html.js';
import { wordShare } from '../../src/checks/builtin/text-without-js.js';
import { normalizeConfig } from '../../src/config/normalize.js';
import { parseCommand } from '../../src/cli/run.js';
import { compareContentArtifact } from '../../src/content/compare-artifact.js';
import { validateContentComparison } from '../../src/content/compare.js';
import { summarizeRunFeedback } from '../../src/workflow/feedback.js';

const doc = (text = 'Example site') => ({ schemaVersion: 1, extractorVersion: '1.1.0', source: 'settled-dom', title: 'Example', lang: 'en', text,
	headings: [{ level: 1, text: 'Example' }], images: [], links: [], omitted: { headings: 0, images: 0, links: 0, text: false } });
const ctx = (text, extra = {}) => ({ targetId: 'home', viewportId: 'desktop', serverHtml: { text }, origin: 'http://127.0.0.1:8000', pagePath: '/', ...extra });
const run = (id, html, extra = {}, value = doc()) => builtinChecks[id].check(value, ctx(html, extra));
const messages = (findings) => findings.map((item) => item.message);
const GOOD = '<!doctype html><html lang="en"><head><title>Example</title><meta name="description" content="An example page.">'
	+ '<link rel="canonical" href="/"><script type="application/ld+json">{"@context":"https://schema.org","@type":"WebSite","name":"Example"}</script></head>'
	+ '<body><header><a href="/about">About</a></header><main><h1>Example site</h1><label>Name <input type="text"></label>'
	+ '<label for="q">Search</label><input id="q" type="search"><button>Send</button><button aria-label="Close"></button>'
	+ '<button><img src="/x.png" alt="Menu"></button><input type="submit"><input type="hidden" name="token"></main></body></html>';

test('R6.53: the eight checks are content checks with basis absolute, and nothing selects them by default (R5.1)', () => {
	assert.deepEqual(MACHINE_READABILITY, ['meta-description', 'canonical', 'robots-noindex', 'json-ld', 'landmarks', 'button-link', 'control-label', 'text-without-js']);
	for (const id of MACHINE_READABILITY) {
		assert.equal(builtinChecks[id].basis, 'absolute', id);
		assert.deepEqual(builtinChecks[id].applies, { artifacts: ['content'] }, id);
		assert.deepEqual(run(id, GOOD), [], `${id} passes the good page`);
	}
	const base = { schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 1280, height: 900 }] };
	assert.deepEqual(normalizeConfig(base).checks, []);
	assert.equal(CHECK_VERSION, '1.2.0');
	assert.deepEqual(READABLE_CHECK_VERSIONS, ['1.0.0', '1.1.0', '1.2.0']);
});

test('R6.53: the group name expands in the configuration and in --checks, and needs the html artifact', () => {
	const base = { schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'home', kind: 'page', path: '/' }], viewports: [{ id: 'desktop', width: 1280, height: 900 }] };
	assert.deepEqual(expandCheckGroups(['lang', 'machine-readability']), ['lang', ...MACHINE_READABILITY]);
	assert.deepEqual(normalizeConfig({ ...base, artifacts: ['content', 'html'], checks: ['machine-readability', 'lang'] }).checks, [...MACHINE_READABILITY, 'lang']);
	assert.throws(() => normalizeConfig({ ...base, artifacts: ['content'], checks: ['machine-readability'] }), /require the html artifact as well as content/);
	assert.throws(() => normalizeConfig({ ...base, artifacts: ['content'], checks: ['canonical'] }), /require the html artifact/);
	assert.throws(() => normalizeConfig({ ...base, artifacts: ['content', 'html'], checks: ['machine-readability', 'canonical'] }), /unique/);
	assert.equal(parseCommand(['run', '--checks', 'machine-readability']).options.checks, MACHINE_READABILITY.join(','));
	assert.throws(() => parseCommand(['run', '--checks', 'machine-readability,json-ld']), /duplicate/);
	assert.throws(() => parseCommand(['run', '--checks', 'machine-readable']), /Unknown|unknown/);
});

test('R6.53: the tokenizer splits head and body as the HTML standard implies them', () => {
	const omitted = parseServerHtml('<title>T</title><meta name="description" content="x"><p>Body<meta name="description" content="y">');
	assert.deepEqual(omitted.head.metas.map((attrs) => attrs.content), ['x']);
	assert.deepEqual(omitted.metas.map((attrs) => attrs.content), ['x', 'y']);
	// A tracking image inside a head noscript does not end the head.
	const tracking = parseServerHtml('<head><noscript><img src="/pixel.gif"></noscript><link rel="canonical" href="/"></head><body><main>Text</main></body>');
	assert.equal(tracking.head.links.length, 1);
	assert.equal(tracking.elements.some((element) => element.name === 'img'), false);
	// The content of a body noscript is markup; script, style, template and comments are skipped; plaintext stops the scan.
	const body = parseServerHtml('<body><noscript><main>No JS</main></noscript><script>var a = "<main>";</script><style>main{}</style>'
		+ '<template><main></main></template><!-- <main> --><textarea><main></textarea><plaintext><main>');
	assert.deepEqual(body.elements.map((element) => element.name), ['body', 'noscript', 'main', 'script', 'style', 'textarea']);
	assert.equal(body.text.trim().replace(/\s+/g, ' '), 'No JS');
});

test('R6.56: the tokenizer decodes character references as the HTML standard does', () => {
	assert.equal(decodeText('a&amp;b &lt;c&gt; &nbsp;x &#x41;&#66; &#0; &#x80; &copy &notin; &noti; &unknown;'), 'a&b <c>  x AB � € © ∉ ¬i; &unknown;');
	assert.equal(parseServerHtml('<body><p>Fish &amp; chips</p></body>').text.trim(), 'Fish & chips');
	// Inline elements join a word as innerText does; other tags break it.
	assert.deepEqual(parseServerHtml('<body><p>Read <a href="/x">more</a>, Hel<b>lo</b><br>x<div>y</div></p>').text.split(/\s+/).filter(Boolean), ['Read', 'more,', 'Hello', 'x', 'y']);
});

test('R6.54: meta-description needs exactly one description with text in the head', () => {
	assert.deepEqual(messages(run('meta-description', '<head></head><body><meta name="description" content="Body"></body>')), ['The head of the server HTML has no meta description.']);
	assert.deepEqual(messages(run('meta-description', '<head><meta name="Description" content="a"><meta name="description" content="b"></head>')), ['The head of the server HTML has 2 meta descriptions.']);
	assert.deepEqual(messages(run('meta-description', '<head><meta name="description" content="  "></head>')), ['The meta description of the server HTML is empty.']);
});

test('R6.54: canonical is optional, unique and parses against the side origin and target path', () => {
	assert.deepEqual(run('canonical', '<head></head>'), []);
	assert.deepEqual(run('canonical', '<head><link rel="canonical" href="page?x=1"></head>', { pagePath: '/a/b' }), []);
	assert.deepEqual(messages(run('canonical', '<head><link rel="canonical" href="/a"><link rel="Canonical alternate" href="/b"></head>')), ['The head of the server HTML has 2 canonical links.']);
	assert.deepEqual(messages(run('canonical', '<head><link rel="canonical" href=""></head>')), ['The canonical link of the server HTML has an empty href.']);
	assert.deepEqual(messages(run('canonical', '<head><link rel="canonical" href="http://[bad"></head>')), ['The canonical link of the server HTML is not a valid URL.']);
	// A canonical link in the body does not count.
	assert.deepEqual(run('canonical', '<body><link rel="canonical" href=""><link rel="canonical" href=""></body>'), []);
});

test('R6.54: robots-noindex reads robots and googlebot meta anywhere, as a warning', () => {
	const found = run('robots-noindex', '<head><meta name="robots" content="index, follow"></head><body><meta name="GoogleBot" content="NoIndex,nofollow"><meta name="robots" content="none"></body>');
	assert.deepEqual(found.map((item) => [item.severity, item.evidence.name]), [['warning', 'googlebot'], ['warning', 'robots']]);
	assert.deepEqual(run('robots-noindex', '<meta name="bingbot" content="noindex"><meta name="robots" content="noindexing">'), []);
});

test('R6.54: json-ld checks each script and names only the index and the error', () => {
	const scripts = [
		'{"@context":"https://schema.org","@type":"Thing"}', '{bad', '"text"', '[{"@context":"x","@type":"A"},{"@type":"B"}]',
		'{"@context":"x","name":"No type"}', '{"@context":"x","@graph":[{"@type":"A"},{"name":"b"}]}', '{"@context":"x","@graph":[{"@type":"A"}]}', '[]',
		`{"@context":"x","@type":"A","pad":"${'x'.repeat(256 * 1024)}"}`];
	const findings = run('json-ld', `<head>${scripts.map((text) => `<script type="application/ld+json">${text}</script>`).join('')}</head>`);
	assert.deepEqual(findings.map((item) => [item.evidence.script, item.evidence.error]), [
		[1, 'The script is not valid JSON.'], [2, 'The script is not an object or a list of objects.'], [3, 'A top-level object has no @context.'],
		[4, 'A top-level object has no @type.'], [5, 'An item of @graph has no @type.'], [7, 'The script is not an object or a list of objects.'], [8, 'The script is above 256 KiB.']]);
	assert.ok(findings.every((item) => JSON.stringify(item).length < 1000), 'no finding holds the script text');
	const many = run('json-ld', `<head>${'<script type="application/ld+json">{"@context":"x","@type":"A"}</script>'.repeat(22)}</head>`);
	assert.deepEqual(many.map((item) => item.evidence.omitted), [2]);
});

test('R6.55: landmarks needs one visible main in the body', () => {
	assert.deepEqual(messages(run('landmarks', '<body><div>No main</div></body>')), ['The body of the server HTML has no main landmark.']);
	assert.deepEqual(messages(run('landmarks', '<body><main></main><div role="Main"></div></body>')), ['The body of the server HTML has 2 main landmarks.']);
	assert.deepEqual(run('landmarks', '<body><main></main><main hidden></main><div hidden><main></main></div></body>'), []);
	// A hidden ancestor with no end tag cannot be decided: one review finding, never a guess (R8.14).
	const open = run('landmarks', '<body><main></main><section hidden><main></main></body>');
	assert.deepEqual(open.map((item) => [item.severity, item.evidence.needsReview]), [['warning', true]]);
});

test('R6.55: button-link finds elements that act as buttons', () => {
	const html = '<body><main><a href="#">A</a><a href="  JavaScript:void(0)">B</a><a onclick="go()">C</a><a>Anchor</a><a href="#top">Top</a>'
		+ '<a href="#" role="button">D</a><div onclick="x()">E</div><span onclick="x()" role="link">F</span><p onclick="x()">G</p>'
		+ '<div hidden><a href="#">H</a></div></main></body>';
	assert.deepEqual(messages(run('button-link', html)), ['A link to # acts as a button.', 'A javascript: link acts as a button.', 'A link with no href acts as a button.', 'A div with onclick and no role acts as a button.']);
	const many = run('button-link', `<body>${'<a href="#">x</a>'.repeat(60)}</body>`);
	assert.equal(many.length, 50);
	assert.deepEqual(many[49].evidence, { truncated: true, omitted: 11 });
});

test('R6.55: control-label needs a name for each control, button and image input', () => {
	const html = '<body><input type="text" name="a"><input type="email" aria-label="Email"><input aria-labelledby="l"><input title="T">'
		+ '<label for="c">C</label><input id="c"><select></select><textarea></textarea><button></button><button title="t"></button>'
		+ '<button><img alt=""></button><input type="image" src="/go.png"><input type="image" alt="Go"><input type="checkbox" hidden></body>';
	assert.deepEqual(messages(run('control-label', html)), ['A input has no name in the server HTML.', 'A select has no name in the server HTML.', 'A textarea has no name in the server HTML.',
		'A button has no text or name in the server HTML.', 'A button has no text or name in the server HTML.', 'An image input has no alt text in the server HTML.']);
	// An enclosing label with no end tag cannot be decided.
	const open = run('control-label', '<body><div><label>Name <input type="text"></div></body>');
	assert.deepEqual(open.map((item) => item.evidence.needsReview), [true]);
});

test('R6.56: text-without-js compares the words of the server body with the settled text', () => {
	assert.deepEqual(wordShare('a b b', 'A b b b c'), { serverWords: 3, settledWords: 5, sharedWords: 3, share: 0.6, server: new Map([['a', 1], ['b', 2]]) });
	const settled = ['Example site', ...Array.from({ length: 6 }, (_, line) => Array.from({ length: 10 }, (_, word) => `w${line}x${word}`).join(' '))].join('\n');
	assert.deepEqual(run('text-without-js', '<body><main><h1>Example site</h1></main></body>', {}, doc(settled.split('\n')[0])), []);
	const [found] = run('text-without-js', '<body><main><h1>Example site</h1></main><script>document.write("w0x0")</script></body>', {}, doc(settled));
	assert.equal(found.severity, 'warning');
	assert.deepEqual({ ...found.evidence, lines: found.evidence.lines.length }, { serverWords: 2, settledWords: 62, sharedWords: 2, share: 0.032, lines: 6 });
	// Text under a hidden element without its end tag cannot be decided: a review warning, never a guess (R6.53).
	const words = Array.from({ length: 80 }, (_, index) => `v${index}`).join(' ');
	const [open] = run('text-without-js', `<body><ul><li hidden>Old<li>${words}</ul></body>`, {}, doc(words));
	assert.deepEqual([open.severity, open.evidence], ['warning', { needsReview: true, element: 'li' }]);
	assert.deepEqual(run('text-without-js', `<body><ul><li hidden>Old</li><li>${words}</ul></body>`, {}, doc(words)), []);
	const enough = Array.from({ length: 60 }, (_, index) => `w${index}`).join(' ');
	assert.deepEqual(run('text-without-js', `<body>${enough}</body>`, {}, doc(enough)), []);
	const cut = run('text-without-js', '<body></body>', {}, { ...doc(enough), omitted: { headings: 0, images: 0, links: 0, text: true } });
	assert.equal(cut[0].evidence.settledCut, true);
});

test('R6.53: the tokenizer stays linear with many unclosed or nested elements', () => {
	// Valid HTML may leave out end tags; site HTML is untrusted, so the read must not grow with the square of the size.
	for (const html of ['<body><table>' + '<tr><td>a<td>b<td>c<td>d'.repeat(20000), '<body>' + '<div>'.repeat(400000), '<body>' + '<label hidden><span>'.repeat(100000) + '<input>',
		'<body>' + '<div>'.repeat(200000) + '</x>'.repeat(200000)]) {
		const started = performance.now();
		parseServerHtml(html);
		assert.ok(performance.now() - started < 10000, `${html.slice(0, 30)}: ${Math.round(performance.now() - started)} ms`);
	}
});

test('R6.53: a head noscript without its end tag ends at the body start tag or the head end tag', () => {
	assert.deepEqual(run('landmarks', '<head><noscript><img src="/x.gif"></head><body><main>x</main></body>'), []);
	assert.deepEqual(run('landmarks', '<head><noscript><img src="/x.gif"></head><main>x</main>'), []);
	assert.equal(parseServerHtml('<head><noscript><link rel="x"><body><p>Text</p>').text.trim(), 'Text');
	// A very long tag name is cut in the evidence and the message (R6.53).
	const [long] = run('landmarks', `<body><main></main><div hidden><${'x'.repeat(1000)} role="main"></body>`);
	assert.ok(long.message.length < 500 && long.evidence.element.length <= 300);
});

test('R6.55: hidden content names no control', () => {
	assert.deepEqual(messages(run('control-label', '<body><button><span hidden>Go</span></button><button><span hidden><img alt="Go"></span></button><button><img hidden alt="Go"></button></body>')),
		['A button has no text or name in the server HTML.', 'A button has no text or name in the server HTML.', 'A button has no text or name in the server HTML.']);
	assert.deepEqual(messages(run('control-label', '<body><div hidden><label for="q">Search</label></div><input id="q"></body>')), ['A input has no name in the server HTML.']);
	// A button start tag closes an open button, as the HTML parser does.
	assert.deepEqual(run('control-label', '<body><button>One<button>Two</button></body>'), []);
});

test('R6.53: a side without usable server HTML gives one incomplete finding with the reason', () => {
	for (const id of MACHINE_READABILITY) {
		const findings = builtinChecks[id].check(doc(), { targetId: 'home', viewportId: 'desktop', serverHtml: { reason: 'The response is not HTML.' } });
		assert.deepEqual(findings.map((item) => [item.severity, item.evidence.state, item.evidence.reason]), [['info', 'incomplete', 'The response is not HTML.']], id);
		assert.equal(builtinChecks[id].check(doc(), { targetId: 'home' })[0].evidence.state, 'incomplete', id);
	}
});

test('R6.53: compareContentArtifact gives the stored html artifact of each side to the checks', async () => {
	const root = await mkdtemp(join(tmpdir(), 'tk-machine-'));
	try {
		const base = { schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'home', kind: 'page', path: '/' }],
			viewports: [{ id: 'desktop', width: 1280, height: 900 }], artifacts: ['content', 'html'], checks: ['machine-readability'] };
		const settings = normalizeConfig(base);
		const side = async (id, html, { statusCode = 200, contentType = 'text/html; charset=utf-8', state = 'captured' } = {}) => {
			const dir = join(root, 'runs', id);
			await mkdir(join(dir, 'content', 'home'), { recursive: true }); await mkdir(join(dir, 'html', 'home'), { recursive: true });
			await writeFile(join(dir, 'content', 'home', 'desktop.json.gz'), gzipSync(JSON.stringify(doc())));
			await writeFile(join(dir, 'html', 'home', 'desktop.txt'), html);
			const content = { kind: 'content', tool: 'test-kit-content', version: '1.1.0', settingsHash: 'sha256:' + 'a'.repeat(64), browserVersion: 'chromium 1', state: 'captured', path: 'content/home/desktop.json.gz' };
			const htmlIndex = { kind: 'html', tool: 'playwright', version: '1', settingsHash: 'sha256:' + 'b'.repeat(64), browserVersion: 'chromium 1', contentType, state, path: 'html/home/desktop.txt' };
			const capture = { targetId: 'home', viewportId: 'desktop', state: 'captured', ...(statusCode === null ? {} : { statusCode }), artifacts: { content, html: htmlIndex } };
			return { run: { id, side: 'local', settings, captures: [capture] }, capture };
		};
		const compare = async (a, b, name) => {
			const output = join(root, name);
			const result = await compareContentArtifact({ a: a.run, b: b.run, ac: a.capture, bc: b.capture, runsRoot: join(root, 'runs'), output, targetId: 'home', viewportId: 'desktop' });
			return { result, detail: validateContentComparison(JSON.parse(await readFile(join(output, result.artifact.diff.src), 'utf8'))) };
		};
		const good = await side('good', GOOD);
		const pass = await compare(good, good, 'pass');
		assert.equal(pass.result.artifact.state, 'complete');
		assert.deepEqual(pass.result.findings, []);
		assert.equal(pass.detail.checkVersion, CHECK_VERSION);
		const bad = await side('bad', GOOD.replace('<meta name="description" content="An example page.">', ''));
		const fail = await compare(good, bad, 'fail');
		assert.deepEqual(fail.result.findings.map((item) => item.checkId), ['meta-description']);
		for (const [name, options] of [['error', { statusCode: 500 }], ['nostatus', { statusCode: null }], ['json', { contentType: 'application/json' }], ['failed', { state: 'failed' }]]) {
			const broken = await side(name, GOOD, options);
			const out = await compare(good, broken, `out-${name}`);
			assert.equal(out.result.artifact.state, 'missing', name);
			assert.deepEqual(out.result.findings, [], name);
			assert.ok(out.detail.checks.every((check) => check.b.state === 'incomplete'), name);
		}
		// An expected error status reads the body (R8.17).
		const gone = await side('gone', GOOD, { statusCode: 410 });
		gone.run.settings = normalizeConfig({ ...base, targets: [{ id: 'home', kind: 'page', path: '/', expectStatus: 410 }] });
		const expected = await compare(gone, gone, 'gone');
		assert.equal(expected.result.artifact.state, 'complete');
	} finally { await rm(root, { recursive: true, force: true }); }
});

test('R6.53: run feedback gives the stored html artifact of the cell to the checks', async () => {
	const root = await mkdtemp(join(tmpdir(), 'tk-machine-run-'));
	try {
		const settings = normalizeConfig({ schemaVersion: 1, sides: { local: { origin: 'http://127.0.0.1:8000' } }, targets: [{ id: 'home', kind: 'page', path: '/' }],
			viewports: [{ id: 'desktop', width: 1280, height: 900 }], artifacts: ['content', 'html'], checks: ['machine-readability'] });
		const dir = join(root, 'runs', 'run-1');
		await mkdir(join(dir, 'content', 'home'), { recursive: true }); await mkdir(join(dir, 'html', 'home'), { recursive: true });
		await writeFile(join(dir, 'content', 'home', 'desktop.json.gz'), gzipSync(JSON.stringify(doc())));
		await writeFile(join(dir, 'html', 'home', 'desktop.txt'), GOOD.replace('<meta name="description" content="An example page.">', ''));
		const content = { kind: 'content', tool: 'test-kit-content', version: '1.1.0', settingsHash: 'sha256:' + 'a'.repeat(64), browserVersion: 'chromium 1', state: 'captured', path: 'content/home/desktop.json.gz' };
		const html = { kind: 'html', tool: 'playwright', version: '1', settingsHash: 'sha256:' + 'b'.repeat(64), browserVersion: 'chromium 1', contentType: 'text/html', state: 'captured', path: 'html/home/desktop.txt' };
		const run = { id: 'run-1', side: 'local', state: 'complete', settings, captures: [{ targetId: 'home', viewportId: 'desktop', state: 'captured', statusCode: 200, artifacts: { content, html } }] };
		const feedback = await summarizeRunFeedback(run, join(root, 'runs'), { persist: false });
		assert.equal(feedback.state, 'complete');
		assert.deepEqual(feedback.findings.map((item) => item.checkId), ['meta-description']);
	} finally { await rm(root, { recursive: true, force: true }); }
});
