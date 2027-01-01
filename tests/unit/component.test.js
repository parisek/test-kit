import test from 'node:test';
import assert from 'node:assert/strict';
import {
	componentMatch, componentEntries, contractClass, runStrip, stripSentence, stripChanges, componentClass, componentTypeClass,
	componentTests, componentSetUp, mapRows, mapSides, usedOn, inMap,
} from '../../src/report/component.js';

const ID = (second) => `2026-12-18T10-00-${String(second).padStart(2, '0')}-000Z-1-abcdef0`;
const complete = { state: 'complete' };

function report({ entries, findings = [], checks = {} } = {}) {
	return {
		schemaVersion: 4, pair: { kind: 'update', aRunId: 'a', bRunId: 'b' },
		runs: [{ id: 'a', side: 'local' }, { id: 'b', side: 'stage' }],
		meta: { generated: '2026-12-18T10:00:00.000Z', viewports: [{ id: 'desktop' }, { id: 'mobile' }] },
		entries, findings, causes: [], checks,
	};
}
const behavior = (checks, state = 'complete') => ({ state, scope: { checks } });
const card = (artifacts = { screenshot: complete }) => ({ id: 'card', kind: 'component', title: 'Card', viewports: [{ id: 'desktop', artifacts }, { id: 'mobile', artifacts }] });
const wide = { id: 'card--wide', kind: 'component', title: 'Card wide', viewports: [{ id: 'desktop', artifacts: { screenshot: complete, html: complete } }] };
const other = { id: 'cardboard', kind: 'component', title: 'Cardboard', viewports: [{ id: 'desktop', artifacts: { screenshot: complete } }] };
const finding = (targetId, viewportId, artifact, checkId = artifact) => ({ id: `${targetId}-${viewportId}-${checkId}`, targetId, viewportId, artifact, checkId });
const page = (id, components) => ({ id, kind: 'page', title: id, viewports: [{ id: 'desktop', artifacts: { screenshot: complete }, components }] });
const map = (items, state = 'complete', omitted) => ({ state, items: items.map((item) => ({ id: item, count: 1 })), ...(omitted ? { omitted } : {}) });

test('componentMatch and componentEntries take the ID and its variants only (R11.30, R10.64)', () => {
	assert.deepEqual(componentMatch('card--wide', 'card'), { byPrefix: true });
	assert.equal(componentMatch('cardboard', 'card'), null);
	const found = componentEntries(report({ entries: [card(), wide, other, page('home')] }), 'card');
	assert.deepEqual(found.map(({ entry, match }) => [entry.id, match]), [['card', {}], ['card--wide', { byPrefix: true }]]);
});

test('runStrip puts the oldest mark at the left and names gaps and absent targets (R10.66)', () => {
	const history = [
		{ reportId: ID(4), report: report({ entries: [card()], findings: [finding('card', 'mobile', 'screenshot')] }) },
		{ reportId: ID(3), gap: true },
		{ reportId: ID(2), report: report({ entries: [other] }) },
		{ reportId: ID(1), report: report({ entries: [card()] }) },
	];
	const marks = runStrip(history, (value) => componentClass(value, 'card'));
	assert.deepEqual(marks.map((mark) => [mark.reportId, mark.mark, mark.word]), [
		[ID(1), 'class', 'match'], [ID(2), 'absent', 'not in this run'], [ID(3), 'gap', 'not read'], [ID(4), 'class', 'unexplained'],
	]);
	assert.equal(stripSentence(marks), 'match × 1, then not in this run × 1, then not read × 1, then unexplained in this run (last mark)');
	assert.equal(stripChanges(marks), 1);
});

test('stripSentence counts runs of the same word (R10.66, DESIGN.md Run strip)', () => {
	const marks = (words) => words.map((word) => ({ mark: 'class', word }));
	assert.equal(stripSentence(marks(Array(9).fill('match').concat('unexplained'))), 'match × 9, then unexplained in this run (last mark)');
	assert.equal(stripSentence(marks(['match', 'match'])), 'match × 2 (last mark)');
	assert.equal(stripSentence([{ mark: 'gap', word: 'not read' }]), 'not read (last mark)');
	assert.equal(stripSentence([]), 'no run in the history');
	assert.equal(stripChanges(marks(['match', 'unexplained', 'match', 'match'])), 2);
});

