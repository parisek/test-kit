// R11.51: pure normalisation and line comparison of the site files. No DOM, no file system (R4.4).
import { cleanText } from './text.js';

export const LINE_CHARS = 2000;
export const EVIDENCE_LINES = 20;
export const EVIDENCE_LINE_CHARS = 200;
// A sidecar keeps at most this many changed lines on each side.
export const SIDECAR_LINES = 500;

const DIRECTIVE = /^([A-Za-z][A-Za-z-]*)\s*:(.*)$/;

// Lines with `\n` endings, no trailing whitespace, no empty line. For robots.txt also: no comment line,
// directive names in lower case, and the own origin in a `Sitemap:` line read as `<own>`.
export function normalizeSiteFile(text, { name, origin }) {
	let own = null;
	try { own = new URL(origin).origin; } catch { /* No own origin: no Sitemap line is rewritten. */ }
	const lines = [];
	for (const raw of String(text ?? '').split(/\r\n|\r|\n/)) {
		let line = cleanText(raw.trimEnd(), LINE_CHARS).trimEnd();
		if (!line) continue;
		if (name === 'robots') {
			if (line.trimStart().startsWith('#')) continue;
			// A directive may start after whitespace. The name is read after it.
			const match = DIRECTIVE.exec(line.trimStart());
			if (match) {
				const directive = match[1].toLowerCase();
				let value = match[2];
				if (directive === 'sitemap' && own) {
					const trimmed = value.trim();
					try { const url = new URL(trimmed); if (url.origin === own) value = value.replace(trimmed, `<own>${trimmed.slice(url.origin.length)}`); } catch { /* Not a URL: kept as it is. */ }
				}
				line = `${directive}:${value}`;
			}
		}
		lines.push(line);
	}
	return lines;
}

// The lines of A that B lacks and the lines of B that A lacks, counted as multisets in the order of each file.
// Equal multisets in another order set `reordered`.
export function compareLines(a, b) {
	const count = list => { const map = new Map(); for (const line of list) map.set(line, (map.get(line) ?? 0) + 1); return map; };
	const only = (list, other) => { const left = count(other); const out = []; for (const line of list) { const n = left.get(line) ?? 0; if (n) left.set(line, n - 1); else out.push(line); } return out; };
	const onlyInA = only(a, b), onlyInB = only(b, a);
	const changed = onlyInA.length > 0 || onlyInB.length > 0 || a.length !== b.length || a.some((line, index) => line !== b[index]);
	return { changed, onlyInA, onlyInB, ...(changed && !onlyInA.length && !onlyInB.length ? { reordered: true } : {}) };
}

// R11.51: `robots-blocks-all` when a `User-agent: *` group holds `Disallow: /`. Reads normalised robots lines.
export function robotsBlocksAll(lines) {
	let agents = [], inRules = false;
	for (const line of lines) {
		const match = DIRECTIVE.exec(line);
		if (!match) continue;
		// An inline comment (`Disallow: / # all`) is not part of the value.
		const directive = match[1].toLowerCase(), value = match[2].replace(/#.*$/, '').trim();
		if (directive === 'user-agent') {
			if (inRules) { agents = []; inRules = false; }
			agents.push(value);
			continue;
		}
		if (['allow', 'disallow', 'crawl-delay'].includes(directive)) inRules = true;
		if (directive === 'disallow' && value === '/' && agents.includes('*')) return true;
	}
	return false;
}

// A bounded list of changed lines for the evidence of a finding or for a sidecar.
export function boundLines(lines, { max, chars }) {
	return { lines: lines.slice(0, max).map(line => cleanText(line, chars)), omitted: Math.max(0, lines.length - max) };
}
