<script setup>
// The Evidence screen (R10.30): one item of one report with its viewport row, the evidence type tabs and the evidence
// of the selected type. Report data is untrusted: only text nodes, and links built by buildRoute from the route.
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { artifactIndex } from '../../../src/report/classify.js';
import { liveLinkOf } from '../state/live-link.js';
import { EVIDENCE_NOTICES, EVIDENCE_TYPES, STATE_WORDS, availabilityText, cellFacts, compositionLines, allowlistRows, evidenceTabsWithClass, checkList, checksElsewhere, resolveItem, sideNames, viewportRow } from '../state/evidence-model.js';
import { absoluteLines, catalogRows } from '../state/check-model.js';
import { cellResults, cellStrip, decideQueue, tabWord } from '../state/cell-model.js';
import { evidenceHref, exactHref, hasAddress, placeText, resultHref, runItems } from '../state/decide-model.js';
import { itemKey } from '../state/exceptions-model.js';
import { singleKey } from '../state/keys.js';
import { MODE_LIST } from '../state/compare-model.js';
import { buildRoute } from '../state/route.js';
import { clockTime } from '../state/time.js';
import { titleOf } from '../state/title.js';
import AllowlistRows from './AllowlistRows.vue';
import CheckCatalog from './CheckCatalog.vue';
import CollectedTray from './CollectedTray.vue';
import DecidePanel from './DecidePanel.vue';
import ItemNotes from './ItemNotes.vue';
import KeyHelp from './KeyHelp.vue';
import RunStrip from './RunStrip.vue';
import WhereItFails from './WhereItFails.vue';
import AccessibilityEvidence from './evidence/AccessibilityEvidence.vue';
import DesignEvidence from './evidence/DesignEvidence.vue';
import EvidenceDetail from './evidence/EvidenceDetail.vue';
import ScreenshotComparison from './evidence/ScreenshotComparison.vue';

