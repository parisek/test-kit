// Theme of the 2.0 viewer (R10.28). Same storage key as 1.x. Blocked storage never stops the render (R10.9).
export const THEME_KEY = 'test-kit-theme';

export function readTheme(storage) {
	try {
		return storage?.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
	} catch {
		return 'light';
	}
}

export function writeTheme(storage, theme) {
	try {
		storage?.setItem(THEME_KEY, theme);
	} catch {
		// Storage is blocked: the choice lasts for this page view only.
	}
}

export function nextTheme(theme) {
	return theme === 'dark' ? 'light' : 'dark';
}
