import { lookup } from 'node:dns/promises';
import { isIP, connect as tcpConnect, createServer as createTcpServer } from 'node:net';
import { connect } from 'node:tls';
import { X509Certificate, createHash } from 'node:crypto';
import { isLocalUrl } from '../capture/helpers.js';

export function isLoopbackAddress(address) {
  return address === '::1' || /^127\.(?:\d{1,3}\.){2}\d{1,3}$/.test(address)
    || /^::ffff:127\.(?:\d{1,3}\.){2}\d{1,3}$/i.test(address);
}

// R6.16: a local side must resolve only to loopback. The runner pins the host to the
// first address, so a later DNS answer cannot move it (#383).
export async function resolveLocalAddress(url, resolver = lookup) {
  if (!isLocalUrl(url.href) || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Performance accepts a local HTTP or HTTPS origin only.');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [{ address: host }] : await resolver(host, { all: true });
  if (!addresses.length || addresses.some(entry => !isLoopbackAddress(entry.address))) throw new Error('Performance DNS must resolve only to loopback.');
  return addresses[0].address;
}

// The first loopback address of the host that accepts a connection on the port. A name such as
// `localhost` can resolve to ::1 and 127.0.0.1, and a server often listens on one of them only.
export async function reachableLocalAddress(url, { resolver = lookup, probe = canConnect } = {}) {
  await resolveLocalAddress(url, resolver);
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host) ? [host] : (await resolver(host, { all: true })).map(entry => entry.address);
  if (addresses.some(address => !isLoopbackAddress(address))) throw new Error('Performance DNS must resolve only to loopback.');
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  for (const address of [...new Set(addresses)]) if (await probe(address, port)) return address;
  throw new Error('The local origin does not answer on a loopback address.');
}

function canConnect(address, port, timeout = 5000) {
  return new Promise(resolve => {
    const socket = tcpConnect({ host: address, port, timeout }, () => { socket.destroy(); resolve(true); });
    socket.on('timeout', () => { socket.destroy(); resolve(false); });
    socket.on('error', () => resolve(false));
  });
}

// The SHA-256 of the public key of a local HTTPS origin. Chrome then accepts this one
// certificate (self-signed or mkcert) and still verifies every other certificate (R3.9).
export function localCertificateSpki(url, address, { timeout = 10000 } = {}) {
  const servername = isIP(url.hostname.replace(/^\[|\]$/g, '')) ? undefined : url.hostname;
  return new Promise((resolve, reject) => {
    const socket = connect({ host: address, port: Number(url.port || 443), servername, rejectUnauthorized: false, timeout }, () => {
      try {
        const raw = socket.getPeerCertificate()?.raw;
        if (!raw) throw new Error('no certificate');
        const der = new X509Certificate(raw).publicKey.export({ type: 'spki', format: 'der' });
        resolve(createHash('sha256').update(der).digest('base64'));
      } catch { reject(new Error('The local HTTPS origin sends no readable certificate.')); }
      finally { socket.end(); }
    });
    socket.on('timeout', () => { socket.destroy(); reject(new Error('The local HTTPS origin does not answer.')); });
    socket.on('error', () => reject(new Error('The local HTTPS origin does not answer.')));
  });
}

// R6.18, #426: the proxy of a speed run. Chrome sends it the https URLs outside the bypass list as a CONNECT, a TURN
// connection over TCP included. It answers every connection with one fixed refusal and closes it, so nothing reaches
// the target, and Chrome reports `net::ERR_TUNNEL_CONNECTION_FAILED`: a code that only this refusal gives in a speed
// run, so the request log can prove the block (R6.17). It reads at most the first chunk and never parses it.
export async function startRefusingProxy() {
  const sockets = new Set();
  const server = createTcpServer(socket => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    socket.once('data', () => socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n'));
    socket.setTimeout(5000, () => socket.destroy());
  });
  await new Promise((done, fail) => { server.once('error', fail); server.listen(0, '127.0.0.1', done); });
  // A later accept error (for example no file descriptor left) must not end the speed run as an uncaught exception.
  server.on('error', () => {});
  return { port: server.address().port, close: () => new Promise(done => { for (const socket of sockets) socket.destroy(); server.close(() => done()); }) };
}
