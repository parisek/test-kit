// Puts text on the clipboard. False when the browser refuses it, so the caller can offer the text to select.
export async function copyText(text) {
	try {
		await navigator.clipboard.writeText(text);
		return true;
	} catch {
		return false;
	}
}
