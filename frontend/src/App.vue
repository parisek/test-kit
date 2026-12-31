<script setup>
// The frame of the viewer: the header (R10.22), the hash router (R10.26), the sources (R10.23), the states (R10.27)
// and the screen of the route (R10.21). Every state change goes through the action list of state/viewer.js (R10.7).
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, provide, shallowRef, watch, watchEffect } from 'vue';
import IconTooltip from './components/IconTooltip.vue';
import EmptyStore from './components/EmptyStore.vue';
import EvidenceView from './components/EvidenceView.vue';
import OpenReport from './components/OpenReport.vue';
import ReviewView from './components/ReviewView.vue';
import RunReview from './components/RunReview.vue';
import RunsView from './components/RunsView.vue';
import TestsView from './components/TestsView.vue';
import ComponentView from './components/ComponentView.vue';
import PageView from './components/PageView.vue';
import LiveView from './components/LiveView.vue';
import LayerView from './components/LayerView.vue';
import { readLayerSidecars } from '../../src/report/site-layers.js';
import { lastFinished } from '../../src/report/atlas.js';
import { evidenceTabs, resolveItem, targetOf } from './state/evidence-model.js';
import { SIDECAR_LAYERS } from './state/layer-model.js';
import { layerReader, sidecarReader } from './state/sidecar.js';
import { holdsComponent } from './state/component-model.js';
import { headerPath } from './state/header-path.js';
import { chipText, reportCandidates, runningRunId } from './state/progress.js';
import { createRunWatch } from './state/run-watch.js';
import { runItems } from './state/decide-model.js';
import { resultPlace, reviewPlace } from './state/review-model.js';
import { clockTime, localTime } from './state/time.js';
import { pageTitle } from './state/page-title.js';
import { classifySource, loadSource, openSource } from './state/source.js';
import { createViewer, runReportKey } from './state/viewer.js';
import { adaptReport } from '../../src/report/model.js';
import { historyKey as historyKeyOf, readHistory, runningHistory } from './state/tests-model.js';
import { Alert, AlertDescription } from './components/ui/alert';
import { Button } from './components/ui/button';
import { Moon, Sun } from '@lucide/vue';

const storage = (() => {
	try {
		return window.localStorage;
	} catch {
		return undefined;
	}
})();
// R10.26: a result that no link can name (R10.14) is kept in the history entry, so Back, Forward and a reload open it again.
const RESULT = 'tkResult';
const recorded = () => { const key = window.history.state?.[RESULT]; return typeof key === 'string' ? key : null; };
const { state, dispatch } = createViewer({ storage, hash: window.location.hash, result: recorded(), narrow: Boolean(window.matchMedia?.('(max-width: 860px)').matches) });
const onHash = () => {
	// A navigation can fire popstate and then hashchange: the second event finds nothing to change.
	if (window.location.hash !== state.hash || recorded() !== state.result) dispatch('hash', { hash: window.location.hash, result: recorded() });
};
// Two history entries of the review screen or of Evidence can have the same address: only popstate tells of a move between them.
const onPop = () => onHash();
// PRODUCT.md, WCAG 2.1.4: every single-key shortcut reads this view setting.
provide('shortcuts', computed(() => state.shortcuts));
provide('setShortcuts', (on) => dispatch('shortcuts', on));

