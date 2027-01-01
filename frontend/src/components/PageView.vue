<script setup>
// Page (R10.65, R10.66, R10.67, #577): one page target of the last finished run, with the tabs Structure, Tests and
// History. The facts come from src/report/page.js. `tests --page` shares the component map (R11.32).
// Report data is untrusted text: only text nodes. Links come from buildRoute.
import { computed, watch } from 'vue';
import { clockTime } from '../state/time.js';
import { pageView } from '../state/page-model.js';
import { buildRoute } from '../state/route.js';
import { unreadNewer } from '../state/tests-model.js';
import AllowlistRows from './AllowlistRows.vue';
import CheckCatalog from './CheckCatalog.vue';
import EmptyStore from './EmptyStore.vue';
import RunStrip from './RunStrip.vue';
import TimeChart from './TimeChart.vue';
import { Alert, AlertDescription } from './ui/alert';

// `history` is the state of the walk (state/viewer.js). Next to an adjacent report.json it holds that report only, and a
// part that needs history says so (R10.60). `error` says why that report cannot be read. `running` says that a run is running now (R10.24).
const props = defineProps({
	index: { type: Object, default: null },
	history: { type: Object, default: null },
	id: { type: String, required: true },
	running: { type: Boolean, default: false },
	adjacent: { type: Boolean, default: false },
	error: { type: String, default: null },
	// The view state of the hash (R10.26). Null is the default.
	tab: { type: String, default: null },
});
// R10.67: an id that the last finished run does not hold opens Tests with a notice.
const emit = defineEmits(['missing', 'query']);
// R10.65: a change of the tab replaces the hash, so a link and Back open the same view.
const open = (fields) => emit('query', buildRoute({ screen: 'page', id: props.id, tab: props.tab, ...fields }, { adjacent: props.adjacent }));

const TABS = [['structure', 'Structure'], ['tests', 'Tests'], ['history', 'History']];
const tab = computed(() => props.tab ?? TABS[0][0]);
const ready = computed(() => props.history?.status === 'ready');
const view = computed(() => (ready.value ? pageView(props.history.history, props.id) : null));
watch(() => view.value?.missing, (missing) => { if (missing) emit('missing', props.id); }, { immediate: true });
// R10.60: a newer report that could not be read is named above the result.
const unread = computed(() => (ready.value ? unreadNewer(props.index, props.history.history) : []));
// The 1.x tabs component (DESIGN.md): arrow keys, Home and End move between the tabs.
function tabKey(event) {
	// A key with a modifier belongs to the browser: Alt and the left arrow go back.
	if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
	const keys = TABS.map(([key]) => key);
	const at = keys.indexOf(tab.value);
	const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: keys.length - 1 }[event.key];
	if (next === undefined) return;
	event.preventDefault();
	const key = keys[(next + keys.length) % keys.length];
	open({ tab: key });
	event.currentTarget.querySelector(`[data-tab=${key}]`)?.focus();
}
const timeOf = (reportId) => {
	const at = props.index?.reports.find((row) => row.id === reportId)?.createdAt;
	return at ? clockTime(at) : null;
};
const STATE_WORD = { 'not-recorded': 'not recorded' };
</script>