test('componentTypeClass and componentClass take the worst class over the targets (R10.64)', () => {
	const value = report({ entries: [card(), wide], findings: [finding('card--wide', 'desktop', 'html')] });
	assert.equal(componentClass(value, 'card'), 'unexplained');
	assert.equal(componentTypeClass(value, 'card', 'screenshot'), 'match');
	assert.equal(componentTypeClass(value, 'card', 'html'), 'unexplained');
	assert.equal(componentTypeClass(value, 'card', 'lighthouse'), undefined);
	assert.equal(componentClass(report({ entries: [other] }), 'card'), undefined);
});

test('componentTests lists the types in the order of R10.61 and each behavior contract (R10.64 item 2)', () => {
	const withContract = { id: 'card', kind: 'component', title: 'Card', viewports: [
		{ id: 'desktop', artifacts: { screenshot: complete, behavior: behavior(['behavior.card', 'behavior.zoom']) } },
		{ id: 'mobile', artifacts: { screenshot: complete, behavior: behavior(['behavior.card'], 'failed') } },
	] };
	const value = report({ entries: [withContract], findings: [finding('card', 'desktop', 'behavior', 'behavior.zoom')], checks: { 'behavior.zoom': { basis: 'relative', layer: 'component', title: 'Zoom opens' } } });
	const rows = componentTests(value, 'card');
	assert.deepEqual(rows.map((row) => [row.id, row.class, row.state, row.viewports.join(' ')]), [
		['screenshot', 'match', 'complete', 'desktop mobile'],
		['behavior', 'unexplained', 'failed', 'desktop mobile'],
		['behavior.card', null, 'failed', 'desktop mobile'],
		['behavior.zoom', 'unexplained', 'complete', 'desktop'],
	]);
	assert.equal(rows[3].title, 'Zoom opens');
	assert.equal(contractClass(value, [withContract], 'none'), undefined);
});

test('componentSetUp lists artifacts, checks and contracts with no score (R10.64 item 1)', () => {
	const entry = card({ screenshot: complete, content: { state: 'complete', scope: { checks: ['lang', 'heading-outline'] } }, behavior: behavior(['behavior.card']) });
	const value = report({ entries: [entry], findings: [finding('card', 'desktop', 'content', 'empty-alt')] });
	assert.deepEqual(componentSetUp(value, 'card'), { artifacts: ['screenshot', 'content', 'behavior'], checks: ['empty-alt', 'heading-outline', 'lang'], contracts: ['card'] });
});

test('usedOn lists the pages whose map lists the component, and the cells that are not measured (R6.52)', () => {
	const value = report({ entries: [page('home', { a: map(['card']), b: map(['card', 'hero']) }), page('about', { a: map([], 'failed'), b: map(['hero'], 'complete', 3) })] });
	const rows = mapRows(value);
	assert.deepEqual(mapSides(value), ['a', 'b']);
	assert.deepEqual(usedOn(rows, 'b', 'card'), { targets: 1, used: [{ targetId: 'home', viewportId: 'desktop', count: 1 }], unmeasured: [{ targetId: 'about', viewportId: 'desktop', state: 'complete', omitted: 3 }] });
	assert.deepEqual(usedOn(rows, 'a', 'card').unmeasured, [{ targetId: 'about', viewportId: 'desktop', state: 'failed', omitted: 0 }]);
	assert.equal(inMap(value, 'hero'), true);
	assert.equal(inMap(value, 'nav'), false);
	assert.deepEqual(mapRows(report({ entries: [card()] })), []);
});

test('contractClass follows the shared classifier: oracle judge, executed checks, state first (R10.64, R11.6)', () => {
	const target = (behaviorIndex, judge) => ({ id: 'card', kind: 'component', title: 'Card', ...(judge ? { judge } : {}), viewports: [{ id: 'desktop', artifacts: { behavior: behaviorIndex } }] });
	const ran = { state: 'complete', result: { checks: 1 }, scope: { checks: ['behavior.card'] } };
	const oracle = target(ran, 'oracle');
	assert.equal(contractClass(report({ entries: [oracle] }), [oracle], 'card').class, 'oracle');
	const none = target({ ...ran, result: { checks: 0 } });
	assert.equal(contractClass(report({ entries: [none] }), [none], 'card').class, null);
	const failed = target({ ...ran, state: 'failed' });
	const withFinding = report({ entries: [failed], findings: [finding('card', 'desktop', 'behavior', 'behavior.card')] });
	assert.deepEqual(contractClass(withFinding, [failed], 'card'), { class: null, state: 'failed' });
	const ok = target(ran);
	assert.equal(contractClass(report({ entries: [ok], findings: [finding('card', 'desktop', 'behavior', 'behavior.other')] }), [ok], 'card').class, 'match');
	assert.equal(contractClass(report({ entries: [ok], findings: [finding('card', 'desktop', 'behavior', 'behavior.card')] }), [ok], 'card').class, 'unexplained');
});