// `entry` is the read of the report (state.reports), `source` the URL of its report.json, `history` the state of the walk
// (R10.60) and `index` the report list, for the times of the run strip.
const props = defineProps({ route: { type: Object, required: true }, entry: { type: Object, default: null }, source: { type: String, required: true }, adjacent: { type: Boolean, default: false }, history: { type: Object, default: null }, index: { type: Object, default: null }, picked: { type: String, default: null } });
const emit = defineEmits(['gone', 'open']);
const report = computed(() => (props.entry?.status === 'ready' ? props.entry.report : null));
const item = computed(() => (report.value ? resolveItem(report.value, props.route) : null));
watch(item, (value) => { if (value?.missing) emit('gone', EVIDENCE_NOTICES[value.notice]); }, { immediate: true });
const row = computed(() => (item.value?.target ? viewportRow(report.value, item.value.target) : []));
const tabs = computed(() => (item.value?.target ? evidenceTabsWithClass(report.value, item.value.target, item.value.viewportId) : []));
const sides = computed(() => sideNames(report.value));
// R10.75: "Open in Live" for the shown cell, built from ids of the report.
const liveHref = computed(() => (item.value?.target ? liveLinkOf(report.value, item.value.target.id, item.value.viewportId) : null));
// R10.27: why a cell has its state: the diagnostic of a failed cell and the availability of A and B.
const facts = computed(() => (item.value?.target ? cellFacts(item.value.target, item.value.viewportId) : { error: null, availability: null }));
// A subject report (one run) has no B side to name (as in 1.x).
// R9.5: what the item is composed of, and where it is used.
const composition = computed(() => compositionLines(report.value, item.value?.target));
// The state of a viewport without a class is a measurement state (DESIGN.md Colors); "unclassified" was measured.
const incompleteWord = (cell) => !cell.cls && cell.word !== STATE_WORDS.complete;
// DESIGN.md: "explained (standing)" takes the explained color, and a state without a class the incomplete color.
const wordMark = (word, cls) => (word === 'explained (standing)' ? 'standing' : incompleteWord({ cls, word }) ? 'incomplete' : undefined);
const availability = computed(() => availabilityText(facts.value.availability, Boolean(report.value?.subject)));
// R10.30: the check list of the item, below the tabs: findings of an absolute check outside the evidence types.
const checks = computed(() => (item.value?.target ? checkList(report.value, item.value.target.id, item.value.viewportId ?? null) : []));
const allowed = computed(() => (item.value?.target ? allowlistRows(report.value, item.value.target.id) : []));
const absolute = computed(() => (item.value?.target ? absoluteLines(report.value, item.value.target, item.value.viewportId ?? null) : []));
const catalog = computed(() => (item.value?.target ? catalogRows(report.value, item.value.target, item.value.viewportId ?? null) : { fired: [], other: [] }));
const link = (viewportId, artifact, mode = null) => buildRoute({ screen: 'evidence', reportId: props.route.reportId, targetId: item.value.target.id, viewportId, artifact, mode }, { adjacent: props.adjacent }) ?? '#';
// R10.31: each mode is a link, so the hash holds it (R10.26) and a shared link opens the same mode. It also names the result
// in focus, so the link opens the same decision.
// The link of the type in view. On the Design tab of a pair without parts the row shows the screenshots: a layout finding in the
// list then owns the link of the tab (R10.35), so one link never opens two results.
const ofTab = computed(() => results.value.rows.find((row) => row.artifact === item.value.artifact && row.viewportId === item.value.viewportId) ?? results.value.rows[0]);
const inViewType = (row) => (row.key === ofTab.value.key ? item.value.artifact : row.artifact);
const hrefOf = (row, mode = null) => (isInView(row) ? link(item.value.viewportId, inViewType(row), mode) : resultHref(row, props.route.reportId, { report: report.value, viewportId: item.value.viewportId, mode, adjacent: props.adjacent }));
const modes = computed(() => (item.value?.artifact === 'screenshot' ? MODE_LIST.map((mode) => {
	const value = mode.id === 'side-by-side' ? null : mode.id;
	return { ...mode, href: (result.value && hrefOf(result.value, value)) ?? link(item.value.viewportId, 'screenshot', value) };
}) : []));
const title = computed(() => titleOf(item.value?.target));
// R10.60: next to an adjacent report.json, which has no Tests, the Component or the Page of the item opens from here.
const itemHref = computed(() => (props.adjacent && ['component', 'page'].includes(item.value?.target?.kind) ? buildRoute({ screen: item.value.target.kind, id: item.value.target.id }) : null));
const selected = computed(() => (item.value?.artifact ? artifactIndex(item.value.target, item.value.viewportId, item.value.artifact) : null));
const elsewhere = computed(() => (item.value?.target ? checksElsewhere(report.value, item.value.target.id, item.value.viewportId ?? null) : null));
// The result in focus: the type in view, or a result of the cell that has no tab.
const items = computed(() => (report.value ? runItems(report.value) : null));
const results = computed(() => (item.value?.target ? cellResults(report.value, item.value, items.value, props.route) : { rows: [], start: 0 }));
// The hash names the result in focus (R10.26). A result that no link can name (R10.14) comes from the history entry instead
// (`picked`). A link without such an entry opens the result that it opens in a new window.
const result = computed(() => results.value.rows.find((row) => row.key === props.picked) ?? results.value.rows[results.value.start] ?? null);
// The shown place: its evidence file is read again for another cell or type.
const placeKey = computed(() => JSON.stringify([props.route.reportId, item.value?.target?.id ?? null, item.value?.viewportId ?? null, item.value?.artifact ?? null]));
// The first row belongs to the type in view, also when the Design tab of a pair without parts shows the screenshots (R10.35).
const isInView = (row) => Boolean(item.value.artifact) && row.key === results.value.rows[0].key;
// The link of a result without a tab names no type (R10.14), so it opens the first type of the cell.
const movesTo = computed(() => (item.value.artifact && item.value.artifact !== tabs.value[0]?.id && results.value.rows.some((row) => !isInView(row) && hrefOf(row)) ? label(tabs.value[0].id) : null));
// R10.7: the App changes the address and the result in focus. A link of this page names its result, so the browser does not
// follow it; a click for another tab or window stays with the browser.
const open = (key, hash = window.location.hash) => emit('open', { hash, key, shown: result.value?.key ?? null });
const newWindow = (event) => event.button > 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey;
function follow({ key, href }, event) {
	if (newWindow(event)) return;
	event.preventDefault();
	open(key, href);
	focusLine(false);
}
// R10.29: the previous and the next item to decide of the run, on the page and with the keys k and j. Not every link can name
// its result (R10.14), so the page names the item it goes to.
const queue = computed(() => decideQueue(items.value, result.value, (row) => hasAddress(row, props.route.reportId, { adjacent: props.adjacent })));
const queueLine = ref(null);
// The parts of the line. An item that no link names exactly is a button, because its address opens another result in a new tab.
const steps = computed(() => [['previous', 'Previous'], ['next', queue.value.index < 0 ? 'First' : 'Next']].filter(([id]) => queue.value[id])
	.map(([id, text]) => ({ id, text, to: queue.value[id], href: exactHref(queue.value[id], props.route.reportId, { report: report.value, adjacent: props.adjacent }) })));