<template>
	<section class="tk-component tk-page" data-screen="page">
		<h1><span class="tk-record">{{ id }}</span></h1>
		<section v-if="error" class="tk-state" data-state="error">
			<h2>The report cannot be read</h2>
			<p>{{ error }}</p>
		</section>
		<section v-else-if="!ready" class="tk-state" data-state="loading" aria-busy="true">
			<span class="sr-only">Loading</span>
			<div v-for="n in 4" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</section>
		<EmptyStore v-else-if="!view" level="h2" :index="index" />
		<section v-else-if="view.missing" class="tk-state" data-state="loading" aria-busy="true"><span class="sr-only">Loading</span></section>
		<template v-else>
			<p v-if="view.title" class="tk-muted" data-title>{{ view.title }}</p>
			<p v-if="view.liveHref" class="tk-open-live"><a :href="view.liveHref" data-open-live>Open in Live</a></p>
			<!-- Above the result (R10.60): a reader meets the unread newer report before the class of the older one. -->
			<Alert class="mb-4" v-for="item in unread" :key="item.id" role="status" data-unread><AlertDescription><p>The report of <span v-if="item.createdAt" class="tk-record" :title="item.createdAt">{{ clockTime(item.createdAt) }}</span><span v-else class="tk-record">{{ item.id }}</span> could not be read. This shows an older run.</p></AlertDescription></Alert>
			<p class="tk-muted tk-lead" data-last-finished>Results of {{ adjacent ? 'this report' : 'the last finished run' }} (<span class="tk-record" :title="view.generated">{{ clockTime(view.generated) }}</span>): <span class="tk-verdict" :data-status="view.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ view.view.word }}</span><span v-if="view.view.incomplete" class="tk-incomplete" :title="view.view.incomplete"> incomplete</span>.<template v-if="running"> A run is running now: this shows the last finished run.</template></p>
			<Alert class="mb-4" v-if="history.reportsOmitted" role="status" data-omitted><AlertDescription><p>{{ history.reportsOmitted }} older {{ history.reportsOmitted === 1 ? 'report was' : 'reports were' }} not read: the history reads at most 64 MiB of reports.</p></AlertDescription></Alert>
			<div class="tk-tabs" role="tablist" aria-label="Page view" data-tabs @keydown="tabKey">
				<button v-for="[key, label] in TABS" :id="`page-tab-${key}`" :key="key" type="button" role="tab" class="tk-tab" :aria-selected="tab === key ? 'true' : 'false'" aria-controls="page-panel" :tabindex="tab === key ? 0 : -1" :data-tab="key" @click="open({ tab: key })">{{ label }}</button>
			</div>
			<div id="page-panel" role="tabpanel" :aria-labelledby="`page-tab-${tab}`">
				<template v-if="tab === 'structure'">
					<p v-if="!view.hasMap" class="tk-muted" data-no-map>Not in this report: the component map needs the configuration key <code>components.classPrefix</code> (R6.50).</p>
					<template v-else>
						<p class="tk-muted">The components in the server HTML. A component difference in the styleguide never changes the class of the page.</p>
						<section v-for="side in view.structure" :key="`${side.viewportId}-${side.side}`" :data-map="`${side.viewportId}-${side.side}`">
							<h2><span class="tk-record">{{ side.viewportId }}</span> · {{ side.label }}</h2>
							<p v-if="!side.measured" class="tk-muted" data-not-measured>Not measured: {{ STATE_WORD[side.state] ?? side.state }}.</p>
							<p v-else-if="!side.items.length && !side.omitted" class="tk-muted">No component in the server HTML.</p>
							<div v-if="side.items.length" class="tk-table-box">
								<table class="tk-atlas" data-structure>
									<thead><tr><th scope="col">Component</th><th scope="col">In the styleguide</th><th scope="col">Behavior contract on this page</th></tr></thead>
									<tbody>
										<tr v-for="item in side.items" :key="item.id" :data-component="item.id">
											<th scope="row">
												<a v-if="item.href" :href="item.href" class="tk-record">{{ item.id }}</a>
												<span v-else class="tk-record">{{ item.id }}</span>
												<span class="tk-muted"> {{ item.count }}×</span>
											</th>
											<td>
												<template v-if="item.result">
													<span class="tk-verdict" :data-status="item.result.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ item.result.view.word }}</span>
													<span v-if="item.result.view.incomplete" class="tk-incomplete" :title="item.result.view.incomplete"> incomplete</span>
													<span v-if="item.result.byPrefix" class="tk-muted" :title="`matched by the prefix ${item.id}--; it can be a variant or another component`"> by prefix</span>
												</template>
												<span v-else class="tk-muted">not tested in this run</span>
											</td>
											<td>
												<template v-if="item.contract">
													<span class="tk-verdict" :data-status="item.contract.status"><span class="tk-dot" aria-hidden="true"></span>{{ item.contract.word }}</span>
													<span v-if="item.contract.incomplete" class="tk-incomplete" :title="item.contract.incomplete"> incomplete</span>
												</template>
												<span v-else class="tk-muted">—</span>
											</td>
										</tr>
									</tbody>
								</table>
							</div>
							<p v-if="side.omitted" class="tk-muted" data-omitted-items>{{ side.omitted }} {{ side.items.length ? 'more ' : '' }}{{ side.omitted === 1 ? 'component is' : 'components are' }} not in this report, so their results are not shown here: a report keeps at most 500 components for each side and 20000 in all.<template v-if="!adjacent"> Open Tests to see each component of the styleguide.</template></p>
						</section>
					</template>
				</template>

				<template v-else-if="tab === 'tests'">
					<div class="tk-table-box">
						<table class="tk-atlas" data-page-tests>
							<thead><tr><th scope="col">Type</th><th v-for="viewportId in view.tests.viewports" :key="viewportId" scope="col" class="tk-record">{{ viewportId }}</th></tr></thead>
							<tbody>
								<tr v-for="row in view.tests.rows" :key="row.kind" :data-test="row.kind">
									<th scope="row">{{ row.label }}</th>
									<td v-for="cell in row.cells" :key="cell.viewportId ?? 'target'" :colspan="row.targetScope ? view.tests.viewports.length : undefined" :data-kind="cell.view.kind">
										<component :is="cell.href ? 'a' : 'span'" :href="cell.href ?? undefined" class="tk-cell" :class="{ 'tk-hatch': cell.view.kind === 'not-selected' }">
											<template v-if="cell.view.kind === 'class'">
												<span class="tk-verdict" :data-status="cell.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ cell.view.word }}</span>
												<span v-if="cell.view.incomplete" class="tk-incomplete" :title="cell.view.incomplete"> incomplete</span>
											</template>
											<span v-else class="tk-muted">{{ cell.view.word }}</span>
											<span v-if="row.targetScope" class="tk-muted"> (the target)</span>
										</component>
									</td>
								</tr>
							</tbody>
						</table>
					</div>
					<h2>Absolute checks</h2>
					<ul v-if="view.checks.length" class="tk-check-rows" data-check-list>
						<li v-for="item in view.checks" :key="item.key" data-check-finding>
							<a v-if="item.href" :href="item.href">{{ item.message }}</a>
							<span v-else>{{ item.message }}</span>
							<span class="tk-record tk-muted">{{ [item.check, item.where, item.place].filter(Boolean).join(' · ') }}</span>
							<span class="tk-verdict" :data-status="item.status"><span class="tk-dot" aria-hidden="true"></span>{{ item.word }}</span>
						</li>
					</ul>
					<p v-for="line in view.checkNotes" :key="line" class="tk-muted" data-check-note>{{ line }}</p>
					<CheckCatalog :lines="view.results" :catalog="view.catalog" none="No absolute check of the catalog has a finding on this page." />
					<AllowlistRows v-if="view.allowed.length" :items="view.allowed" />
				</template>

				<template v-else>
					<div class="tk-target-line" data-time>
						<span>Time</span>
						<span class="tk-record tk-muted">{{ view.timeText }}</span>
						<span v-if="view.time.slower" class="tk-slower">slower than usual</span>
					</div>
					<p v-if="adjacent" class="tk-muted" data-needs-store>The run strip and the time chart need the store of the project.</p>
					<RunStrip v-else :strip="view.strip" :time-of="timeOf" :label="`Run strip of ${id}`" />
					<TimeChart v-if="!adjacent" :chart="view.chart" :time-of="timeOf" :label="`Time chart of ${id}`" />
					<p v-if="!adjacent" class="tk-muted" data-gap-note>A report of the history that could not be read is a gap mark ("not read").</p>
					<p class="tk-muted" data-time-note>Time is measured on the machine of each run. Slower than usual is a change of time, never a verdict.</p>
				</template>
			</div>
		</template>
	</section>
</template>
