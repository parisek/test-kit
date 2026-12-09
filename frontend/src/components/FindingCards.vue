<script setup>
import { computed, inject, ref } from 'vue';
import Badge from './Badge.vue';
import { findingIsExplained } from '../../../src/report/classify.js';
import { findingBasis } from '../../../src/report/catalog.js';
import { checkLabel, locationText } from '../state/checks-model.js';
import { sameOriginUrl } from '../../../src/report/safe.js';
import { decisionActions } from '../state/decision.js';
import { standingView, findingWord } from '../state/standing.js';
const props = defineProps({ findings: Array, report: Object, source: String });
const items = computed(() => Array.isArray(props.findings) ? props.findings.slice(0, 200) : []);
const cause = finding => props.report?.causes?.find(item => item.id === finding.causeId);
const evidence = finding => sameOriginUrl(typeof finding.evidence === 'string' ? finding.evidence : finding.evidence?.src, props.source);
const reportId = inject('reportId', computed(() => null));
const page = () => { try { return globalThis.location?.href ?? ''; } catch { return ''; } };
const actions = finding => decisionActions(finding, { reportId: reportId.value, page: page(), source: props.source, basis: findingBasis(props.report, finding), explained: findingIsExplained(props.report, finding) });
const where = finding => finding.viewportId ?? (finding.location ? 'Target' : 'All viewports');
// The viewer cannot run a command. Copying text stores nothing (R5.3, R11.5).
const copied = ref({});
async function copy(key, text) {
    try {
        await navigator.clipboard.writeText(text);
        copied.value = { [key]: 'Copied.' };
    } catch {
        copied.value = { [key]: 'Copy is not available. Select the text and copy it.' };
    }
}
</script>
<template>
    <section class="mt-6 border-t border-ui-border pt-5" aria-label="Findings for selected evidence">
        <h3 class="text-sm font-semibold">Findings <span class="ml-1 text-ui-muted">{{ findings?.length ?? 0 }}</span></h3>
        <p v-if="!items.length" class="mt-3 text-sm text-ui-muted">No finding is recorded in this evidence scope. Check measurement availability above.</p>
        <div v-else class="mt-3 grid gap-3">
            <article v-for="(finding, index) in items" :key="finding.id ?? index" class="min-w-0 rounded-ui-panel border border-ui-border bg-ui-toolbar p-4">
                <div class="flex flex-wrap items-start justify-between gap-2"><p class="min-w-0 flex-1 break-words text-sm font-medium">{{ finding.message ?? finding.title ?? (finding.artifact === 'screenshot' ? 'Screenshot pixels differ.' : `${finding.artifact ?? 'Evidence'} differs.`) }}</p><Badge :text="findingWord(report, finding)" /></div>
                <p class="mt-2 break-words text-xs text-ui-muted">{{ finding.artifact ?? 'Evidence' }} · {{ where(finding) }}<span v-if="checkLabel(report, finding)"> · {{ checkLabel(report, finding).title }} ({{ checkLabel(report, finding).id }}, {{ checkLabel(report, finding).layer }} layer)</span><span v-if="locationText(finding.location)"> · <code>{{ locationText(finding.location) }}</code></span><span v-if="cause(finding)"> · {{ cause(finding).title ?? cause(finding).id }}</span><span v-else> · No cause is recorded</span></p>
                <p v-if="cause(finding)?.detail" class="mt-2 break-words text-sm">{{ cause(finding).detail }}</p>
                <div v-if="standingView(report, finding)" class="standing-note mt-2 break-words text-sm">
                    <p><span class="font-medium">Explained (standing)</span> · {{ standingView(report, finding).line }} · {{ standingView(report, finding).cause }}<span v-if="standingView(report, finding).due" class="font-medium"> · review due</span></p>
                    <p class="mt-1">{{ standingView(report, finding).reason }}</p>
                    <p class="mt-1 text-xs text-ui-muted">Owner: {{ standingView(report, finding).owner }} · Record: <code>{{ standingView(report, finding).ref }}</code></p>
                </div>
                <a v-if="evidence(finding)" :href="evidence(finding)" target="_blank" rel="noreferrer" class="mt-2 inline-block text-xs underline">Open finding evidence</a>
                <div class="mt-3 border-t border-ui-border pt-3" role="group" :aria-label="`Decision for ${finding.id ?? 'this finding'}`">
                    <p class="eyebrow">Decision</p>
                    <ul class="mt-2 grid gap-2">
                        <li v-for="action in actions(finding)" :key="action.id" class="min-w-0">
                            <div class="flex flex-wrap items-center gap-x-3 gap-y-1"><span class="text-sm font-medium">{{ action.label }}</span><button v-if="action.text" type="button" class="inline-flex h-ui-control items-center rounded-ui-panel border border-ui-control-border bg-ui-surface px-4 text-xs text-ui-text focus-visible:outline-ui-focus" :aria-label="`${action.label}: ${action.button}`" @click="copy(`${index}-${action.id}`, action.text)">{{ action.button }}</button><span v-if="copied[`${index}-${action.id}`]" role="status" class="text-xs text-ui-muted">{{ copied[`${index}-${action.id}`] }}</span></div>
                            <code v-if="action.text" class="decision-text mt-1 block min-w-0 max-w-full select-all overflow-x-auto whitespace-pre text-xs text-ui-muted">{{ action.text }}</code>
                            <p v-else class="mt-1 text-xs text-ui-muted">{{ action.reason }}</p>
                        </li>
                    </ul>
                    <p class="mt-2 text-xs text-ui-muted">Copying stores nothing. Fill in the placeholders FILE, ID and TEXT. The report path is relative to this page; adjust it, or replace REPORT, where you run the command.</p>
                </div>
                <details class="mt-3 text-xs text-ui-muted"><summary class="cursor-pointer">Finding details</summary><pre class="mt-2 whitespace-pre-wrap break-all">{{ JSON.stringify(finding, null, 2) }}</pre></details>
            </article>
        </div>
        <p v-if="findings?.length > items.length" class="mt-3 text-xs text-ui-muted">{{ findings.length - items.length }} more findings are omitted from this bounded list.</p>
    </section>
</template>
