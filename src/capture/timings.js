// Durations of a capture (R6.40 to R6.42, #520). Pure: the clock is a parameter, no DOM, no file system (R4.4).
// A duration is a measurement on one machine (principle 8). It enters no hash and is never a finding.

// The steps of a cell, in the order of R6.40.
export const TIMING_STEPS = Object.freeze(['navigate', 'settle', 'screenshot', 'html', 'status', 'content', 'layout', 'behavior', 'packs']);
// R6.42: a reader accepts a duration from 0 to 24 hours.
export const MAX_DURATION_MS = 86_400_000;

const whole = (value) => Math.max(0, Math.round(value));
const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// A timer for one cell. `step(name)` ends the step that runs and starts `name`. `timings()` ends the step that runs
// and returns `{ ms, steps }`: the time since the timer started and one key for each step that ran. A step that runs
// twice adds up. A step that did not run has no key; it is never 0 for "did not run" (R6.40).
// `onStep(name)` is told when a step starts (the progress file of R6.44); it does not change the durations.
export function createCellTimer(now, onStep = null) {
	if (typeof now !== 'function') throw new Error('A cell timer needs a clock.');
	const start = now();
	const totals = new Map();
	let current = null;
	let since = start;
	const close = () => {
		if (current === null) return;
		const at = now();
		totals.set(current, (totals.get(current) ?? 0) + (at - since));
		current = null;
		since = at;
	};
	return {
		step(name) {
			if (!TIMING_STEPS.includes(name)) throw new Error(`Unknown timing step: ${name}`);
			close();
			current = name;
			since = now();
			onStep?.(name);
		},
		timings() {
			close();
			const steps = {};
			for (const name of TIMING_STEPS) if (totals.has(name)) steps[name] = whole(totals.get(name));
			return { ms: whole(now() - start), steps };
		},
	};
}

// The time of a whole run or a whole cell with retries: whole milliseconds since `start`.
export const elapsedMs = (now, start) => whole(now() - start);

const duration = (value) => Number.isSafeInteger(value) && value >= 0 && value <= MAX_DURATION_MS;

// R6.42: a reader accepts `timings` only as a plain object whose `ms` is a duration and, in a cell, whose `steps` is a
// plain object with only the keys of R6.40, each a duration. Any other value reads as null as a whole.
export function readTimings(value, { cell = false } = {}) {
	if (!isPlain(value) || !duration(value.ms)) return null;
	if (!cell) return { ms: value.ms };
	if (!isPlain(value.steps)) return null;
	const keys = Object.keys(value.steps);
	if (keys.some((key) => !TIMING_STEPS.includes(key) || !duration(value.steps[key]))) return null;
	const steps = {};
	for (const name of TIMING_STEPS) if (Object.hasOwn(value.steps, name)) steps[name] = value.steps[name];
	return { ms: value.ms, steps };
}

// The `ms` of a run or a cell for the report (R6.41), or null when it was not measured or does not pass R6.42.
export function durationOf(timings, { cell = false } = {}) {
	return readTimings(timings, { cell })?.ms ?? null;
}