const queueHref = (to) => evidenceHref(to, props.route.reportId, { report: report.value, adjacent: props.adjacent });
// The focus moves with the item, so a key never acts on the item that was in focus before.
const heading = ref(null);
let waiting = false;
const focusLine = (always) => nextTick(() => {
	waiting = false;
	if (!always && document.activeElement && document.activeElement !== document.body) return;
	// The page of another report has no line and no title until the report is read. A failed read has its own
	// title, and a run without an item to decide has no line.
	const place = queueLine.value ?? heading.value;
	waiting = !place;
	place?.focus();
});
// This runs before the page changes. A failed report is read again, so its title can go away with the focus.
const screen = ref(null);
watch(() => props.entry?.status, (status) => {
	if (screen.value?.contains(document.activeElement)) waiting = true;
	if (waiting && ['ready', 'error'].includes(status)) focusLine(false);
});
// Without an event a key acted. A click that opens another tab or window leaves this page alone.
function goTo(to, event = null) {
	const href = queueHref(to);
	if (!href || (event && newWindow(event))) return;
	event?.preventDefault();
	open(itemKey(to), href);
	focusLine(!event);
}
// Every other link of the page to itself, such as the tab in view, the viewport or the header path, opens the result that it
// opens in a new window. The browser would keep the history entry with its result.
function onClick(event) {
	if (event.defaultPrevented || newWindow(event)) return;
	const to = event.target?.closest?.('a[href]');
	if (!to || to.target === '_blank' || to.getAttribute('href') !== window.location.hash || !results.value.rows.length) return;
	event.preventDefault();
	open(results.value.rows[results.value.start].key);
}
onMounted(() => document.addEventListener('click', onClick));
onBeforeUnmount(() => document.removeEventListener('click', onClick));
// R10.14: a type without a value in the hash. A link of a run that has no finding of it can only open the item.
const noTab = computed(() => Boolean(result.value) && (result.value.viewportId === null || !EVIDENCE_TYPES.some((type) => type.id === result.value.artifact)));
// The type in view, or the bare cell without one: its notes hold the capture warnings, which show on every cell (R5.11).
const inView = computed(() => (item.value.artifact ? results.value.rows[0] : { targetId: item.value.target.id, viewportId: item.value.viewportId ?? null, artifact: null, findings: [] }));
// R10.66: the run strip of the result in focus.
const strip = computed(() => (result.value && !props.adjacent && props.history?.status === 'ready' ? cellStrip(props.history.history, props.route.reportId, report.value, result.value) : null));
const times = computed(() => new Map((props.index?.reports ?? []).map((row) => [row.id, row.createdAt])));
const timeOf = (id) => (times.value.get(id) ? clockTime(times.value.get(id)) : null);
const shortcuts = inject('shortcuts', ref(true));
const collected = inject('collected', ref([]));
const panel = ref(null);
// Keys 1 to 4 act only while the focus is in the decision group of the result (R10.29, R10.40).
function onKey(event) {
	if (!shortcuts.value || event.defaultPrevented || event.target?.closest?.('[role=dialog]')) return;
	const key = singleKey(event);
	if (key === 'j' || key === 'k') {
		const to = key === 'j' ? queue.value.next : queue.value.previous;
		if (!to) return;
		event.preventDefault();
		goTo(to);
	} else if (['1', '2', '3', '4'].includes(key) && panel.value?.holds(document.activeElement) && panel.value.key(key)) event.preventDefault();
}
onMounted(() => document.addEventListener('keydown', onKey));
onBeforeUnmount(() => document.removeEventListener('keydown', onKey));
const label = (id) => EVIDENCE_TYPES.find((type) => type.id === id)?.label ?? id;
</script>

