<script setup>
// Wave 2.0-1, step 1 (#574): the build of the 2.0 viewer with reka-ui (R10.20) and the frame of the header (R10.22).
// The screens follow in the next pull requests; until then every link opens the state "not built yet" (R10.26).
import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue';
import IconTooltip from './components/ui/IconTooltip.vue';
import { nextTheme, readTheme, writeTheme } from './state/theme.js';

const storage = (() => {
	try {
		return window.localStorage;
	} catch {
		return undefined;
	}
})();
const theme = ref(readTheme(storage));
const hash = ref(window.location.hash);
const onHash = () => (hash.value = window.location.hash);
onMounted(() => window.addEventListener('hashchange', onHash));
onBeforeUnmount(() => window.removeEventListener('hashchange', onHash));

watchEffect(() => {
	document.documentElement.classList.toggle('dark', theme.value === 'dark');
	document.documentElement.dataset.theme = theme.value;
});

const nav = [
	{ id: 'tests', label: 'Tests' },
	{ id: 'runs', label: 'Runs' },
	{ id: 'live', label: 'Live' },
];
const current = computed(() => nav.find((item) => hash.value === `#${item.id}`)?.id ?? 'runs');
const themeLabel = computed(() => (theme.value === 'dark' ? 'Light theme' : 'Dark theme'));

function toggleTheme() {
	theme.value = nextTheme(theme.value);
	writeTheme(storage, theme.value);
}
</script>

<template>
	<header class="tk-header">
		<span class="tk-mark" aria-label="test kit">tk</span>
		<nav class="tk-nav" aria-label="Main">
			<a v-for="item in nav" :key="item.id" :href="`#${item.id}`" :aria-current="current === item.id ? 'page' : undefined">{{ item.label }}</a>
		</nav>
		<div class="tk-end">
			<IconTooltip :text="themeLabel">
				<button type="button" class="tk-icon-button" :aria-label="themeLabel" :aria-pressed="theme === 'dark'" data-theme-toggle @click="toggleTheme">
					<span aria-hidden="true">{{ theme === 'dark' ? '☀' : '◐' }}</span>
				</button>
			</IconTooltip>
		</div>
	</header>
	<main class="tk-main">
		<section class="tk-state" data-state="not-built">
			<h1>Not built yet</h1>
			<p>This is the viewer of test-kit 2.0 under construction. Its screens arrive wave by wave. The viewer of this release is the 1.x viewer.</p>
		</section>
	</main>
</template>
