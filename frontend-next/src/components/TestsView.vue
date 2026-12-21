<script setup>
// Tests atlas (R10.60 to R10.63, R10.67, #577): the targets of the last finished run by test type, with the time
// against the median. The facts come from src/report/atlas.js, which `tests --atlas` uses too (R11.32).
// Report data is untrusted text: only text nodes. Links come from buildRoute.
import { computed, ref, watch } from 'vue';
import { clockTime } from '../state/time.js';
import { NOTICES, buildRoute } from '../state/route.js';
import { FILTER_LABELS, testsView, unreadNewer } from '../state/tests-model.js';

// `history` is the state of the walk (state/viewer.js). `running` says that a run is running now (R10.24).
const props = defineProps({
	index: { type: Object, required: true },
	history: { type: Object, default: null },
	route: { type: Object, required: true },
	running: { type: Boolean, default: false },
});
// A change of filter, viewport or search replaces the history entry (R10.63).
const emit = defineEmits(['query']);

const ready = computed(() => props.history?.status === 'ready');
const view = computed(() => (ready.value ? testsView(props.history.history, props.route) : null));
const unread = computed(() => (ready.value ? unreadNewer(props.index, props.history.history) : []));
const search = ref(props.route.q ?? '');
watch(() => props.route.q, (value) => { search.value = value ?? ''; });
const hrefOf = (fields) => buildRoute({ screen: 'tests', filter: props.route.filter, viewport: props.route.viewport, q: props.route.q, ...fields }) ?? '#tests';
function go(event, fields) {
	event.preventDefault();
	emit('query', hrefOf(fields));
}
// A search that fails the part rules of R10.14 is dropped with a notice; the filter and the viewport stay (R10.63).
const searchDropped = ref(false);
function onSearch() {
	const q = search.value === '' ? null : search.value;
	const href = buildRoute({ screen: 'tests', filter: props.route.filter, viewport: props.route.viewport, q });
	searchDropped.value = href === null;
	emit('query', href ?? hrefOf({ q: null }));
}
const filterOf = computed(() => props.route.filter ?? 'all');
const shownCount = computed(() => (view.value ? view.value.rows.length + view.value.cannotRun.length : 0));
</script>

