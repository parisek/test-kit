// The components panel of the Live page (R10.72). The choice is the view setting of the 1.x side list: same storage
// key and values (R10.28). Blocked storage never stops the render (R10.9).
export const SIDEBAR_KEY = 'test-kit-sidebar';

// With no stored choice the panel starts hidden at a window of 860 px or less, the rule of the 1.x side list, so the
// frames stay in the first screen.
export function readSidebar(storage, narrow = false) {
	let stored = null;
	try {
		stored = storage?.getItem(SIDEBAR_KEY) ?? null;
	} catch {
		// Storage is blocked: the default stays.
	}
	return stored === null ? !narrow : stored !== 'hidden';
}

export function writeSidebar(storage, shown) {
	try {
		storage?.setItem(SIDEBAR_KEY, shown ? 'visible' : 'hidden');
	} catch {
		// Storage is blocked: the choice lasts for this page view only.
	}
}