const get = async (path, options = {}) => {
	const response = await fetch(path, { cache: 'no-store', ...options });
	return { status: response.status, text: await response.text() };
};
// The report.json of a Runs row, built from the validated id (R10.13), never from `path`.
const readReport = async (id) => {
	const response = await get(`reports/${id}/report.json`);
	const result = classifySource(response.status, response.text);
	return result.kind === 'data' ? result.data : null;
};
const load = async () => dispatch('source', await loadSource(get));
// R10.10: the report that a person names in the form of the state "No data", never through a redirect (R10.6). It then opens like an adjacent one (R10.23).
const main = shallowRef(null);
const openReport = async (path) => {
	const result = await openSource(path, (url) => get(url, { redirect: 'error' }), window.location.href);
	if (result.source === 'error') return result.message;
	dispatch('source', result);
	// The form goes away with the focus in it.
	await nextTick();
	main.value?.focus();
	return null;
};
provide('opened', computed(() => state.reportUrl !== null));
// R10.25: while the page is visible, Runs reads index.json again every 30 seconds.
let timer = null;
// A failed read keeps the last list and says so; the next read that works clears it.
// Reads may finish out of order: only the newest read that was started is applied.
let reads = 0;
const refresh = async () => {
	if (document.visibilityState !== 'visible') return;
	// A store whose first read failed is read again too, so it recovers (R10.25).
	const retry = !state.index && state.source === 'error';
	if (!state.index && !retry) return;
	const read = ++reads;
	const result = await loadSource(get);
	if (read === reads) dispatch(retry ? 'source' : 'refresh', result);
};
// R10.24: the running run of the index and the run of Run review are followed from their progress files.
const runWatch = createRunWatch({ state, dispatch, get, readReport, reloadIndex: refresh, visible: () => document.visibilityState === 'visible' });
const runningId = computed(() => runningRunId(state.index));
const reviewId = computed(() => (state.route.screen === 'run' && state.index ? state.route.runId : null));
watch([runningId, reviewId], ([a, b]) => runWatch.track([a, b].filter(Boolean)), { immediate: true });
const onVisibility = () => runWatch.visibility();
watch(() => (reviewId.value ? state.progress[reviewId.value]?.status : null), (status) => {
	if (status === 'none') dispatch('run-gone', reviewId.value);
});
onMounted(() => {
	window.addEventListener('hashchange', onHash);
	window.addEventListener('popstate', onPop);
	document.addEventListener('visibilitychange', onVisibility);
	load();
	timer = window.setInterval(refresh, 30000);
});
onBeforeUnmount(() => {
	window.removeEventListener('hashchange', onHash);
	window.removeEventListener('popstate', onPop);
	document.removeEventListener('visibilitychange', onVisibility);
	window.clearInterval(timer);
	runWatch.stop();
});
// The running run with its progress, while its file says running or stalled (R10.22: the chip shows only then).
const running = computed(() => {
	const entry = runningId.value ? state.progress[runningId.value] : null;
	return entry?.status === 'ready' ? { id: runningId.value, progress: entry.progress } : null;
});
const chip = computed(() => (running.value && ['running', 'stalled'].includes(running.value.progress.view) ? running.value : null));

watchEffect(() => {
	document.documentElement.classList.toggle('dark', state.theme === 'dark');
	document.documentElement.dataset.theme = state.theme;
});

