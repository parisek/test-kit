// Pure guards for untrusted report paths (R4.4, R10.6).
export function relativePath(value) {
	if (typeof value !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(value)) return null;
	if (value.split('/').some((part) => !part || part === '.' || part === '..')) return null;
	return value;
}

// The text of an error for a stored record. A message of the system or of a failed child process names an absolute local
// path, so only its code stays (#677). Playwright gives a system error a `code` and no `syscall`.
export function errorText(error) {
	const code = typeof error?.code === 'string' && /^E[A-Z0-9]{2,30}$/.test(error.code) ? error.code : null;
	if (typeof error?.syscall === 'string' || code) return `A file system or process error (${code ?? 'UNKNOWN'}).`;
	const message = String(error?.message ?? error);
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
