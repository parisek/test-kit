<script setup>
// Component (R10.64, R10.66, R10.67, #577): one component of the last finished run, with the tabs Overview, Tests and
// Where used. The facts come from src/report/component.js, which `tests --component` and `query --components` use too.
// Report data is untrusted text: only text nodes. Links come from buildRoute.
import { computed, watch } from 'vue';
import { clockTime } from '../state/time.js';
import { SORTS, componentView } from '../state/component-model.js';
import { buildRoute } from '../state/route.js';
import { unreadNewer } from '../state/tests-model.js';
import EmptyStore from './EmptyStore.vue';
import RunStrip from './RunStrip.vue';
import TimeChart from './TimeChart.vue';
import { Button } from './ui/button';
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
	sort: { type: String, default: null },
});

const TABS = [['overview', 'Overview'], ['tests', 'Tests'], ['where', 'Where used']];
const tab = computed(() => props.tab ?? TABS[0][0]);
const sort = computed(() => props.sort ?? SORTS[0][0]);
const ready = computed(() => props.history?.status === 'ready');
const view = computed(() => (ready.value ? componentView(props.history.history, props.id, { sort: sort.value }) : null));
// R10.67: an id that the last finished run does not hold opens Tests with a notice.
const emit = defineEmits(['missing', 'query']);
// R10.64: a change of the tab or the sort replaces the hash, so a link and Back open the same view.
const open = (fields) => emit('query', buildRoute({ screen: 'component', id: props.id, tab: props.tab, sort: props.sort, ...fields }, { adjacent: props.adjacent }));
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
</script>