// R10.23: next to an adjacent report.json the viewer has no Runs list and no Tests; Live stays.
const nav = computed(() => [
	{ id: 'tests', label: 'Tests' },
	{ id: 'runs', label: 'Runs' },
	{ id: 'live', label: 'Live' },
].filter((item) => !state.adjacent || item.id === 'live'));
// R10.30: the report of a report link, read once and validated. Its key is the report id, or '' next to an
// adjacent report.json. The URL is built from the validated id (R10.13), never from `path`. Run review shows the report
// of its run once the run watch found it (R10.24).
const shownReportId = computed(() => (state.route.screen === 'run' ? state.runReport[state.route.runId] ?? null : state.route.reportId));
// Run review has its own entry: the content that the run watch checked, which no read of another screen can replace.
const reportKey = computed(() => (state.adjacent ? '' : state.route.screen === 'run' ? runReportKey(state.route.runId) : shownReportId.value));
const reportSource = computed(() => new URL(state.adjacent ? state.reportUrl ?? 'report.json' : `reports/${shownReportId.value}/report.json`, window.location.href).href);
let reportReads = 0;
watch(() => [state.route.screen, shownReportId.value, state.index], async ([, , index], [, , lastIndex] = []) => {
	if (state.adjacent || !['report', 'evidence', 'exceptions', 'run'].includes(state.route.screen) || !state.index) return;
	const id = shownReportId.value;
	if (state.route.screen === 'run' && id === null) return;
	const { reports } = state.index;
	const rows = state.route.screen === 'run' ? reportCandidates(reports, state.progress[state.route.runId]?.progress?.startedAt) : reports.filter((row) => row.available);
	if (!rows.some((row) => row.id === id)) {
		// R10.24: a report that the index no longer lists, or lists without a time after the start of the run, is not the
		// result of the run. The run watch forgets it and tries the next report of the run.
		if (state.route.screen === 'run') runWatch.reportGone(state.route.runId);
		else dispatch('report-gone', id);
		return;
	}
	// The run watch read and checked the report of the run (R10.24), so Run review never reads it here. A report that names
	// the run but is not valid is read and checked again with the next index read.
	if (state.route.screen === 'run') {
		if (index !== lastIndex) runWatch[state.reports[reportKey.value]?.status === 'error' ? 'reportInvalid' : 'indexRead'](state.route.runId);
		return;
	}
	// A failed read is read again with the next index read (every 30 seconds while visible).
	if (state.reports[id] && state.reports[id].status !== 'error') return;
	const read = ++reportReads;
	dispatch('report-loading', { key: id, read });
	try {
		const response = await get(`reports/${id}/report.json`);
		const result = classifySource(response.status, response.text);
		dispatch('report-read', result.kind === 'data' ? { key: id, read, data: result.data } : { key: id, read, error: result.kind === 'missing' ? 'The report.json of this run is missing.' : result.message });
	} catch (problem) {
		dispatch('report-read', { key: id, read, error: problem.message });
	}
}, { immediate: true });
// R10.60: the history walk of the test screens. It reads at most 10 report files, only while a test screen shows,
// and keeps each read report in the memory of the page. A new index.json reads it again.
const historyCache = new Map();
// R10.30, R10.66: Evidence shows the run strip of its cell.
const HISTORY_SCREENS = ['tests', 'component', 'page', 'layer', 'evidence'];
// R10.60, R10.73: the Live page shows its comparison only with a usable /live.json, so it reads no history before that.
// R10.62, R10.90: the review screen needs it for the run strip and for "slower than usual".
const needsHistory = computed(() => HISTORY_SCREENS.includes(state.route.screen) || (state.route.screen === 'live' && state.liveUsable)
	|| (['report', 'exceptions', 'run'].includes(state.route.screen) && Boolean(state.index) && shownReportId.value !== null));
