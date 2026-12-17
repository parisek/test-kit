<script setup>
// Wave 2.0-1, step 1 (#574): the build of the 2.0 viewer with reka-ui (R10.20) and the frame of the header (R10.22).
// The hash router of R10.26 is in state/route.js. The screens follow in the next pull requests; until then every
// route opens the state "not built yet". A link that names an unknown or invalid part shows a notice.
// Every state change goes through the action list of state/viewer.js (R10.7).
import { computed, onBeforeUnmount, onMounted, watchEffect } from 'vue';
import IconTooltip from './components/ui/IconTooltip.vue';
import { createViewer } from './state/viewer.js';

const storage = (() => {
	try {
		return window.localStorage;
	} catch {
		return undefined;
	}
})();
const { state, dispatch } = createViewer({ storage, hash: window.location.hash });
const onHash = () => dispatch('hash', window.location.hash);
onMounted(() => window.addEventListener('hashchange', onHash));
onBeforeUnmount(() => window.removeEventListener('hashchange', onHash));

watchEffect(() => {
	document.documentElement.classList.toggle('dark', state.theme === 'dark');
	document.documentElement.dataset.theme = state.theme;
});

const nav = [
	{ id: 'tests', label: 'Tests' },
	{ id: 'runs', label: 'Runs' },
	{ id: 'live', label: 'Live' },
];
const themeLabel = computed(() => (state.theme === 'dark' ? 'Light theme' : 'Dark theme'));
</script>

<template>
	<header class="tk-header">
		<span class="tk-mark"><span aria-hidden="true">tk</span><span class="sr-only">test kit</span></span>
		<nav class="tk-nav" aria-label="Main">
			<a v-for="item in nav" :key="item.id" :href="`#${item.id}`" :aria-current="state.screen === item.id ? 'page' : undefined">{{ item.label }}</a>
		</nav>
		<div class="tk-end">
			<IconTooltip :text="themeLabel">
				<button type="button" class="tk-icon-button" :aria-label="themeLabel" data-theme-toggle @click="dispatch('theme')">
					<span aria-hidden="true">{{ state.theme === 'dark' ? '☀' : '◐' }}</span>
				</button>
			</IconTooltip>
		</div>
	</header>
	<main class="tk-main">
		<p v-if="state.route.notice" class="tk-notice" role="status" data-notice>{{ state.route.notice }}</p>
		<section class="tk-state" data-state="not-built">
			<h1>Not built yet</h1>
			<p>This is the viewer of test-kit 2.0 under construction. Its screens arrive wave by wave. The viewer of this release is the 1.x viewer.</p>
		</section>
	</main>
</template>