test('componentTests orders states as R10.61, counts coverage over targets, and gives a target-scope type no viewport', () => {
	const a = { id: 'card', kind: 'component', title: 'Card', viewports: [{ id: 'desktop', artifacts: { screenshot: { state: 'missing' } } }], artifacts: { lint: { state: 'complete', result: { checks: 1 } } } };
	const b = { id: 'card--wide', kind: 'component', title: 'Wide', viewports: [{ id: 'desktop', artifacts: { screenshot: { state: 'failed' } } }, { id: 'mobile', artifacts: { screenshot: complete } }] };
	const rows = componentTests(report({ entries: [a, b] }), 'card');
	assert.equal(rows.find((row) => row.id === 'screenshot').state, 'failed');
	assert.deepEqual(rows.find((row) => row.id === 'screenshot').coverage, { count: 2, of: 3 });
	assert.deepEqual(rows.find((row) => row.id === 'lint'), { id: 'lint', kind: 'lint', label: 'Lint', viewports: [], targetScope: true, class: 'match', coverage: { count: 1, of: 1 }, state: 'complete' });
});

test('absoluteCoverage tells a measured absolute check from one that is not measured, not recorded or not selected (R8.6, R8.7)', async () => {
	const { absoluteCoverage } = await import('../../src/report/page.js');
	const checks = { lang: { basis: 'absolute', layer: 'package', title: 'Declared page language' }, 'text-difference': { basis: 'relative', layer: 'package', title: 'Stored text difference' } };
	const content = (state, scope, ran = 1) => ({ state, diff: { checks: ran }, ...(scope ? { scope: { checks: scope } } : {}) });
	const page = (desktop, artifacts) => ({ id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'desktop', artifacts: { screenshot: { state: 'failed' }, ...desktop } }], ...(artifacts ? { artifacts } : {}) });
	const of = (entry) => absoluteCoverage(report({ entries: [entry], checks }), entry);
	assert.deepEqual(of(page({})), { ran: 0, unmeasured: [], unrecorded: [], gaps: [] });
	assert.deepEqual(of(page({ content: content('failed', ['text-difference']) })), { ran: 0, unmeasured: [], unrecorded: [], gaps: [] });
	assert.deepEqual(of(page({ content: content('complete', ['lang']) }, { lint: { state: 'failed' } })), { ran: 1, unmeasured: [{ kind: 'lint', viewportId: null, state: 'failed' }], unrecorded: [], gaps: [] });
	assert.deepEqual(of(page({ content: content('failed') })).unmeasured, [{ kind: 'content', viewportId: 'desktop', state: 'failed' }]);
	assert.deepEqual(of(page({ content: content('complete') })).unrecorded, [{ kind: 'content', viewportId: 'desktop' }]);
	const none = { ran: 0, unmeasured: [{ kind: 'content', viewportId: 'desktop', state: 'without an executed check' }], unrecorded: [], gaps: [] };
	assert.deepEqual(of(page({ content: content('complete', ['lang'], 0) })), none, 'a selected check that did not run is not measured (R8.7)');
	assert.deepEqual(of(page({ content: { state: 'complete', scope: { checks: ['lang'] } } })), none, 'a result without a count proves nothing, as the classifier says');
	assert.deepEqual(of(page({ behavior: content('complete'), layout: content('failed') })), { ran: 0, unmeasured: [], unrecorded: [], gaps: [] }, 'behavior and layout hold no absolute check');
	const failed = (desktop, state = 'failed', artifacts = {}) => { const entry = page(desktop); entry.viewports.push({ id: 'mobile', state, artifacts }); return of(entry).gaps; };
	assert.deepEqual(failed({ content: content('complete', ['lang']) }), [{ viewportId: 'mobile', state: 'failed', kinds: ['content'] }], 'a capture that failed before its checks leaves no result at the cell');
	const both = { content: content('complete', ['lang']), a11y: { state: 'complete', result: { checks: 1 } } };
	assert.deepEqual(failed(both, 'failed', { content: both.content }), [{ viewportId: 'mobile', state: 'failed', kinds: ['a11y'] }], 'a result that stayed does not hide the lost one');
	const alone = { id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'desktop', state: 'failed', artifacts: {} }] };
	const about = { ...page({ a11y: both.a11y }), id: 'about' };
	assert.deepEqual(absoluteCoverage(report({ entries: [alone, about], checks }), alone).gaps, [{ viewportId: 'desktop', state: 'failed', kinds: ['a11y'] }], 'the other items of the report say which checks are absent');
	const shot = page({ a11y: both.a11y });
	shot.viewports.push({ id: 'mobile', state: 'incompatible', artifacts: { screenshot: { state: 'incompatible' } } });
	assert.deepEqual(of(shot), { ran: 1, unmeasured: [], unrecorded: [], gaps: [{ viewportId: 'mobile', state: 'incompatible', kinds: ['a11y'] }] }, 'the state of a screenshot is not the state of an accessibility result (R10.61)');
	const single = { ...page({ content: { state: 'complete', result: { checks: 1, violations: false } }, behavior: { state: 'failed' } }) };
	assert.deepEqual(absoluteCoverage({ ...report({ entries: [single], checks }), pair: undefined, subject: { runId: 'b' } }, single), { ran: 1, unmeasured: [{ kind: 'behavior', viewportId: 'desktop', state: 'failed' }], unrecorded: [], gaps: [] }, 'every result of one run is absolute (R9.9)');
	assert.deepEqual(failed({}), [], 'without an absolute check in the run nothing is absent');
	assert.deepEqual(failed({ content: content('complete', ['lang']) }, 'complete'), [{ viewportId: 'mobile', state: 'complete', kinds: ['content'] }], 'a complete viewport can lack a result that another one holds');
	const calm = { id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'desktop', artifacts: {} }] };
	assert.deepEqual(absoluteCoverage(report({ entries: [calm, about], checks }), calm).gaps, [], 'the run can leave a check out for a whole item');
});

