import { describe, expect, it } from 'vitest';
import { slowerSentence, slowerView } from './slower-model.js';

const ID = (n) => `2026-12-18T10-00-${String(n).padStart(2, '0')}-000Z-1-abcdef0`;
const HASH = `sha256:${'a'.repeat(64)}`;
const entry = (id, ms, kind = 'component') => ({ id, kind, title: `T ${id}`, viewports: [{ id: 'desktop', artifacts: { screenshot: { state: 'complete' } }, durations: ms === null ? null : { a: ms, b: ms } }] });
const report = (entries) => ({
	schemaVersion: 4, pair: { kind: 'update', aRunId: 'a', bRunId: 'b' },
	runs: [{ id: 'a', side: 'local', settingsHash: HASH }, { id: 'b', side: 'stage', settingsHash: HASH }],
	meta: { viewports: [{ id: 'desktop' }] }, entries, findings: [], causes: [], checks: {},
});
const view = (reports, reportId = ID(9), extra = {}) => {
	const history = reports.map((value, i) => (value ? { reportId: ID(9 - i), report: value } : { reportId: ID(9 - i), gap: true }));
	return slowerView({ index: { reports: history.map((item) => ({ id: item.reportId, available: true })) }, history: { status: 'ready', history }, reportId, report: reports[0] ?? report([]), ...extra });
};

describe('Slower than usual (R10.43, R10.62)', () => {
	it('lists the slower rows, the largest change first, and counts the rows without an answer', () => {
		const older = () => report([entry('a', 1000), entry('b', 1000), entry('c', 1000), entry('d', 1000), entry('@project', 1000, 'project')]);
		const now = report([entry('a', 2000), entry('b', 5000), entry('c', 1100), entry('d', null), entry('@project', 9000, 'project')]);
		const result = view([now, older(), older(), older()]);
		expect(result.items.map((item) => [item.targetId, item.text])).toEqual([['b', '5.0 s · median 1.0 s · +400 %'], ['a', '2.0 s · median 1.0 s · +100 %']]);
		expect(slowerSentence(result)).toBe('1 item not measured');
	});
	it('says that none is slower only for the rows with a median', () => {
		const same = () => report([entry('a', 1000)]);
		expect(slowerSentence(view([same(), same(), same(), same()]))).toBe('None is slower, of 1 item with a median');
		expect(slowerSentence(view([same(), same()]))).toBe('1 item with no median yet (1 run)');
		expect(slowerSentence(view([report([])]))).toBe('No component or page in this report');
	});
	it('takes the times of the report that the screen shows, not of the history read of the same id (R10.24)', () => {
		const older = () => report([entry('a', 1000)]);
		const shown = report([entry('a', 3000)]);
		for (const read of [report([]), report([entry('a', 1000)]), null]) {
			expect(view([read, older(), older(), older()], ID(9), { report: shown }).items.map((item) => item.text)).toEqual(['3.0 s · median 1.0 s · +200 %']);
		}
	});
	it('says why there is no median', () => {
		const same = report([entry('a', 1000)]);
		expect(view([same], 'rep2').note).toBe('no median: not in the last 10 reports');
		expect(view([same], ID(9), { adjacent: true }).note).toBe('needs the store of the project');
		expect(view([same], ID(9), { history: null })).toMatchObject({ loading: true, note: null });
		expect(view([same], ID(9), { history: { status: 'ready', history: [] } }).note).toMatch(/size limit/);
	});
});