const historyKey = computed(() => (state.index ? historyKeyOf(state.index) : null));
let historyReads = 0;
watch(() => [needsHistory.value, historyKey.value], async ([needed, key]) => {
	if (!needed || !state.index || state.adjacent || key === null) return;
	if (state.history?.key === key) return;
	const read = ++historyReads;
	dispatch('history-loading', { key, read });
	const result = await readHistory(state.index, get, historyCache, (history) => dispatch('history-part', { read, history }));
	dispatch('history-read', { read, history: result.history, reportsOmitted: result.reportsOmitted });
}, { immediate: true });
// R10.60: the report of the site layers: the last finished run, or the adjacent report.json. '' is the adjacent one.
const layerReport = computed(() => {
	if (state.adjacent) return state.reports['']?.report ? { reportId: '', report: state.reports[''].report } : null;
	const at = state.history?.status === 'ready' ? lastFinished(state.history.history) : -1;
	return at < 0 ? null : state.history.history[at];
});
// R10.60: Component and Page use the adjacent report.json as the last finished run. It has no history.
const itemHistory = computed(() => {
	if (!state.adjacent) return state.history;
	return layerReport.value ? { status: 'ready', history: [layerReport.value], reportsOmitted: 0 } : null;
});
// R10.81, R10.82: the sidecars of a layer, read once for a report, when the person opens the layer or its column.
// The files that were read stay here, by layer, for a second read of the same report.
let readSidecars = { reportId: null };
let layerReads = 0;
async function readLayer(layer, again = false) {
	const source = layerReport.value;
	if (!source || !SIDECAR_LAYERS.includes(layer)) return;
	const { reportId, report } = source;
	const last = state.layers?.reportId === reportId ? state.layers[layer] : null;
	// A layer with a failed read is read again only when the person opens it again (`again`), never on a new index.
	if (last && !(again && last.status === 'ready' && last.failed)) return;
	const read = ++layerReads;
	dispatch('layer-loading', { reportId, layer, read });
	// R10.81: a contrast sidecar is read only from a report that the index of the store viewer passed. Nothing checked an
	// adjacent report.json, so the page asks for none and says that the data is not served.
	if (state.adjacent && layer === 'contrast') { dispatch('layer-read', { layer, read, values: new Map() }); return; }
	const base = new URL(reportId === '' ? state.reportUrl ?? 'report.json' : `reports/${reportId}/report.json`, window.location.href).href;
	if (readSidecars.reportId !== reportId) readSidecars = { reportId };
	const reader = layerReader(sidecarReader(base), readSidecars[layer] ??= new Map());
	const values = await readLayerSidecars(report, layer, reader.read);
	dispatch('layer-read', { layer, read, values, failed: reader.failed() });
}
// True until the opened layer has its report: the history walk can still run when the person opens the layer.
let layerOpened = false;
// One getter for each value: a getter of a new array calls the watcher on each check of the index.
watch([() => state.route.screen, () => state.route.id, () => layerReport.value?.reportId], ([screen, id, reportId], [screenBefore, idBefore]) => {
	if (screen !== screenBefore || id !== idBefore) layerOpened = true;
	if (screen !== 'layer' || reportId === undefined) return;
	readLayer(id, layerOpened);
	layerOpened = false;
}, { immediate: true });
// R10.7: a screen that changes its own address asks here. pushState and replaceState fire no hashchange, so the action
// `hash` follows each of them.
// R10.63, R10.64, R10.65: a change of filter, viewport, search, tab or sort replaces the history entry. R10.17 item 5: a change on Live adds one.
const writeHash = (hash, { replace = true } = {}) => {
	window.history[replace ? 'replaceState' : 'pushState'](null, '', hash);
	dispatch('hash', hash);
};
// R10.26: a change of the result in focus adds one history entry, also when the address stays the same. `shown` is the
// result on the page. The page goes there itself, so the address and the result change in one step.
const openResult = ({ hash, key, shown }) => {
	if (hash === window.location.hash && key === (state.result ?? shown)) return;
	window.history.pushState({ [RESULT]: key }, '', hash);
	dispatch('hash', { hash, result: key });
};
// R10.73: the adjacent report.json is the comparison report of the Live page. Report data is untrusted: a report that
// fails the model gives none.
const adjacentReport = computed(() => {
	if (!state.adjacent || !state.report) return null;
	try { return markRaw(adaptReport(state.report)); } catch { return null; }
});
// R10.27: the Live page states no comparison while the source or the history walk is read.
// While a new index.json is read, it keeps the last history: the line names the time of its report, and the panel keeps the focus.
// The walk reads the newest report first, so the first report with the shown cell is the answer before the walk ends (R10.73).
// R10.66: the run strip counts the runs, so it takes only a walk that ended: the last one while a new one runs, but not for a
// report that only the new walk holds.
const lastWalk = shallowRef(null);
watch(() => state.history, (history) => { if (history?.status === 'ready') lastWalk.value = history; }, { immediate: true });
const evidenceHistory = computed(() => {
	if (state.history?.status === 'ready') return state.history;
	const id = shownReportId.value;
	const old = lastWalk.value?.history.some((item) => item.reportId === id);
	return !old && (state.history?.key ?? '').split(',').some((row) => row.slice(0, -2) === id) ? null : lastWalk.value;
});
const liveHistory = computed(() => (state.history?.status === 'ready' ? state.history : runningHistory(state.history)));
const liveLoading = computed(() => state.source === 'loading' || Boolean(state.index && !state.adjacent && state.history?.status !== 'ready'));
const loadedReport = computed(() => state.reports[reportKey.value]?.report ?? null);
// R10.22: the header path of the current item, from the loaded data. Labels are text; links come from buildRoute.
// The header path names the item that the Evidence screen opened, after the rules of R10.14 (R10.22).
const pathRoute = computed(() => {
	if (state.route.screen !== 'evidence' || !loadedReport.value) return state.route;
	const item = resolveItem(loadedReport.value, state.route);
	return item.missing ? state.route : { ...state.route, targetId: item.target.id, viewportId: item.viewportId, artifact: item.artifact };
});
const path = computed(() => headerPath(pathRoute.value, {
	index: state.index, report: state.report, adjacent: state.adjacent, time: clockTime,
	hasItem: (targetId, viewportId) => Boolean(targetOf(loadedReport.value, targetId)?.viewports.some((row) => row.id === viewportId)),
	// The report of Component and Page: the last finished run, or the adjacent report (R10.60).
	knows: (screen, id) => {
		const report = layerReport.value?.report;
		return Boolean(report && (screen === 'page' ? targetOf(report, id)?.kind === 'page' : holdsComponent(report, id)));
	},
	hasArtifact: (targetId, viewportId, artifact) => {
		const target = targetOf(loadedReport.value, targetId);
		return Boolean(target && artifact && evidenceTabs(loadedReport.value, target, viewportId).some((tab) => tab.id === artifact));
	},
	progress: state.route.screen === 'run' ? state.progress[state.route.runId]?.progress ?? null : null,
}));
// R10.94: the scope of an Evidence link decides the screen. One finding to decide in it opens the review screen.
const loadedItems = computed(() => (loadedReport.value ? runItems(loadedReport.value) : null));
const linksReview = computed(() => Boolean(loadedReport.value) && state.route.screen === 'evidence'
	&& Boolean(resultPlace(loadedReport.value, loadedItems.value, state.result) ?? reviewPlace(loadedReport.value, loadedItems.value, state.route)));
