// Pure guards for untrusted report paths (R4.4, R10.6).
export function relativePath(value) {
	if (typeof value !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(value)) return null;
	if (value.split('/').some((part) => !part || part === '.' || part === '..')) return null;
	return value;
}

// The Node.js errors of a module that cannot load. Their messages name the absolute path of a file.
const LOADER_CODES = new Set(['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED', 'ERR_PACKAGE_IMPORT_NOT_DEFINED', 'ERR_INVALID_PACKAGE_CONFIG', 'ERR_INVALID_PACKAGE_TARGET', 'ERR_INVALID_MODULE_SPECIFIER', 'ERR_UNKNOWN_FILE_EXTENSION', 'ERR_UNKNOWN_MODULE_FORMAT', 'ERR_UNSUPPORTED_DIR_IMPORT', 'ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING', 'ERR_IMPORT_ATTRIBUTE_MISSING', 'ERR_IMPORT_ATTRIBUTE_TYPE_INCOMPATIBLE', 'ERR_IMPORT_ATTRIBUTE_UNSUPPORTED', 'ERR_UNSUPPORTED_RESOLVE_REQUEST', 'ERR_REQUIRE_ESM', 'ERR_REQUIRE_ASYNC_MODULE', 'ERR_REQUIRE_CYCLE_MODULE', 'ERR_DLOPEN_FAILED']);

// The text of an error for a stored record. A message of the system or of a failed child process names an absolute local
// path, so only its code stays (#677). So does the message of a module that cannot load. Playwright gives a system error
// a `code` and no `syscall`, and the code is in the message. An own error of a contract keeps its text.
// A thrown value can have no text form, and this function never throws.
export function errorText(error) {
	// A thrown value is untrusted: each property can be a getter that throws.
	const read = (key) => { try { return error?.[key]; } catch { return undefined; } };
	const name = read('code');
	const code = typeof name === 'string' && /^[A-Z][A-Z0-9_]{2,60}$/.test(name) ? name : null;
	if (typeof read('syscall') === 'string') return `A system error (${code ?? 'UNKNOWN'}).`;
	if (LOADER_CODES.has(code)) return `A module does not load (${code}).`;
	let message;
	try { message = String(read('message') ?? error); } catch { return 'The thrown value has no text.'; }
	if (code && /^E[A-Z0-9]+$/.test(code) && (message === '' || message.includes(`${code}: `))) return `A system error (${code}).`;
	// An error of a child process holds its command or its exit status. An own text can start with the same words.
	return message.startsWith('Command failed') && ['cmd', 'status', 'spawnargs'].some((key) => read(key) !== undefined) ? 'A child process failed.' : message;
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
