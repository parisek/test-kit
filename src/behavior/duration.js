// R6.42: a step `ms` is whole milliseconds from 0 to 24 hours. Pure, without a Node import: the 2.0 viewer reads behavior
// comparisons with `compare.js` (R10.44).
import { MAX_DURATION_MS } from '../capture/timings.js';
export const stepDuration = value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_DURATION_MS;
