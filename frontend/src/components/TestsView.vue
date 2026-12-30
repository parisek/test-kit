<script setup>
// Tests atlas (R10.60 to R10.63, R10.67, #577): the targets of the last finished run by test type, with the time
// against the median. The facts come from src/report/atlas.js, which `tests --atlas` uses too (R11.32).
// Report data is untrusted text: only text nodes. Links come from buildRoute.
import { computed, nextTick, ref, watch } from 'vue';
import EmptyStore from './EmptyStore.vue';
import LayerCell from './layers/LayerCell.vue';
import { clockTime } from '../state/time.js';
import { NOTICES, buildRoute } from '../state/route.js';
import { FILTER_LABELS, testsView, unreadNewer } from '../state/tests-model.js';
import { Button } from './ui/button';
import { Alert, AlertDescription } from './ui/alert';

// `history` is the state of the walk (state/viewer.js). `running` says that a run is running now (R10.24).
const props = defineProps({
	index: { type: Object, required: true },
	history: { type: Object, default: null },
	route: { type: Object, required: true },
	running: { type: Boolean, default: false },
	// R10.85: the sidecars read for the layer columns (state/viewer.js), or null.
	layers: { type: Object, default: null },
});
// `query`: a change of filter, viewport or search replaces the history entry (R10.63). `read-layer`: the person opens a
// layer column, so the page reads its sidecars (R10.81, R10.85).
const emit = defineEmits(['query', 'read-layer']);

const ready = computed(() => props.history?.status === 'ready');
const view = computed(() => (ready.value ? testsView(props.history.history, props.route, props.layers) : null));
const unread = computed(() => (ready.value ? unreadNewer(props.index, props.history.history) : []));
const search = ref(props.route.q ?? '');
watch(() => props.route.q, (value) => { search.value = value ?? ''; });
// The links carry the viewport that shows: an id that the run does not have leaves with the next change.
const base = () => ({ screen: 'tests', filter: props.route.filter, viewport: view.value ? view.value.viewportId : props.route.viewport, q: props.route.q });
const hrefOf = (fields) => buildRoute({ ...base(), ...fields }) ?? '#tests';
function go(event, fields) {
	event.preventDefault();
	// A click from the search field fires `change` first: the notice of that search stays, and the next change clears it.
	if (!droppedNow) searchDropped.value = false;
	droppedNow = false;
	emit('query', hrefOf(fields));
}
// A search that fails the part rules of R10.14 is dropped with a notice; the filter and the viewport stay (R10.63).
const searchDropped = ref(false);
let droppedNow = false;
function onSearch() {
	const q = search.value.trim() || null;
	// Enter fires `change` and `submit`: the second one has nothing new, so it keeps the notice of the first.
	if (q === ((props.route.q ?? '').trim() || null)) return;
	const href = buildRoute({ ...base(), q });
	searchDropped.value = href === null;
	droppedNow = searchDropped.value;
	// The field shows the search in use, never the dropped text.
	if (searchDropped.value) search.value = '';
	// The filter and the viewport stay; only the search is dropped.
	emit('query', href ?? hrefOf({ q: null }));
}
// A read ends without a click, so a status text says it. The button of the read then goes away: the focus moves to the
// link of its column (PRODUCT.md, Accessibility).
const readStatus = ref('');
watch(() => Object.fromEntries((view.value?.layers ?? []).map((layer) => [layer.id, layer.reading])), async (now, before) => {
	const done = (view.value?.layers ?? []).find((layer) => before?.[layer.id] === 'loading' && now[layer.id] === 'ready');
	if (!done) {
		// A new run takes the place of the report while its column is read: the read is over and nothing reads now.
		if (Object.entries(before ?? {}).some(([id, reading]) => reading === 'loading' && now[id] !== 'loading')) readStatus.value = '';
		return;
	}
	// This runs before the page changes, so the button of the read still has the focus here.
	const hadFocus = document.activeElement?.dataset.readLayer === done.id;
	readStatus.value = `The ${done.label} is read.`;
	await nextTick();
	if (hadFocus) root.value?.querySelector(`[data-layer-column=${done.id}] a`)?.focus();
});
const root = ref(null);
function readLayer(layer) {
	readStatus.value = `Reading the ${layer.label}.`;
	emit('read-layer', layer.id);
}
const filterOf = computed(() => props.route.filter ?? 'all');
const shownCount = computed(() => (view.value ? view.value.rows.length + view.value.cannotRun.length : 0));
</script>

