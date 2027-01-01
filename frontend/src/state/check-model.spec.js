import { describe, expect, it } from 'vitest';
import { ALL_VIEWPORTS, absoluteLines, catalogRows } from './check-model.js';

const check = (title, basis = 'absolute') => ({ basis, layer: 'package', title });
const lint = (more = {}) => ({ state: 'complete', scope: { checks: ['no-alert'] }, result: { checks: 1, violations: false }, ...more });
const entry = (id, artifacts = {}, cell = {}) => ({ id, artifacts, viewports: [{ id: 'desktop', artifacts: cell }] });
const make = (entries, more = {}) => ({ checks: { 'no-alert': check('No alert'), 'img-alt': check('Image text'), 'text-difference': check('Text', 'relative') }, entries, findings: [], ...more });
const words = (report, target, viewport = 'desktop') => catalogRows(report, target, viewport).other.map((row) => [row.id, row.word]);

describe('the results of the absolute checks (R9.9, R8.7)', () => {
	it('says what ran and what it found, for the item and for the viewport in view', () => {
		const target = entry('home', { lint: lint() }, { a11y: lint({ result: { checks: 3, violations: true } }) });
		expect(absoluteLines(make([]), target, 'desktop').map((line) => [line.key, line.text])).toEqual(expect.arrayContaining([['lint ', '1 check ran · no violation found'], ['a11y desktop', '3 checks ran · violations found']]));
		expect(absoluteLines(make([]), target, null)).toHaveLength(1);
	});
	it('shows every result of a report of one run, at its scope (R9.9)', () => {
		const target = entry('home', { lint: lint() }, { content: lint(), behavior: lint({ state: 'failed' }) });
		expect(absoluteLines(make([target], { subject: { runId: 'b' } }), target, 'desktop').map((line) => [line.label, line.text])).toEqual([
			['Content · desktop', '1 check ran · no violation found'], ['Behavior · desktop', 'capture failed · 1 check ran'], ['Lint · whole item', '1 check ran · no violation found']]);
		expect(absoluteLines(make([target], { pair: { kind: 'local-remote' } }), target, 'desktop').map((line) => line.label), 'a pair compares its content').toEqual(['Lint · whole item']);
	});
	it('never says that nothing was found when the result is not complete', () => {
		const [line] = absoluteLines(make([]), entry('home', { lint: lint({ state: 'failed', diagnostic: 'Lint stopped.' }) }), 'desktop');
		expect(line).toMatchObject({ incomplete: true, diagnostic: 'Lint stopped.' });
		expect(line.text).not.toContain('found');
	});
});

