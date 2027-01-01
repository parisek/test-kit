/**
 * True when two values of parsed JSON are the same data. It walks with a list and not with calls: a report can hold a value
 * that is nested without a limit (src/report/changes.js).
 */
export function sameData(a, b) {
	const pairs = [[a, b]];
	while (pairs.length) {
		const [x, y] = pairs.pop();
		if (x === y) continue;
		if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null || Array.isArray(x) !== Array.isArray(y)) return false;
		const keys = Object.keys(x);
		if (keys.length !== Object.keys(y).length) return false;
		for (const key of keys) {
			if (!Object.hasOwn(y, key)) return false;
			pairs.push([x[key], y[key]]);
		}
	}
	return true;
}