<template>
	<section ref="root" class="tk-tests" data-screen="tests">
		<h1>Tests</h1>
		<section v-if="!ready" class="tk-state" data-state="loading" aria-busy="true">
			<span class="sr-only">Loading</span>
			<div v-for="n in 4" :key="n" class="tk-skeleton" aria-hidden="true"></div>
		</section>
		<EmptyStore v-else-if="!view" level="h2" :index="index" />
		<template v-else>
			<p class="tk-muted tk-lead" data-last-finished>Results of the last finished run (<span class="tk-record" :title="view.generated">{{ clockTime(view.generated) }}</span>).<template v-if="running"> A run is running now: this shows the last finished run.</template></p>
			<Alert class="mb-4" v-for="item in unread" :key="item.id" role="status" data-unread><AlertDescription><p>The report of <span v-if="item.createdAt" class="tk-record" :title="item.createdAt">{{ clockTime(item.createdAt) }}</span><span v-else class="tk-record">{{ item.id }}</span> could not be read. This shows an older run.</p></AlertDescription></Alert>
			<Alert class="mb-4" v-if="history.reportsOmitted" role="status" data-omitted><AlertDescription><p>{{ history.reportsOmitted }} older {{ history.reportsOmitted === 1 ? 'report was' : 'reports were' }} not read: the history reads at most 64 MiB of reports.</p></AlertDescription></Alert>
			<p v-if="view.olderGaps" class="tk-muted" data-older-gaps>{{ view.olderGaps }} older {{ view.olderGaps === 1 ? 'report' : 'reports' }} of the history could not be read. {{ view.olderGaps === 1 ? 'It counts' : 'They count' }} in no median and in no filter.</p>
			<Alert class="mb-4" v-if="view.viewportUnknown" role="status" data-viewport-unknown><AlertDescription><p>The last finished run has no viewport <span class="tk-record">{{ route.viewport }}</span>. All viewports show instead.</p></AlertDescription></Alert>

			<div v-if="view.project.length" class="tk-project" data-project>
				<span class="tk-muted">Project</span>
				<span v-for="item in view.project" :key="item.kind" class="tk-project-item">
					<span>{{ item.label }}</span>
					<component :is="item.href ? 'a' : 'span'" :href="item.href ?? undefined" class="tk-cell" :data-kind="item.view.kind">
						<span v-if="item.view.kind === 'class'" class="tk-verdict" :data-status="item.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ item.view.word }}</span>
						<span v-else>{{ item.view.word }}</span>
						<span v-if="item.view.incomplete" class="tk-incomplete" :title="item.view.incomplete">incomplete</span>
					</component>
				</span>
			</div>

			<div class="tk-filters" role="group" aria-label="Filter">
				<Button as="a" :variant="filterOf === id ? 'secondary' : 'ghost'" size="sm" v-for="[id, label] in FILTER_LABELS" :key="id" :href="hrefOf({ filter: id === 'all' ? null : id })" :aria-current="filterOf === id ? 'true' : undefined" :data-filter="id" @click="go($event, { filter: id === 'all' ? null : id })">{{ label }}</Button>
			</div>
			<div class="tk-compare-bar">
				<div v-if="view.viewports.length > 1" class="tk-segments" role="group" aria-label="Viewport">
					<Button as="a" :variant="view.viewportId === null ? 'secondary' : 'ghost'" size="sm" class="h-auto min-h-8 max-w-full py-1 whitespace-normal wrap-anywhere" :href="hrefOf({ viewport: null })" :aria-current="view.viewportId === null ? 'true' : undefined" data-viewport="" @click="go($event, { viewport: null })">All viewports</Button>
					<Button as="a" :variant="view.viewportId === id ? 'secondary' : 'ghost'" size="sm" v-for="id in view.viewports" :key="id" class="h-auto min-h-8 max-w-full py-1 whitespace-normal wrap-anywhere" :href="hrefOf({ viewport: id })" :aria-current="view.viewportId === id ? 'true' : undefined" :data-viewport="id" @click="go($event, { viewport: id })">{{ id }}</Button>
				</div>
				<form class="tk-search" role="search" @submit.prevent="onSearch">
					<label for="tk-tests-search" class="tk-muted">Search</label>
					<input id="tk-tests-search" v-model="search" type="search" maxlength="100" autocomplete="off" data-search @change="onSearch">
				</form>
			</div>
			<Alert class="mb-4" v-if="searchDropped" role="status" data-search-dropped><AlertDescription><p>{{ NOTICES.searchTyped }}</p></AlertDescription></Alert>
			<p v-if="filterOf === 'no-design'" class="tk-muted" data-no-design-note>By layout records only: a design pair of files or Figma writes screenshots only.</p>

			<p class="sr-only" role="status" data-read-status>{{ readStatus }}</p>
			<div class="tk-table-box">
				<table class="tk-atlas" data-atlas>
					<thead>
						<tr>
							<th scope="col">Target</th>
							<th v-for="column in view.columns" :key="column.kind" scope="col">{{ column.label }}</th>
							<th v-for="layer in view.layers" :key="layer.id" scope="col" :data-layer-column="layer.id">
								<a :href="layer.href" class="tk-layer-link">{{ layer.label }}</a>
								<Button variant="outline" size="sm" class="relative ml-2 aria-disabled:cursor-not-allowed aria-disabled:border-dashed aria-disabled:text-muted-foreground" v-if="layer.reading !== 'ready'" type="button" :aria-disabled="layer.reading === 'loading' ? 'true' : undefined" :data-read-layer="layer.id" @click="layer.reading === 'loading' || readLayer(layer)">{{ layer.reading === 'loading' ? 'Reading' : 'Read' }}<span class="sr-only"> the {{ layer.label }}</span></Button>
							</th>
							<th scope="col">Time</th>
						</tr>
					</thead>
					<tbody>
						<template v-for="line in view.body" :key="`${line.type}-${(line.row ?? line.item).targetId}`">
						<tr v-if="line.type === 'row'" :data-row="line.row.targetId">
							<th scope="row">
								<a v-if="line.row.href" :href="line.row.href" class="tk-record">{{ line.row.targetId }}</a>
								<span v-else class="tk-record">{{ line.row.targetId }}</span>
								<span class="tk-muted tk-kind">{{ line.row.kind }}</span>
							</th>
							<td v-for="item in line.row.cells" :key="item.kind" :data-cell="item.kind" :data-kind="item.view.kind">
								<a v-if="item.href" :href="item.href" class="tk-cell">
									<span class="tk-verdict" :data-status="item.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ item.view.word }}</span>
									<span v-if="item.view.coverage" class="tk-muted"> {{ item.view.coverage }}</span>
									<span v-if="item.view.incomplete" class="tk-incomplete" :title="item.view.incomplete"> incomplete</span>
								</a>
								<span v-else class="tk-cell" :class="{ 'tk-hatch': item.view.kind === 'not-selected' }">
									<template v-if="item.view.kind === 'class'">
										<span class="tk-verdict" :data-status="item.view.status"><span class="tk-dot" aria-hidden="true"></span>{{ item.view.word }}</span>
										<span v-if="item.view.incomplete" class="tk-incomplete" :title="item.view.incomplete"> incomplete</span>
									</template>
									<span v-else class="tk-muted">{{ item.view.word }}</span>
								</span>
							</td>
							<td v-for="item in line.row.layers" :key="`layer-${item.id}`" :data-layer-cell="item.id">
								<component :is="item.href ? 'a' : 'span'" :href="item.href ?? undefined" class="tk-cell"><LayerCell :view="item.view" /></component>
							</td>
							<td data-time :title="line.row.time.ms === null ? undefined : 'measured on the machine of each run'">
								<span class="tk-record">{{ line.row.timeText }}</span>
								<span v-if="line.row.time.slower" class="tk-slower"> slower than usual</span>
							</td>
						</tr>
						<tr v-else :data-row="line.item.targetId" data-cannot-run>
							<th scope="row"><span class="tk-record">{{ line.item.targetId }}</span><span class="tk-muted tk-kind">{{ line.item.kind }}</span></th>
							<td v-for="column in view.columns" :key="column.kind" data-kind="cannot-run"><span class="tk-muted" title="no fixture in the styleguide">cannot run</span></td>
							<td v-for="layer in view.layers" :key="`layer-${layer.id}`"><span class="tk-muted">—</span></td>
							<td><span class="tk-muted">—</span></td>
						</tr>
						</template>
					</tbody>
				</table>
			</div>
			<p class="tk-muted" data-showing>Showing {{ shownCount }} of {{ view.total }}</p>
			<p v-if="view.notSelected.length" class="tk-muted" data-not-selected>Not selected in this run: {{ view.notSelected.join(', ') }}.</p>
			<p class="tk-muted" data-time-note>Time is measured on the machine of each run. Slower than usual is a change of time, never a verdict.</p>
		</template>
	</section>
</template>
