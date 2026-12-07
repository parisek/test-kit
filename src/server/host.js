// R10.19: the Host check of the loopback servers (DNS rebinding, #425). Pure: `node --test` covers it (R4.4).

// True when the Host header names this server: `127.0.0.1`, `localhost` or `[::1]` with the bound port.
// Any other name, a missing port, another port, user info or a path is refused.
export function loopbackHostMatches(headers, port) {
  const host = headers?.host;
  if (typeof host !== 'string' || !Number.isInteger(port) || port < 1 || port > 65535) return false;
  const value = host.toLowerCase();
  return ['127.0.0.1', 'localhost', '[::1]'].some(name => value === `${name}:${port}`);
}