test('the Page facts: styleguide result, contract on the page, absolute findings, whole IDs in the viewer map (R10.65)', async () => {
	const { styleguideResult, pageContract, absoluteFindings, pageMap } = await import('../../src/report/page.js');
	const pageEntry = { id: 'home', kind: 'page', title: 'Home', viewports: [{ id: 'desktop', artifacts: { screenshot: complete, behavior: { state: 'complete', result: { checks: 1 }, scope: { checks: ['behavior.card'] } } }, components: { a: map(['card']), b: map(['card', 'hero']) } }] };
	const value = report({ entries: [card(), wide, pageEntry], findings: [finding('card--wide', 'desktop', 'screenshot'), finding('home', 'desktop', 'content', 'lang'), finding('home', 'desktop', 'screenshot')],
		checks: { lang: { basis: 'absolute', layer: 'package', title: 'Declared page language' }, screenshot: { basis: 'relative', layer: 'package', title: 'Screenshot difference' } } });
	assert.deepEqual(styleguideResult(value, 'card'), { class: 'unexplained', state: 'complete', byPrefix: true });
	const failed = { ...card(), id: 'card--failed', viewports: [{ id: 'desktop', artifacts: { screenshot: { state: 'failed' } } }] };
	assert.equal(styleguideResult({ ...value, entries: [...value.entries, failed] }, 'card').state, 'failed', 'a failed target never hides behind the class (R10.61 item 2)');
	assert.equal(styleguideResult(value, 'hero'), undefined);
	assert.equal(styleguideResult(value, '_x'), undefined);
	assert.equal(pageContract(value, pageEntry, 'card').class, 'match');
	assert.equal(pageContract(value, pageEntry, 'hero'), undefined);
	assert.deepEqual(absoluteFindings(value, pageEntry).map((item) => item.checkId), ['lang']);
	const long = { ...pageEntry, viewports: [{ ...pageEntry.viewports[0], id: 'v'.repeat(250) }] };
	assert.equal(pageMap(value, long, { cut: (id) => id })[0].viewportId.length, 250);
	assert.equal(pageMap(value, long)[0].viewportId.length, 200);
	const many = { ...pageEntry, viewports: [{ ...pageEntry.viewports[0], components: { a: map([]), b: { ...map(Array.from({ length: 151 }, (_, i) => `c${i}`)), omitted: 3 } } }] };
	assert.deepEqual(pageMap(value, many, { limit: Infinity }).map((side) => [side.items.length, side.omitted]), [[0, 0], [151, 3]], 'the viewer lists each item of the report (R6.51)');
});
