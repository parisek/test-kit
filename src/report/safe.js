// Pure guards for untrusted report paths (R4.4, R10.6).
export function relativePath(value) {
	if (typeof value !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(value)) return null;
	if (value.split('/').some((part) => !part || part === '.' || part === '..')) return null;
	return value;
}

// The text of an error for a stored record. A message of the system or of a failed child process names an absolute local
// path, so only its code stays (#677). So does the message of a module that cannot load. Playwright gives a system error
// a `code` and no `syscall`, and the code is in the message. An own error of a contract keeps its text. A thrown value can have no text form, and this function never throws.
export function errorText(error) {
	// A thrown value is untrusted: each property can be a getter that throws.
	const read = (key) => { try { return error?.[key]; } catch { return undefined; } };
	const name = read('code');
	const code = typeof name === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(name) ? name : null;
	if (typeof read('syscall') === 'string') return `A system error (${code ?? 'UNKNOWN'}).`;
	if (code && /^(?:MODULE_NOT_FOUND|ERR_\w*(?:MODULE|PACKAGE|REQUIRE|IMPORT|FILE_EXTENSION|DLOPEN)\w*)$/.test(code)) return `A module does not load (${code}).`;
	let message;
	try { message = String(read('message') ?? error); } catch { return 'The thrown value has no text.'; }
	if (code && /^E[A-Z0-9]+$/.test(code) && message.includes(code)) return `A system error (${code}).`;
	return /^(?:Command failed|spawn(?:Sync)? )/.test(message) ? 'A child process failed.' : message;
}

export function sameOriginUrl(value, base) {
	if (typeof value !== 'string' || /[\u0000-\u0020\u007f\\]/.test(value) || value.startsWith('//')) return null;
	try {
		const root = new URL(base);
		const url = new URL(value, root);
		const directory = new URL('.', root).pathname;
		// Encoded separators can change the path after a server decodes it.
		if (/%(?:2f|5c|25)/i.test(url.pathname)) return null;
		const path = decodeURIComponent(url.pathname);
		const prefix = decodeURIComponent(directory);
		return ['http:', 'https:'].includes(url.protocol) && url.origin === root.origin
			&& !url.username && !url.password && path.startsWith(prefix) ? url.href : null;
	} catch { return null; }
}