<template>
	<section ref="screen" class="tk-evidence" data-screen="evidence">
		<div v-if="!entry || entry.status === 'loading'" class="tk-state" aria-busy="true" data-state="loading">
			<span class="sr-only">Loading</span>
			<div v-for="n in 3" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</div>
		<div v-else-if="entry.status === 'error'" class="tk-state" data-state="error">
			<h1 ref="heading" tabindex="-1">The report cannot be read</h1>
			<p>{{ entry.error }}</p>
		</div>
		<div v-else-if="item && !item.missing" class="tk-columns">
			<div class="tk-main-column">
				<p v-for="notice in item.notices" :key="notice" class="tk-notice" role="status" data-notice>{{ EVIDENCE_NOTICES[notice] }}</p>
				<nav v-if="queue.total" ref="queueLine" class="tk-position tk-queue" tabindex="-1" aria-label="Items to decide" data-queue>
					<p class="tk-muted" role="status" data-position>{{ queue.index < 0 ? `${queue.total} to decide in this run` : `${queue.index + 1} of ${queue.total} to decide` }}<span v-if="queue.index >= 0" class="sr-only">: {{ title }}, {{ placeText(result) }}</span><template v-if="shortcuts"> · keys j and k</template></p>
					<component :is="step.href ? 'a' : 'button'" v-for="step in steps" :key="step.id" :href="step.href ?? undefined" :type="step.href ? undefined : 'button'" :title="`${step.to.title} · ${placeText(step.to)}`" :data-queue-step="step.id" @click="goTo(step.to, step.href ? $event : null)">{{ step.text }}</component>
				</nav>
				<p v-if="queue.passed.length" class="tk-muted" data-queue-passed>Previous and Next pass {{ queue.passed.length === 1 ? 'an item' : `${queue.passed.length} items` }} that no link can open, because an ID holds a character that a link cannot carry: <template v-for="(row, i) in queue.passed.slice(0, 5)" :key="i">{{ i ? ', ' : '' }}{{ row.title }} · <span class="tk-record">{{ placeText(row) }}</span></template><template v-if="queue.passed.length > 5"> and {{ queue.passed.length - 5 }} more</template>. The page of the run, in the path at the top, shows {{ queue.passed.length === 1 ? 'it' : 'them' }}.</p>
				<h1 ref="heading" tabindex="-1">{{ title }}</h1>
				<p v-if="item.target.path" class="tk-record tk-muted">{{ item.target.path }}</p>
				<p v-if="itemHref"><a :href="itemHref" class="tk-layer-link" data-item-link>Open the {{ item.target.kind }}</a></p>
				<p v-if="liveHref" class="tk-open-live"><a :href="liveHref" data-open-live>Open in Live</a></p>
				<p v-if="composition.composedOf" class="tk-muted" data-composed-of>Composed of: {{ composition.composedOf }}</p>
				<p v-if="composition.usedOn" class="tk-muted" data-used-on>Used on: {{ composition.usedOn }}</p>
				<!-- DESIGN.md: viewport, evidence type and mode are one group named "View" for assistive technology. The modes sit with the images. -->
				<div role="group" aria-label="View" :aria-owns="modes.length ? 'tk-view-modes' : undefined" data-view-group>
				<nav class="tk-viewports" aria-label="Viewports" data-viewports>
					<template v-for="cell in row" :key="cell.id">
						<a v-if="cell.present" :href="link(cell.id, item.artifact)" class="tk-filter" :aria-current="cell.id === item.viewportId ? 'true' : undefined" :data-viewport="cell.id">
							<span class="tk-verdict" :data-status="cell.cls ?? 'none'"><span class="tk-dot" aria-hidden="true"></span><span>{{ cell.id }} · <span :class="{ 'tk-incomplete': incompleteWord(cell) }">{{ cell.word }}</span></span></span>
						</a>
						<!-- A viewport of the report that the item has no cell for: shown, not a link (principle 1). -->
						<span v-else class="tk-filter tk-filter-static" :data-viewport="cell.id" data-absent><span class="tk-verdict" data-status="none"><span class="tk-dot" aria-hidden="true"></span><span>{{ cell.id }} · <span class="tk-incomplete">{{ cell.word }}</span></span></span></span>
					</template>
				</nav>
				<p v-if="availability" class="tk-record tk-muted" data-availability>{{ availability }}</p>
				<p v-if="facts.error" class="tk-notice" role="status" data-cell-error>{{ facts.error }}</p>
				<nav v-if="tabs.length" class="tk-tabs" aria-label="Evidence type" data-tabs>
					<a v-for="tab in tabs" :key="tab.id" :href="link(item.viewportId, tab.id)" class="tk-tab" :aria-current="tab.id === item.artifact ? 'true' : undefined" :data-tab="tab.id">{{ tab.label }}<span v-if="tab.word" class="tk-verdict" :data-status="tab.cls ?? 'none'" :data-word="wordMark(tabWord(report, items, item, tab).word, tab.cls)">&nbsp;·&nbsp;<span class="tk-dot" aria-hidden="true"></span>{{ tabWord(report, items, item, tab).word }}{{ ' ' }}<span v-if="tabWord(report, items, item, tab).count" class="tk-count" :data-status="tab.cls ?? 'unclassified'" data-tab-count>{{ tabWord(report, items, item, tab).count }}</span></span></a>
				</nav>
				<p v-else-if="!results.rows.length" class="tk-muted" data-no-evidence>This cell has no evidence in this report.</p>
				</div>
				<ItemNotes :report="report" :item="inView" :signals="false" data-cell-notes />
				<ItemNotes v-if="result && result.key !== inView.key" :report="report" :item="result" :cell="false" :signals="false" data-result-notes />
				<section v-if="checks.length || allowed.length || elsewhere || absolute.length || catalog.fired.length || catalog.other.length" class="tk-checks" aria-labelledby="tk-checks-title" data-check-list>
					<h2 id="tk-checks-title">Checks</h2>
					<ul v-if="checks.length" class="tk-check-rows">
						<li v-for="finding in checks" :key="finding.key" data-check-finding>
							<span>{{ finding.message }}</span>
							<span class="tk-record tk-muted">{{ [finding.check, finding.where, finding.place].filter(Boolean).join(' · ') }}</span>
							<span class="tk-verdict" :data-status="finding.status"><span class="tk-dot" aria-hidden="true"></span>{{ finding.word }}</span>
						</li>
					</ul>
					<p v-if="elsewhere" class="tk-muted" data-checks-elsewhere>{{ elsewhere.count }} {{ elsewhere.count === 1 ? 'finding of a check' : 'findings of checks' }} without a tab {{ elsewhere.count === 1 ? 'is' : 'are' }} at other viewports: {{ elsewhere.viewports.join(', ') }}<template v-if="elsewhere.omitted"> and {{ elsewhere.omitted }} more</template>.</p>
					<CheckCatalog :lines="absolute" :catalog="catalog" />
					<AllowlistRows v-if="allowed.length" :items="allowed" />
				</section>
				<p v-if="tabs.length" class="tk-muted" data-checks-note>Only the checks set up in the config run. Nothing runs by default.</p>
				<div v-if="results.rows.length > (item.artifact ? 1 : 0)" class="tk-filters" role="group" aria-label="Result in focus" data-results>
					<component :is="hrefOf(row, route.mode) ? 'a' : 'button'" v-for="row in results.rows" :key="row.key" :href="hrefOf(row, route.mode) ?? undefined" :type="hrefOf(row, route.mode) ? undefined : 'button'" class="tk-filter tk-button" :aria-current="hrefOf(row, route.mode) && row === result ? 'true' : undefined" :aria-pressed="hrefOf(row, route.mode) ? undefined : row === result ? 'true' : 'false'" :data-result="row.artifact" @click="hrefOf(row, route.mode) ? follow({ key: row.key, href: hrefOf(row, route.mode) }, $event) : open(row.key)">
						<span class="tk-verdict" :data-status="row.cls ?? 'none'" :data-word="wordMark(row.word, row.cls)"><span class="tk-dot" aria-hidden="true"></span>{{ row.label }} · {{ row.word }}</span>
					</component>
				</div>
				<p v-if="results.rows.length > (item.artifact ? 1 : 0)" class="tk-muted" data-results-note>This list holds the type in view and each result without a tab. The selected one is the subject of Decide, Where it fails and Runs of this result.<template v-if="movesTo"> The link of a result without a tab opens its item with the {{ movesTo }} evidence.</template></p>
				<ScreenshotComparison v-if="item.artifact === 'screenshot'" :screenshot="selected" :source="source" :item="title" :viewport-id="item.viewportId" :sides="sides" :limit="report.meta?.matchBelow ?? null" :mode="route.mode" :modes="modes" @follow="(mode, event) => result && follow({ key: result.key, href: mode.href }, event)" />
				<AccessibilityEvidence v-else-if="item.artifact === 'a11y'" :key="`${route.reportId} ${placeKey}`" :report="report" :target-id="item.target.id" :viewport-id="item.viewportId" :artifact="selected" :source="source" :adjacent="adjacent" />
				<DesignEvidence v-else-if="item.artifact === 'layout'" :key="`${route.reportId} ${placeKey}`" :report="report" :target-id="item.target.id" :viewport-id="item.viewportId" :item="title" :layout="selected ?? null" :screenshot="artifactIndex(item.target, item.viewportId, 'screenshot') ?? null" :source="source" :sides="sides" />
				<EvidenceDetail v-else-if="item.artifact" :key="`${route.reportId} ${placeKey}`" :report="report" :target-id="item.target.id" :kind="item.artifact" :label="label(item.artifact)" :artifact="selected" :source="source" :sides="sides" />
				<section v-if="result" aria-labelledby="tk-strip-title" data-cell-history>
					<h2 id="tk-strip-title">Runs of this result</h2>
					<p v-if="adjacent" class="tk-muted" data-needs-store>The run strip needs the store of the project.</p>
					<p v-else-if="!strip" class="tk-muted" role="status" data-history-loading>Reading the last runs.</p>
					<template v-else>
						<RunStrip :strip="strip" :time-of="timeOf" :label="`Run strip of ${title}, ${result.label}`" @follow="(mark, event) => follow({ key: result.key, href: mark.href }, event)" />
						<p v-if="strip.note" class="tk-muted" data-strip-note>{{ strip.note }}</p>
						<p v-if="history.reportsOmitted" class="tk-muted" data-omitted>{{ history.reportsOmitted }} older {{ history.reportsOmitted === 1 ? 'report was' : 'reports were' }} not read: the history reads at most 64 MiB of reports.</p>
					</template>
					<p v-if="noTab" class="tk-muted" data-no-tab-note>{{ result.label }} has no tab. A copied link to a run or an item without a finding of it opens the item, with another result in focus when it has one.</p>
				</section>
				<WhereItFails v-if="result?.decide" :key="`${route.reportId} ${result.key}`" :report="report" :item="result" :to-decide="items.toDecide" :source="source" :report-id="route.reportId" :adjacent="adjacent" @follow="follow" />
			</div>
			<aside class="tk-context" aria-label="Decision" data-context>
				<template v-if="result?.decide">
					<DecidePanel :key="`${route.reportId} ${result.key}`" ref="panel" :report="report" :item="result" :source="source" :report-id="route.reportId" :adjacent="adjacent" />
				</template>
				<section v-else data-no-decision>
					<h2>Decide</h2>
					<p class="tk-muted">{{ result ? `${result.label}: ${result.word}. Only an unexplained result needs a decision.` : 'This cell has no result to decide.' }}</p>
				</section>
				<!-- The keys of the screen: 1 to 4 here, s in the comparison. The help also turns them off (WCAG 2.1.4). -->
				<div class="tk-position"><p v-if="shortcuts && result?.decide" class="tk-muted" data-decide-keys>Keys 1 to 4 act while the focus is in Decide.</p><KeyHelp /></div>
				<CollectedTray :entries="collected" />
			</aside>
		</div>
	</section>
</template>
