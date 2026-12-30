<script setup>
// The evidence of one place of a change on the review screen (R10.90 item 2): the changed area first, the evidence of the
// type (R10.30 to R10.35), and the facts of the cell. The parent gives a new `key` for another place. Report data is
// untrusted: only text nodes, and links built by buildRoute.
import { ChevronDown } from '@lucide/vue';
import { computed, ref, watch } from 'vue';
import { artifactIndex, findingIsExplained, findingsFor } from '../../../src/report/classify.js';
import { absoluteLines, catalogRows } from '../state/check-model.js';
import { cellStrip } from '../state/cell-model.js';
import { MODE_LIST } from '../state/compare-model.js';
import { omittedText, findingsOmitted, typeLabel } from '../state/decide-model.js';
import { EVIDENCE_TYPES, allowlistRows, availabilityText, cellFacts, checkRow, compositionLines, designSides, evidenceTabs, evidenceTabsWithClass, sideNames, targetOf } from '../state/evidence-model.js';
import { liveLinkOf } from '../state/live-link.js';
import { checkOf } from '../state/exceptions-model.js';
import { hasArea, placeViewports, targetTitle } from '../state/review-model.js';
import { buildRoute } from '../state/route.js';
import { clockTime } from '../state/time.js';
import AllowlistRows from './AllowlistRows.vue';
import ChangedArea from './ChangedArea.vue';
import CheckCatalog from './CheckCatalog.vue';
import ItemNotes from './ItemNotes.vue';
import RunStrip from './RunStrip.vue';
import WhereItFails from './WhereItFails.vue';
import AccessibilityEvidence from './evidence/AccessibilityEvidence.vue';
import DesignEvidence from './evidence/DesignEvidence.vue';
import EvidenceDetail from './evidence/EvidenceDetail.vue';
import ScreenshotComparison from './evidence/ScreenshotComparison.vue';
import { Button } from './ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from './ui/collapsible';
import { Alert, AlertDescription } from './ui/alert';

// `mode` is the image mode of the link and `hrefOf(mode)` the link of this place with a mode, or null when none can name it.
const props = defineProps({
	report: { type: Object, required: true }, items: { type: Object, required: true }, change: { type: Object, required: true }, place: { type: Object, required: true }, source: { type: String, default: null },
	reportId: { type: String, default: null }, adjacent: { type: Boolean, default: false }, history: { type: Object, default: null }, index: { type: Object, default: null },
	mode: { type: String, default: null }, hrefOf: { type: Function, default: () => null }, link: { type: String, default: null },
});
const emit = defineEmits(['mode']);
const target = computed(() => targetOf(props.report, props.place.targetId));
const title = computed(() => targetTitle(props.report, props.place.targetId));
// The item of the run, with the words that the card had: its findings give the notes, the strip and the checks.
const item = computed(() => props.items.toDecide.find((row) => row.targetId === props.place.targetId && row.viewportId === props.place.viewportId && row.artifact === props.place.artifact));
const artifact = computed(() => artifactIndex(target.value, props.place.viewportId, props.place.artifact) ?? null);
const sides = computed(() => sideNames(props.report));
const hasTab = computed(() => evidenceTabs(props.report, target.value, props.place.viewportId).some((tab) => tab.id === props.place.artifact));
const facts = computed(() => (props.place.viewportId ? cellFacts(target.value, props.place.viewportId) : { error: null, availability: null }));
const availability = computed(() => availabilityText(facts.value.availability, Boolean(props.report.subject)));
const composition = computed(() => compositionLines(props.report, target.value));

// The findings of the place that wait for the decision. A type with its own evidence shows them there too.
const FINDINGS = 20;
const more = ref(FINDINGS);
const findings = computed(() => (item.value?.findings ?? []).filter((finding) => !findingIsExplained(props.report, finding)).map((finding, index) => checkRow(props.report, finding, index)));
// A layout finding without a layout result has no parts to show it, so the list does (R10.35).
const listed = computed(() => !hasTab.value || !['screenshot', 'layout', 'a11y'].includes(props.place.artifact) || (props.place.artifact === 'layout' && !artifact.value));
const missing = computed(() => (props.place.artifact === 'layout' ? omittedText(findingsOmitted(target.value, props.place.viewportId, 'layout')) : null));