<template>
	<section class="tk-tests" data-screen="tests">
		<h1>Tests</h1>
		<section v-if="!ready" class="tk-state" data-state="loading" aria-busy="true">
			<span class="sr-only">Loading</span>
			<div v-for="n in 4" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</section>
		<section v-else-if="!view" class="tk-state" data-state="empty">
			<h2>No report could be read</h2>
			<p>The store has no report that loads. Tests shows the results of the last finished run once a comparison writes its report:</p>
			<p><code>npx test-kit run</code></p>
		</section>
		<template v-else>
			<p class="tk-muted tk-lead" data-last-finished>Results of the last finished run (<span class="tk-record" :title="view.generated">{{ clockTime(view.generated) }}</span>).<template v-if="running"> A run is running now: this shows the last finished run.</template></p>
			<p v-for="item in unread" :key="item.id" class="tk-notice" role="status" data-unread>The report of {{ item.createdAt ? clockTime(item.createdAt) : item.id }} could not be read. This shows an older run.</p>
			<p v-if="history.reportsOmitted" class="tk-notice" role="status" data-omitted>{{ history.reportsOmitted }} older {{ history.reportsOmitted === 1 ? 'report was' : 'reports were' }} not read: the history reads at most 64 MiB of reports.</p>
			<p v-if="view.viewportUnknown" class="tk-notice" role="status" data-viewport-unknown>The last finished run has no viewport of that name. All viewports show instead.</p>

			<div v-if="view.project.length" class="tk-project" data-project>
				<span class="tk-muted">Project</span>
				<span v-for="item in view.project" :key="item.kind" class="tk-project-item">
					<span>{{ item.label }}</span>
					<component :is="item.href ? 'a' : 'span'" :href="item.href ?? undefined" class="tk-cell" :data-kind="item.view.kind">
						<span v-if="item.view.kind === 'class'" class="tk-verdict" :data-status="item.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ item.view.word }}</span>
						<span v-else>{{ item.view.word }}</span>
						<span v-if="item.view.incomplete" class="tk-incomplete">{{ item.view.incomplete }}</span>
					</component>
				</span>
			</div>

			<div class="tk-filters" role="group" aria-label="Filter">
				<a v-for="[id, label] in FILTER_LABELS" :key="id" class="tk-filter" :href="hrefOf({ filter: id === 'all' ? null : id })" :aria-current="filterOf === id ? 'true' : undefined" :data-filter="id" @click="go($event, { filter: id === 'all' ? null : id })">{{ label }}</a>
			</div>
			<div class="tk-compare-bar">
				<div v-if="view.viewports.length > 1" class="tk-segments" role="group" aria-label="Viewport">
					<a class="tk-filter" :href="hrefOf({ viewport: null })" :aria-current="view.viewportId === null ? 'true' : undefined" data-viewport="" @click="go($event, { viewport: null })">All viewports</a>
					<a v-for="id in view.viewports" :key="id" class="tk-filter" :href="hrefOf({ viewport: id })" :aria-current="view.viewportId === id ? 'true' : undefined" :data-viewport="id" @click="go($event, { viewport: id })">{{ id }}</a>
				</div>
				<form class="tk-search" role="search" @submit.prevent="onSearch">
					<label for="tk-tests-search" class="tk-muted">Search</label>
					<input id="tk-tests-search" v-model="search" type="search" maxlength="100" autocomplete="off" data-search @change="onSearch">
				</form>
			</div>
			<p v-if="searchDropped" class="tk-notice" role="status" data-search-dropped>{{ NOTICES.search }}</p>
			<p v-if="filterOf === 'no-design'" class="tk-muted" data-no-design-note>By layout records only: a design pair of files or Figma writes screenshots only.</p>

			<div class="tk-table-box">
				<table class="tk-atlas" data-atlas>
					<thead>
						<tr>
							<th scope="col">Target</th>
							<th v-for="column in view.columns" :key="column.kind" scope="col">{{ column.label }}</th>
							<th scope="col">Time</th>
						</tr>
					</thead>
					<tbody>
						<tr v-for="row in view.rows" :key="row.targetId" :data-row="row.targetId">
							<th scope="row">
								<a v-if="row.href" :href="row.href" class="tk-record">{{ row.targetId }}</a>
								<span v-else class="tk-record">{{ row.targetId }}</span>
								<span class="tk-muted tk-kind">{{ row.kind }}</span>
							</th>
							<td v-for="item in row.cells" :key="item.kind" :data-cell="item.kind" :data-kind="item.view.kind">
								<a v-if="item.href" :href="item.href" class="tk-cell">
									<span class="tk-verdict" :data-status="item.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ item.view.word }}</span>
									<span v-if="item.view.coverage" class="tk-muted"> {{ item.view.coverage }}</span>
									<span v-if="item.view.incomplete" class="tk-incomplete"> {{ item.view.incomplete }}</span>
								</a>
								<span v-else class="tk-cell" :class="{ 'tk-hatch': item.view.kind === 'not-selected' }">
									<template v-if="item.view.kind === 'class'">
										<span class="tk-verdict" :data-status="item.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ item.view.word }}</span>
										<span v-if="item.view.incomplete" class="tk-incomplete"> {{ item.view.incomplete }}</span>
									</template>
									<span v-else class="tk-muted">{{ item.view.word }}</span>
								</span>
							</td>
							<td data-time :title="row.time.ms === null ? undefined : 'measured on the machine of each run'">
								<span class="tk-record">{{ row.timeText }}</span>
								<span v-if="row.time.slower" class="tk-slower"> slower than usual</span>
							</td>
						</tr>
						<tr v-for="item in view.cannotRun" :key="`cannot-${item.targetId}`" :data-row="item.targetId" data-cannot-run>
							<th scope="row"><span class="tk-record">{{ item.targetId }}</span><span class="tk-muted tk-kind">{{ item.kind }}</span></th>
							<td v-for="column in view.columns" :key="column.kind" data-kind="cannot-run"><span class="tk-muted" title="no fixture in the styleguide">cannot run</span></td>
							<td><span class="tk-muted">—</span></td>
						</tr>
					</tbody>
				</table>
			</div>
			<p class="tk-muted" data-showing>Showing {{ shownCount }} of {{ view.total }}</p>
			<p v-if="view.notSelected.length" class="tk-muted" data-not-selected>Not selected in this run: {{ view.notSelected.join(', ') }}.</p>
			<p class="tk-muted" data-time-note>Time is measured on the machine of each run. Slower than usual is a change of time, never a verdict.</p>
		</template>
	</section>
</template>