<template>
	<section class="tk-component" data-screen="component">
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
			<p class="tk-muted tk-lead" data-last-finished>Results of {{ adjacent ? 'this report' : 'the last finished run' }} (<span class="tk-record" :title="view.generated">{{ clockTime(view.generated) }}</span>).<template v-if="running"> A run is running now: this shows the last finished run.</template></p>
			<Alert class="mb-4" v-for="item in unread" :key="item.id" role="status" data-unread><AlertDescription><p>The report of <span v-if="item.createdAt" class="tk-record" :title="item.createdAt">{{ clockTime(item.createdAt) }}</span><span v-else class="tk-record">{{ item.id }}</span> could not be read. This shows an older run.</p></AlertDescription></Alert>
			<Alert class="mb-4" v-if="history.reportsOmitted" role="status" data-omitted><AlertDescription><p>{{ history.reportsOmitted }} older {{ history.reportsOmitted === 1 ? 'report was' : 'reports were' }} not read: the history reads at most 64 MiB of reports.</p></AlertDescription></Alert>
			<p class="tk-muted" data-source-note>From the reports; the configuration is not loaded.</p>
			<div class="tk-tabs" role="tablist" aria-label="Component view" data-tabs @keydown="tabKey">
				<button v-for="[key, label] in TABS" :id="`component-tab-${key}`" :key="key" type="button" role="tab" class="tk-tab" :aria-selected="tab === key ? 'true' : 'false'" aria-controls="component-panel" :tabindex="tab === key ? 0 : -1" :data-tab="key" @click="open({ tab: key })">{{ label }}</button>
			</div>
			<div id="component-panel" role="tabpanel" :aria-labelledby="`component-tab-${tab}`">

			<template v-if="tab === 'overview'">
				<p v-if="!view.targets.length" class="tk-muted" data-no-target>{{ adjacent ? 'This report' : 'The last finished run' }} has no target of this component. The component map of the run lists it: see Where used.</p>
				<ul v-else class="tk-targets" data-targets>
					<li v-for="target in view.targets" :key="target.targetId" :data-target="target.targetId">
						<div class="tk-target-line">
							<a v-if="target.href" :href="target.href" class="tk-record">{{ target.targetId }}</a>
							<span v-else class="tk-record">{{ target.targetId }}</span>
							<span v-if="target.byPrefix" class="tk-muted" :title="`matched by the prefix ${id}--; it can be a variant or another component`"> by prefix</span>
							<span class="tk-verdict" :data-status="target.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ target.view.word }}</span>
							<span v-if="target.view.incomplete" class="tk-incomplete" :title="target.view.incomplete">incomplete</span>
							<span class="tk-record tk-muted" :title="target.time.ms === null ? undefined : 'measured on the machine of each run'" data-time>{{ target.timeText }}</span>
							<span v-if="target.time.slower" class="tk-slower">slower than usual</span>
						</div>
						<RunStrip v-if="!adjacent" :strip="target.strip" :time-of="timeOf" :label="`Run strip of ${target.targetId}`" />
						<TimeChart v-if="!adjacent" :chart="target.chart" :time-of="timeOf" :label="`Time chart of ${target.targetId}`" />
					</li>
				</ul>
				<p v-if="adjacent && view.targets.length" class="tk-muted" data-needs-store>The run strip and the time chart need the store of the project.</p>
				<p v-if="!adjacent && view.targets.length" class="tk-muted" data-gap-note>A report of the history that could not be read is a gap mark ("not read"); <code>tests --component</code> skips such a report in its results.</p>
				<p v-if="view.targets.length" class="tk-muted" data-time-note>Time is measured on the machine of each run. Slower than usual is a change of time, never a verdict.</p>
				<h2>What is set up</h2>
				<dl class="tk-facts" data-set-up>
					<dt>Test types</dt><dd>{{ view.setUp.labels.length ? view.setUp.labels.join(', ') : 'none in this run' }}</dd>
					<dt>Checks</dt><dd class="tk-record">{{ view.setUp.checks.length ? view.setUp.checks.join(', ') : 'none in this run' }}</dd>
					<dt>Behavior contracts</dt><dd class="tk-record">{{ view.setUp.contracts.length ? view.setUp.contracts.join(', ') : 'none in this run' }}</dd>
				</dl>
				<p class="tk-muted">You judge if it is enough.</p>
			</template>

			<template v-else-if="tab === 'tests'">
				<p v-if="!view.tests.length" class="tk-muted" data-no-tests>{{ adjacent ? 'This report' : 'The last finished run' }} has no test of this component.</p>
				<template v-else>
					<ul v-if="view.targets.length" class="tk-plain-list" data-target-times>
						<li v-for="target in view.targets" :key="target.targetId"><span class="tk-record">{{ target.targetId }}</span> <span class="tk-record tk-muted">{{ target.timeText }}</span><span v-if="target.time.slower" class="tk-slower"> slower than usual</span></li>
					</ul>
					<!-- Least stable compares the runs of the history, so an adjacent report has no sort. -->
					<div v-if="!adjacent" class="tk-filters" role="group" aria-label="Sort">
						<Button :variant="sort === key ? 'secondary' : 'ghost'" size="sm" v-for="[key, label] in SORTS" :key="key" type="button" :aria-pressed="sort === key ? 'true' : 'false'" :data-sort="key" @click="open({ sort: key })">{{ label }}</Button>
					</div>
					<div class="tk-table-box">
						<table class="tk-atlas tk-test-list" data-test-list>
							<thead>
								<tr><th scope="col">Type</th><th scope="col">What it checks</th><th scope="col">Where it runs</th><th scope="col">Last result</th><th scope="col">Last 10 runs</th></tr>
							</thead>
							<tbody>
								<tr v-for="row in view.tests" :key="row.id" :data-test="row.id">
									<th scope="row">{{ row.label }}</th>
									<td class="tk-wrap">{{ row.checks.length ? row.checks.join(', ') : '—' }}</td>
									<td :class="{ 'tk-record': !row.targetScope }">{{ row.targetScope ? 'the target' : row.viewports.join(', ') }}</td>
									<td>
										<span class="tk-verdict" :data-status="row.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ row.view.word }}</span>
										<span v-if="row.view.coverage" class="tk-muted"> {{ row.view.coverage }}</span>
									<span v-if="row.view.incomplete" class="tk-incomplete" :title="row.view.incomplete"> incomplete</span>
									</td>
									<td><span v-if="adjacent" class="tk-muted" data-needs-store>needs the store of the project</span><RunStrip v-else :strip="row.strip" :time-of="timeOf" :label="`Run strip of ${row.label}`" /></td>
								</tr>
							</tbody>
						</table>
					</div>
					<p class="tk-muted" data-time-note>A report holds a time for each target, not for each test type, so the time shows once for each target above the list. Time is measured on the machine of each run. Slower than usual is a change of time, never a verdict.</p>
				</template>
			</template>

			<template v-else>
				<p v-if="!view.where" class="tk-muted" data-no-map>Not in this report: the component map needs the configuration key <code>components.classPrefix</code> (R6.50).</p>
				<template v-else>
					<p class="tk-muted">Measured in the server HTML. A component that only script adds after the load is not listed.</p>
					<section v-for="side in view.where" :key="side.key" :data-side="side.key">
						<h2>{{ side.label }}: <template v-if="side.pagesUnmeasured && !side.pagesMeasured && !side.targets">not measured</template><template v-else>{{ side.pagesUnmeasured ? 'at least ' : '' }}{{ side.targets }} {{ side.targets === 1 ? 'page' : 'pages' }}</template></h2>
						<ul v-if="side.used.length" class="tk-plain-list">
							<li v-for="item in side.used" :key="`${item.targetId}-${item.viewportId}`">
								<a v-if="item.href" :href="item.href" class="tk-record">{{ item.targetId }}</a>
								<span v-else class="tk-record">{{ item.targetId }}</span>
								<span class="tk-muted"> · {{ item.viewportId }} · {{ item.count }}×</span>
							</li>
						</ul>
						<p v-else class="tk-muted" data-none-used>{{ side.pagesUnmeasured ? 'No measured page of this side lists the component. The pages that are not measured can use it.' : 'No page of this side lists the component.' }}</p>
						<p v-if="side.unmeasured.length" class="tk-muted" data-unmeasured>Not measured ({{ side.unmeasured.length }}): <template v-for="(item, i) in side.unmeasured" :key="`${item.targetId}-${item.viewportId}`"><span class="tk-record">{{ item.targetId }} · {{ item.viewportId }}</span> ({{ item.state ?? 'no map' }}{{ item.omitted ? `, ${item.omitted} cut` : '' }}){{ i < side.unmeasured.length - 1 ? ', ' : '' }}</template></p>
					</section>
				</template>
			</template>
			</div>
		</template>
	</section>
</template>