// The changed area shows first, the whole images one step away. A link with a mode opens them.
const cropped = computed(() => hasArea(props.report, props.place));
const localMode = ref(null);
const shownMode = computed(() => (props.hrefOf(null) ? props.mode : localMode.value));
const full = computed(() => !cropped.value || shownMode.value !== null);
// Without a mode a screenshot with a changed area shows only that area. So its link names each mode, also the default one.
const modeOf = (id) => (id === 'side-by-side' && !cropped.value ? null : id);
const modes = computed(() => MODE_LIST.map((mode) => ({ ...mode, href: props.hrefOf(modeOf(mode.id)) ?? window.location.hash })));
// The button of a view goes with it. The focus then moves to the button of the other view, and does not fall to the page.
const root = ref(null);
let pressed = false;
watch(full, (now) => { if (pressed) root.value?.querySelector(now ? '[data-to-area]' : '[data-whole]')?.focus(); pressed = false; }, { flush: 'post' });
function show(id) {
	if (props.hrefOf(id)) emit('mode', id);
	else localMode.value = id;
}
function follow(mode, event) {
	if (event.button > 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
	event.preventDefault();
	show(modeOf(mode.id));
}
function toWhole() {
	pressed = true;
	show('side-by-side');
}
function toArea() {
	pressed = true;
	localMode.value = null;
	if (props.mode !== null) emit('mode', null);
}

// The other evidence types of the cell, for a look beside the change.
const others = computed(() => (props.place.viewportId ? evidenceTabsWithClass(props.report, target.value, props.place.viewportId) : []).filter((tab) => tab.id !== props.place.artifact)
	.map((tab) => ({ ...tab, href: buildRoute({ screen: 'evidence', reportId: props.reportId, targetId: props.place.targetId, viewportId: props.place.viewportId, artifact: tab.id }, { adjacent: props.adjacent }) })).filter((tab) => tab.href));
// R10.30: each viewport of the report with the class of the item there, so the matching and the missing ones show too.
const viewports = computed(() => placeViewports(props.report, props.items, props.change, props.place, { reportId: props.reportId, adjacent: props.adjacent }));
const liveHref = computed(() => liveLinkOf(props.report, props.place.targetId, props.place.viewportId));
const itemHref = computed(() => (['component', 'page'].includes(target.value?.kind) ? buildRoute({ screen: target.value.kind, id: target.value.id }) : null));

// The checks of the cell and its allowlist entries (R9.12), the run strip (R10.66), and where the check fails (R10.33).
const absolute = computed(() => (target.value ? absoluteLines(props.report, target.value, props.place.viewportId) : []));
const catalog = computed(() => (target.value ? catalogRows(props.report, target.value, props.place.viewportId) : { fired: [], other: [] }));
const allowed = computed(() => allowlistRows(props.report, props.place.targetId));
const strip = computed(() => (item.value && !props.adjacent && props.history?.status === 'ready' ? cellStrip(props.history.history, props.reportId, props.report, { ...item.value, decide: true }) : null));
const times = computed(() => new Map((props.index?.reports ?? []).map((row) => [row.id, row.createdAt])));
const timeOf = (id) => (times.value.get(id) ? clockTime(times.value.get(id)) : null);
const explained = computed(() => findingsFor(props.report, props.place.targetId, { viewportId: props.place.viewportId, artifact: props.place.artifact }).filter((finding) => findingIsExplained(props.report, finding)).length);
const design = computed(() => { const { a, b } = designSides(props.report); return a || b; });
const WHY = 'The checks of this place, its last runs and where the check fails';
</script>

<template>
<<<<<<< HEAD
	<div class="flex min-w-0 flex-col gap-4 wrap-anywhere" data-review-evidence :data-artifact="place.artifact">
		<Alert class="mb-4" v-if="facts.error" role="status" data-cell-error><AlertDescription><p>{{ facts.error }}</p></AlertDescription></Alert>
=======
	<div ref="root" class="flex min-w-0 flex-col gap-4 wrap-anywhere" data-review-evidence :data-artifact="place.artifact">
		<p v-if="facts.error" class="tk-notice" role="status" data-cell-error>{{ facts.error }}</p>
>>>>>>> p2
		<p v-if="availability" class="text-muted-foreground" data-availability>{{ availability }}</p>
		<ItemNotes v-if="item" :report="report" :item="item" />

		<ul v-if="listed && findings.length" class="flex flex-col divide-y rounded-lg border" data-findings>
			<li v-for="finding in findings.slice(0, more)" :key="finding.key" class="flex flex-col gap-1 p-3"><span>{{ finding.message }}</span><span class="text-muted-foreground font-mono text-xs">{{ [finding.check, finding.where, finding.place].filter(Boolean).join(' · ') }}</span></li>
		</ul>
		<Button v-if="listed && findings.length > more" variant="outline" size="sm" type="button" class="self-start" data-more-findings @click="more += FINDINGS">Show {{ Math.min(FINDINGS, findings.length - more) }} more</Button>
		<p v-if="missing" class="text-muted-foreground" data-missing-findings>{{ missing }}.</p>
		<p v-if="explained" class="text-muted-foreground" data-explained-here>{{ explained }} more {{ explained === 1 ? 'finding is' : 'findings are' }} explained here and {{ explained === 1 ? 'needs' : 'need' }} no decision.</p>

		<template v-if="place.artifact === 'screenshot' && hasTab">
			<ChangedArea v-if="!full" :screenshot="artifact" :source="source" :item="title" :viewport-id="place.viewportId" :sides="sides" @whole="toWhole" />
			<template v-else>
				<Button v-if="cropped" variant="outline" size="sm" type="button" class="self-start" data-to-area @click="toArea">Show only the changed area</Button>
				<ScreenshotComparison :screenshot="artifact" :source="source" :item="title" :viewport-id="place.viewportId" :sides="sides" :limit="report.meta?.matchBelow ?? null" :mode="shownMode" :modes="modes" @follow="follow" />
			</template>
		</template>
		<AccessibilityEvidence v-else-if="place.artifact === 'a11y' && hasTab" :report="report" :target-id="place.targetId" :viewport-id="place.viewportId" :artifact="artifact" :source="source" :adjacent="adjacent" />
		<DesignEvidence v-else-if="place.artifact === 'layout' && hasTab" :report="report" :target-id="place.targetId" :viewport-id="place.viewportId" :item="title" :layout="artifact" :screenshot="artifactIndex(target, place.viewportId, 'screenshot') ?? null" :source="source" :sides="sides" :data-design-pair="design ? 'true' : undefined" />
		<EvidenceDetail v-else-if="hasTab" :report="report" :target-id="place.targetId" :viewport-id="place.viewportId" :kind="place.artifact" :label="EVIDENCE_TYPES.find((type) => type.id === place.artifact)?.label ?? place.artifact" :artifact="artifact" :source="source" :sides="sides" />
		<p v-else class="text-muted-foreground" data-no-tab>{{ typeLabel(place.artifact) }} has no picture or file to compare. The findings above are its evidence.</p>

		<nav v-if="viewports.length" class="flex flex-wrap items-center gap-x-4 gap-y-1" :aria-label="`Viewports of ${title}`" data-viewports>
			<span class="text-muted-foreground" aria-hidden="true">Viewports</span>
			<component :is="cell.href ? 'a' : 'span'" v-for="cell in viewports" :key="cell.id" :href="cell.href ?? undefined" :class="cell.href ? 'tk-text-link' : cell.id === place.viewportId ? 'font-medium' : 'text-muted-foreground'" :aria-current="cell.id === place.viewportId ? 'true' : undefined" :data-viewport="cell.id"><span class="tk-verdict" :data-status="cell.cls ?? 'none'"><span class="tk-dot" aria-hidden="true"></span><span :class="cell.href ? 'underline underline-offset-4' : undefined">{{ cell.id }} · {{ cell.word }}</span></span></component>
		</nav>
		<p v-if="others.length || liveHref || itemHref || link" class="flex flex-wrap items-center gap-x-4 gap-y-1" data-links>
			<a v-if="link" :href="link" class="tk-text-link" data-place-link>Link to this place</a>
			<a v-if="liveHref" :href="liveHref" class="tk-text-link" data-open-live>Open in Live</a>
			<a v-if="itemHref" :href="itemHref" class="tk-text-link" data-item-link>Open the {{ target.kind }}</a>
			<a v-for="tab in others" :key="tab.id" :href="tab.href" class="tk-text-link" :data-other="tab.id">{{ tab.label }}<template v-if="tab.word">: {{ tab.word }}</template></a>
		</p>

		<Collapsible data-more>
			<CollapsibleTrigger as-child><Button variant="ghost" size="sm" type="button" class="-ml-3 h-auto min-h-8 text-left whitespace-normal">{{ WHY }}<ChevronDown aria-hidden="true" /></Button></CollapsibleTrigger>
			<CollapsibleContent class="flex flex-col gap-6 pt-4 [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-medium">
				<WhereItFails v-if="item" :report="report" :item="item" :to-decide="items.toDecide" :source="source" :report-id="reportId" :adjacent="adjacent" :check="checkOf(place.finding)" />
				<section v-if="absolute.length || allowed.length || catalog.fired.length || catalog.other.length" aria-labelledby="tk-review-checks" data-check-list>
					<h2 id="tk-review-checks">Checks</h2>
					<CheckCatalog :lines="absolute" :catalog="catalog" />
					<AllowlistRows v-if="allowed.length" :items="allowed" />
				</section>
				<section aria-labelledby="tk-review-strip" data-cell-history>
					<h2 id="tk-review-strip">Runs of this result</h2>
					<p v-if="adjacent" class="tk-muted" data-needs-store>The run strip needs the store of the project.</p>
					<p v-else-if="!strip" class="tk-muted" role="status" data-history-loading>Reading the last runs.</p>
					<template v-else>
						<RunStrip :strip="strip" :time-of="timeOf" :label="`Run strip of ${title}, ${typeLabel(place.artifact)}`" />
						<p v-if="strip.note" class="tk-muted" data-strip-note>{{ strip.note }}</p>
						<p v-if="history.reportsOmitted" class="tk-muted" data-omitted-reports>{{ history.reportsOmitted }} older {{ history.reportsOmitted === 1 ? 'report was' : 'reports were' }} not read: the history reads at most 64 MiB of reports.</p>
					</template>
				</section>
				<p v-if="composition.composedOf" class="tk-muted" data-composed-of>Composed of: {{ composition.composedOf }}</p>
				<p v-if="composition.usedOn" class="tk-muted" data-used-on>Used on: {{ composition.usedOn }}</p>
			</CollapsibleContent>
		</Collapsible>
	</div>
</template>