const review = computed(() => (loadedReport.value ? state.reviews.get(loadedReport.value) ?? null : null));
// R10.93: the decisions live in the memory of the page, so the browser asks before the page closes while one is not copied.
// It asks only for decisions that a screen can still show: the report is next to the page, or the index lists it.
const heldId = (row) => row.ids.find((id) => (id === '' ? state.adjacent : Boolean(state.index?.reports.some((each) => each.id === id && each.available)))) ?? null;
const waiting = (row) => Object.keys(row.decisions).length > 0 && !row.copied;
const uncopied = computed(() => [...state.reviews.values()].some((row) => waiting(row) && heldId(row) !== null));
// R10.24, R10.92: the decisions on an earlier report of the run of Run review, which the person did not copy yet.
const earlierDecisions = computed(() => (state.route.screen !== 'run' || !loadedReport.value ? [] : [...state.reviews]
	.filter(([report, row]) => report !== loadedReport.value && row.runs.includes(state.route.runId) && waiting(row)).map(([, row]) => ({ id: row.ids[0], listed: heldId(row) }))));
const onLeave = (event) => { if (uncopied.value) event.preventDefault(); };
onMounted(() => window.addEventListener('beforeunload', onLeave));
onBeforeUnmount(() => window.removeEventListener('beforeunload', onLeave));
const themeLabel = computed(() => (state.theme === 'dark' ? 'Light theme' : 'Dark theme'));
// R10.60: Tests shows the last finished run, the newest report of the history walk that is not a gap. Until the walk is
// read, or for an id that it never holds (a folder name that is no capture run ID), no report is that one.
const newestReport = computed(() => (state.history?.status === 'ready' ? state.history.history[lastFinished(state.history.history)]?.reportId ?? null : null));
// The page part: a state of R10.27 or the screen of the route.
const view = computed(() => {
	// R10.70: the Live page reads /live.json, not the report data, so it opens in every source state.
	if (state.route.screen === 'live') return 'live';
	if (state.source === 'loading') return 'loading';
	if (state.source === 'error') return 'error';
	if (state.source === 'none') return 'no-data';
	if (state.route.screen === 'run' && state.index && state.route.runId) return 'run';
	if (state.route.screen === 'evidence' && (state.index || state.adjacent)) return linksReview.value ? 'review' : 'evidence';
	if (['report', 'exceptions'].includes(state.route.screen) && (state.index || state.adjacent)) return 'review';
	if (state.route.screen === 'tests' && state.index) return 'tests';
	if (state.route.screen === 'component' && (state.index || state.adjacent) && state.route.id) return 'component';
	if (state.route.screen === 'page' && (state.index || state.adjacent) && state.route.id) return 'page';
	if (state.route.screen === 'layer' && (state.index || state.adjacent)) return 'layer';
	// The router sends every other route to Runs, or to the report of a viewer that holds one report.
	if (!state.index) return 'review';
	return state.index.reports.length || state.index.runs.length || state.index.skipped ? 'runs' : 'empty';
});
watchEffect(() => {
	const progress = state.route.screen === 'run' ? state.progress[state.route.runId]?.progress ?? null : null;
	// The item that opened, as in the header path, which can differ from the item that the link names.
	document.title = pageTitle({ view: view.value, route: pathRoute.value, report: loadedReport.value, progress, date: localTime });
});
</script>