describe('the checks of the catalog without a finding (R8.6, R8.7, R9.10)', () => {
	it('separates no finding, an incomplete artifact, and a check that only another item selects', () => {
		const home = entry('home', { lint: lint() });
		const other = entry('about', { lint: lint({ scope: { checks: ['img-alt'] } }) });
		const report = make([home, other]);
		expect(words(report, home)).toEqual([['no-alert', 'no finding'], ['img-alt', 'not selected on this item']]);
		expect(catalogRows(report, home, 'desktop').fired).toEqual([]);
		const failed = entry('home', { lint: lint({ state: 'failed' }) });
		expect(catalogRows(make([failed]), failed, 'desktop').other[0]).toMatchObject({ incomplete: true });
		expect(words(make([failed]), failed)[0][1]).not.toBe('no finding');
	});
	it('says nothing without a selection, and lists a check with a finding here first, with its count', () => {
		const bare = entry('home');
		expect(words(make([bare]), bare)).toEqual([]);
		const home = entry('home', { lint: lint() });
		const finding = { id: 'f', targetId: 'home', artifact: 'lint', checkId: 'no-alert' };
		expect(catalogRows(make([home], { findings: [finding] }), home, 'desktop')).toEqual({ fired: [expect.objectContaining({ id: 'no-alert', title: 'No alert', layer: 'package', word: '1 finding' })], other: [] });
		// R8.6: a finding at another viewport still fires the check of the item.
		const fired = (...viewports) => catalogRows(make([home], { findings: viewports.map((viewportId) => ({ ...finding, viewportId })) }), home, 'desktop').fired.map((row) => row.word);
		expect(fired('mobile')).toEqual(['1 finding · only at other viewports']);
		expect(fired('mobile', 'desktop')).toEqual(['2 findings · 1 of them at other viewports']);
	});
	it('says that a check has no complete result at another viewport (R8.7)', () => {
		const home = { id: 'home', artifacts: {}, viewports: [{ id: 'desktop', artifacts: { a11y: lint() } }, { id: 'mobile', artifacts: { a11y: lint({ state: 'failed' }) } }] };
		expect(catalogRows(make([home]), home, 'desktop').other[0]).toMatchObject({ word: 'capture failed at another viewport · no finding at desktop', incomplete: true });
	});
	it('reads every viewport of a page at once (R10.65)', () => {
		const home = (mobile, artifacts = {}) => ({ id: 'home', artifacts, viewports: [{ id: 'desktop', artifacts: { a11y: lint() } }, { id: 'mobile', artifacts: { a11y: mobile } }] });
		const row = (page, findings = []) => catalogRows(make([page], { findings }), page, ALL_VIEWPORTS);
		expect(row(home(lint())).other[0]).toMatchObject({ word: 'no finding', incomplete: false });
		expect(row(home(lint({ state: 'failed' }))).other[0]).toMatchObject({ word: 'capture failed at mobile · no finding at desktop', incomplete: true });
		expect(row(home(lint({ scope: undefined }))).other[0].word, 'a result that does not say what ran is never clean').toBe('no finding where the report says that it ran');
		// A capture that failed before its checks leaves no result at the viewport.
		expect(row(home(undefined)).other[0]).toMatchObject({ word: 'no result at mobile · no finding where it ran', incomplete: true });
		expect(row(home(lint(), { lint: lint() })).other[0].word, 'a result of the whole item is not absent at a viewport').toBe('no finding');
		expect(row(home(lint({ result: { checks: 0 } }))).other[0]).toMatchObject({ word: 'without an executed check at mobile · no finding at desktop', incomplete: true });
		expect(row(home(lint({ scope: { checks: ['img-alt'] } }))).other.find((item) => item.id === 'no-alert'), 'a check outside `scope.checks` is not selected, and not lost (R9.10)').toMatchObject({ word: 'not selected at mobile · no finding where it ran', incomplete: false });
		const two = { id: 'home', artifacts: {}, viewports: [{ id: 'desktop', artifacts: { a11y: lint(), content: lint() } }, { id: 'mobile', artifacts: { content: lint() } }] };
		expect(row(two).other[0], 'two kinds select the check and one is lost').toMatchObject({ word: 'not every result at mobile · no finding where it ran', incomplete: true });
		// One type leaves the check out at mobile. The other one ran it there, or is lost there.
		const kinds = (mobile) => ({ ...two, viewports: [two.viewports[0], { id: 'mobile', artifacts: mobile }] });
		const none = lint({ scope: { checks: ['img-alt'] } });
		const noAlert = (page) => row(page).other.find((item) => item.id === 'no-alert');
		expect(noAlert(kinds({ a11y: none, content: lint() }))).toMatchObject({ word: 'no finding', incomplete: false });
		expect(noAlert(kinds({ a11y: none }))).toMatchObject({ word: 'no result at mobile · no finding where it ran', incomplete: true });
		expect(noAlert(kinds({ a11y: none, content: none }))).toMatchObject({ word: 'not selected at mobile · no finding where it ran', incomplete: false });
		expect(noAlert(home({ ...none, state: 'failed' })), 'a failed result says nothing about a check that it does not select').toMatchObject({ word: 'not selected at mobile · no finding where it ran', incomplete: false });
		const finding = { id: 'f', targetId: 'home', viewportId: 'mobile', artifact: 'a11y', checkId: 'no-alert' };
		expect(row(home(lint()), [finding]).fired[0].word, 'no viewport is an other one').toBe('1 finding');
		expect(absoluteLines(make([]), home(lint(), { lint: lint() }), ALL_VIEWPORTS).map((line) => line.key).sort()).toEqual(['a11y desktop', 'a11y mobile', 'lint ']);
	});
	it('keeps the whole ID of a check', () => {
		const ids = ['a', 'b'].map((end) => `${'x'.repeat(127)}${end}`);
		const home = entry('home', { lint: lint({ scope: { checks: ids } }) });
		expect(catalogRows(make([home], { checks: Object.fromEntries(ids.map((id) => [id, check('Same')])) }), home, 'desktop').other.map((row) => row.id)).toEqual(ids);
	});
	it('shows a check that an override switches off, with its reason and owner, only in its scope (R8.2)', () => {
		const home = entry('home');
		const override = { checkId: 'no-alert', reason: 'Known', owner: 'web' };
		expect(catalogRows(make([home], { overrides: [override] }), home, 'desktop').other).toEqual([expect.objectContaining({ word: 'switched off', overrides: [{ kinds: null, reason: 'Known', owner: 'web' }] })]);
		expect(words(make([home], { overrides: [{ ...override, scope: { targets: ['about'] } }] }), home)).toEqual([]);
		// R8.5: each axis limits the override, and an artifact outside of it keeps its state.
		const failed = entry('home', { lint: lint({ state: 'failed' }) }, { a11y: lint() });
		const only = (scope, more = {}) => catalogRows(make([failed], { pair: { kind: 'local-remote' }, overrides: [{ ...override, scope }], ...more }), failed, 'desktop').other[0];
		expect(only({ artifacts: ['a11y'] })).toMatchObject({ word: 'switched off for Accessibility · capture failed', incomplete: true, overrides: [{ kinds: 'Accessibility', reason: 'Known', owner: 'web' }] });
		expect(only({ artifacts: ['lint'] })).toMatchObject({ word: 'switched off for Lint · capture failed', incomplete: true });
		// R8.13: an override never hides a failed or missing result, here or at another viewport.
		expect(only({ kinds: ['local-remote'] })).toMatchObject({ word: 'switched off · capture failed', incomplete: true });
		const away = { id: 'home', artifacts: {}, viewports: [{ id: 'desktop', artifacts: { a11y: lint() } }, { id: 'mobile', artifacts: { a11y: lint({ state: 'failed' }) } }] };
		expect(catalogRows(make([away], { overrides: [override] }), away, 'desktop').other[0]).toMatchObject({ word: 'switched off · capture failed at another viewport', incomplete: true });
		const clean = entry('home', { lint: lint() }, { a11y: lint() });
		expect(catalogRows(make([clean], { overrides: [override] }), clean, 'desktop').other[0]).toMatchObject({ word: 'switched off', incomplete: false });
		expect(catalogRows(make([clean], { overrides: [{ ...override, scope: { artifacts: ['lint'] } }] }), clean, 'desktop').other[0]).toMatchObject({ word: 'switched off for Lint · no finding', incomplete: false });
		for (const scope of [{ kinds: ['single-run'] }, { artifacts: ['console'] }, { targets: 'home' }, { other: ['home'] }]) expect(only(scope)).toMatchObject({ word: 'capture failed', overrides: [] });
		expect(only({ kinds: ['single-run'] }, { pair: undefined, subject: { kind: 'single-run' } })).toMatchObject({ word: 'switched off · capture failed' });
		// Two overrides of one check keep their own reasons and owners.
		const two = catalogRows(make([failed], { overrides: [{ ...override, scope: { artifacts: ['a11y'] } }, { ...override, reason: 'Generated', owner: 'build', scope: { artifacts: ['lint'] } }] }), failed, 'desktop').other[0];
		expect(two).toMatchObject({ word: 'switched off for Accessibility, Lint · capture failed', overrides: [{ kinds: 'Accessibility', reason: 'Known', owner: 'web' }, { kinds: 'Lint', reason: 'Generated', owner: 'build' }] });
	});
	it('says that a check is not selected only where an artifact of its kind says so (R9.10)', () => {
		const about = entry('about', {}, { a11y: lint({ scope: { checks: ['img-alt'] } }) });
		const of = (a11y) => { const home = entry('home', {}, { content: lint(), ...(a11y ? { a11y } : {}) }); return words(make([home, about]), home).map(([id, word]) => `${id}: ${word}`); };
		expect(of(lint({ scope: undefined }))).toEqual(['no-alert: no finding']);
		expect(of(null)).toEqual(['no-alert: no finding']);
		expect(of(lint())).toEqual(['no-alert: no finding', 'img-alt: not selected on this item']);
		// The artifact in view has no scope, and the one of another viewport has.
		const mixed = { id: 'home', artifacts: {}, viewports: [{ id: 'desktop', artifacts: { a11y: lint({ scope: undefined }) } }, { id: 'mobile', artifacts: { a11y: lint() } }] };
		expect(words(make([mixed]), mixed)).toEqual([['no-alert', 'the report does not say if it ran here']]);
		expect(words(make([mixed]), mixed, 'mobile'), 'the other viewport is unknown').toEqual([['no-alert', 'no finding at mobile']]);
	});
	it('counts the findings of every kind of artifact, relative ones too (R8.6)', () => {
		const home = entry('home', {}, { content: lint(), console: lint({ scope: { checks: ['img-alt'] } }) });
		const of = (checkId, artifact) => catalogRows(make([home], { findings: [{ id: 'f', targetId: 'home', viewportId: 'desktop', artifact, checkId }] }), home, 'desktop');
		expect(of('img-alt', 'console')).toMatchObject({ fired: [{ id: 'img-alt' }], other: [{ id: 'no-alert', word: 'no finding' }] });
		expect(of('text-difference', 'content').fired).toHaveLength(1);
	});
	it('says that a check of another viewport has no result here (R8.7)', () => {
		const home = { id: 'home', artifacts: { lint: lint() }, viewports: [{ id: 'desktop', artifacts: {} }, { id: 'mobile', artifacts: { a11y: lint({ scope: { checks: ['img-alt'] } }) } }] };
		expect(catalogRows(make([home]), home, 'desktop').other[1]).toMatchObject({ id: 'img-alt', word: 'no result here', incomplete: true });
		const bare = { ...home, artifacts: {} };
		expect(catalogRows(make([bare]), bare, 'desktop').other, 'the cell in view selects no check at all').toMatchObject([{ id: 'img-alt', word: 'no result here' }]);
		// R9.10: a result of the same type here that leaves the check out is not a lost one.
		const left = { ...bare, viewports: [{ id: 'desktop', artifacts: { a11y: lint() } }, bare.viewports[1]] };
		expect(catalogRows(make([left]), left, 'desktop').other.find((row) => row.id === 'img-alt')).toMatchObject({ word: 'not selected here', incomplete: false });
	});
	it('names a result that a failed capture lost, with one viewport in view (R8.7)', () => {
		const home = { id: 'home', artifacts: {}, viewports: [{ id: 'desktop', artifacts: { a11y: lint() } }, { id: 'mobile', artifacts: {} }] };
		const finding = { id: 'f', targetId: 'home', viewportId: 'desktop', artifact: 'a11y', checkId: 'no-alert' };
		const at = (viewportId, target = home, findings = []) => { const { fired, other } = catalogRows(make([target], { findings }), target, viewportId); return [...fired, ...other][0]; };
		expect(at('desktop')).toMatchObject({ word: 'no result at another viewport · no finding at desktop', incomplete: true });
		expect(at('mobile')).toMatchObject({ word: 'no result here', incomplete: true });
		expect(at('desktop', home, [finding])).toMatchObject({ word: '1 finding · no result at another viewport', incomplete: true });
		expect(at('mobile', home, [finding])).toMatchObject({ word: '1 finding · only at other viewports · no result here', incomplete: true });
		const two = { ...home, viewports: [{ id: 'desktop', artifacts: { a11y: lint(), content: lint() } }, { id: 'mobile', artifacts: { content: lint() } }] };
		expect(at('desktop', two)).toMatchObject({ word: 'not every result at another viewport · no finding at desktop', incomplete: true });
		expect(at('mobile', two)).toMatchObject({ word: 'not every result here · no finding at mobile', incomplete: true });
		// A result of the whole item that leaves the check out says nothing about a viewport.
		const whole = { ...home, artifacts: { a11y: lint({ scope: { checks: ['img-alt'] } }) } };
		expect(catalogRows(make([whole]), whole, 'mobile').other.find((row) => row.id === 'no-alert')).toMatchObject({ word: 'no result here', incomplete: true });
	});
	it('names a lost result next to an override and a type that leaves the check out (R8.13)', () => {
		const home = { id: 'home', artifacts: {}, viewports: [{ id: 'desktop', artifacts: { a11y: lint(), content: lint() } }, { id: 'mobile', artifacts: { content: lint({ scope: { checks: ['img-alt'] } }) } }] };
		const overrides = [{ checkId: 'no-alert', reason: 'Known', owner: 'web', scope: { artifacts: ['a11y'] } }];
		expect(catalogRows(make([home], { overrides }), home, 'mobile').other.find((row) => row.id === 'no-alert')).toMatchObject({ word: 'switched off for Accessibility · not every result here · not selected here', incomplete: true });
	});
	it('marks a check incomplete when a failed result does not say what it selects (R9.10)', () => {
		const home = (mobile) => ({ id: 'home', artifacts: {}, viewports: [{ id: 'desktop', artifacts: { a11y: lint() } }, { id: 'mobile', artifacts: { a11y: lint({ scope: undefined, ...mobile }) } }] });
		for (const place of [ALL_VIEWPORTS, 'desktop']) for (const [mobile, incomplete] of [[{ state: 'failed' }, true], [{}, false]]) {
			const page = home(mobile);
			expect(catalogRows(make([page]), page, place).other[0]).toMatchObject({ id: 'no-alert', incomplete, word: expect[incomplete ? 'stringContaining' : 'stringMatching'](incomplete ? 'a result that is not complete does not say what it selects' : /^no finding( at desktop| where the report says that it ran)$/) });
		}
	});
});