<template>
	<header class="tk-header">
		<span class="tk-mark"><span aria-hidden="true">tk</span><span class="sr-only">test kit</span></span>
		<nav class="tk-nav" aria-label="Main">
			<a v-for="item in nav" :key="item.id" :href="`#${item.id}`" :aria-current="state.screen === item.id ? 'page' : undefined">{{ item.label }}</a>
		</nav>
		<nav v-if="path.length" class="tk-path" aria-label="Path" data-path>
			<ol>
				<li v-for="(part, i) in path" :key="i"><span aria-hidden="true">/</span> <a :href="part.href" :class="{ 'tk-record': part.record }" :title="part.time ?? undefined" :aria-current="i === path.length - 1 ? 'location' : undefined">{{ part.label }}</a></li>
			</ol>
		</nav>
		<div class="tk-end">
			<Button v-if="chip" as="a" variant="outline" size="sm" :href="`#run/${chip.id}`" data-run-chip :title="chip.progress.startedAt">{{ chipText(chip.progress, clockTime) }}</Button>
			<IconTooltip :text="themeLabel">
				<Button type="button" variant="outline" size="icon-sm" :aria-label="themeLabel" data-theme-toggle @click="dispatch('theme')">
					<Sun v-if="state.theme === 'dark'" aria-hidden="true" /><Moon v-else aria-hidden="true" />
				</Button>
			</IconTooltip>
		</div>
	</header>
	<main ref="main" class="tk-main" tabindex="-1">
		<Alert class="mb-4" v-if="state.route.notice" role="status" data-notice><AlertDescription><p>{{ state.route.notice }}</p></AlertDescription></Alert>
		<Alert class="mb-4" v-if="state.refreshError && view === 'runs'" role="status" data-refresh-error><AlertDescription><p>The list could not be read again ({{ state.refreshError }}). It shows the last list read.</p></AlertDescription></Alert>
		<section v-if="view === 'loading'" class="tk-state" data-state="loading" aria-busy="true">
			<span class="sr-only">Loading</span>
			<div v-for="n in 4" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</section>
		<section v-else-if="view === 'error'" class="tk-state" data-state="error">
			<h1>The data cannot be read</h1>
			<p>{{ state.sourceError }}</p>
		</section>
		<OpenReport v-else-if="view === 'no-data'" :open="openReport" />
		<EmptyStore v-else-if="view === 'empty'" />
		<RunsView v-else-if="view === 'runs'" :index="state.index" :read-report="readReport" :running="running" />
		<TestsView v-else-if="view === 'tests'" :index="state.index" :history="state.history" :route="state.route" :running="Boolean(chip)" :layers="state.layers" @query="writeHash" @read-layer="readLayer" />
		<ComponentView v-else-if="view === 'component'" :tab="state.route.tab" :sort="state.route.sort" @query="writeHash" :key="state.route.id" :index="state.index" :history="itemHistory" :id="state.route.id" :running="Boolean(chip)" :adjacent="state.adjacent" :error="state.adjacent ? state.reports['']?.error ?? null : null" @missing="(id) => dispatch('item-gone', id)" />
		<PageView v-else-if="view === 'page'" :tab="state.route.tab" @query="writeHash" :key="state.route.id" :index="state.index" :history="itemHistory" :id="state.route.id" :running="Boolean(chip)" :adjacent="state.adjacent" :error="state.adjacent ? state.reports['']?.error ?? null : null" @missing="(id) => dispatch('item-gone', id)" />
		<LayerView v-else-if="view === 'layer'" :key="`${state.route.id}?${state.route.page}`" :index="state.index" :history="state.history" :route="state.route" :source="layerReport" :layers="state.layers" :adjacent="state.adjacent" :error="state.adjacent ? state.reports['']?.error ?? null : null" :running="Boolean(chip)" />
		<EvidenceView v-else-if="view === 'evidence'" :route="state.route" :entry="state.reports[reportKey] ?? null" :source="reportSource" :adjacent="state.adjacent" :history="evidenceHistory" :index="state.index" :picked="state.result" @open="openResult" @gone="(notice) => dispatch('evidence-gone', notice)" />
		<LiveView v-else-if="view === 'live'" :history="liveHistory" :adjacent="state.adjacent" :adjacent-report="adjacentReport" :loading="liveLoading" :sidebar="state.sidebar" @navigate="writeHash" @usable="dispatch('live-usable')" @sidebar="dispatch('sidebar')" />
		<ReviewView v-else-if="view === 'review'" :key="reportKey" :route="state.route" :entry="state.reports[reportKey] ?? null" :source="reportSource" :adjacent="state.adjacent" :review="review" :lost="Boolean(state.reviewsLost[state.adjacent ? '' : state.route.reportId])" :picked="state.result" :index="state.index" :history="state.history" :cell-history="evidenceHistory" :newest="newestReport === state.route.reportId" :tests-known="!needsHistory || state.history?.status === 'ready'" @open="openResult" @review="(act) => dispatch('review', act)" />
		<RunReview v-else-if="view === 'run'" :key="state.route.runId" :run-id="state.route.runId" :entry="state.progress[state.route.runId] ?? null" :report-id="shownReportId" :unread="state.runUnread[state.route.runId] ?? null" :report-invalid="state.reports[reportKey]?.status === 'error'" :earlier="earlierDecisions">
			<!-- R10.24, R10.90: the review screen shows once the report of the run is listed. -->
			<ReviewView v-if="shownReportId" :key="reportKey" embedded :lost="Boolean(state.reviewsLost[shownReportId])" :ended="!['running', 'stalled'].includes(state.progress[state.route.runId]?.progress?.view)" :route="{ ...state.route, reportId: shownReportId }" :entry="state.reports[reportKey] ?? null" :source="reportSource" :review="review" :picked="state.result" :index="state.index" :history="state.history" :cell-history="lastWalk" :newest="newestReport === shownReportId" :tests-known="!needsHistory || state.history?.status === 'ready'" @open="openResult" @review="(act) => dispatch('review', act)" />
		</RunReview>
	</main>
	<footer class="tk-footer">Local evidence only</footer>
</template>
