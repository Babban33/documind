import dgram from 'node:dgram';
import dns from 'node:dns';
import net from 'node:net';

export class NetworkBlockedError extends Error {
  readonly code = 'NETWORK_BLOCKED';

  constructor() {
    super('DocuMind works offline and does not open network connections');
    this.name = 'NetworkBlockedError';
  }
}

/** Local pipes and Unix sockets carry messages between processes on this computer. */
function isLocalPipe(args: unknown[]): boolean {
  // Node passes its own normalised arguments as an array inside the first argument.
  const [target] = Array.isArray(args[0]) ? (args[0] as unknown[]) : args;
  if (typeof target === 'string') return Number.isNaN(Number(target));
  return typeof target === 'object' && target !== null && 'path' in target && Boolean(target.path);
}

/**
 * Stops Node code in this process from opening network connections. HTTP, HTTPS, TLS, WebSocket and
 * `fetch` all connect through `net.Socket`.
 *
 * This catches mistakes and unexpected behaviour in dependencies. Native code can bypass it, so the
 * offline tests also check connections from outside the process.
 */
export function blockNetworkAccess(onBlocked: (kind: string) => void): void {
  const refuse = (kind: string): never => {
    onBlocked(kind);
    throw new NetworkBlockedError();
  };

  // eslint-disable-next-line @typescript-eslint/unbound-method -- called with the original receiver
  const connect = net.Socket.prototype.connect as (...args: unknown[]) => net.Socket;
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    if (isLocalPipe(args)) return connect.apply(this, args);
    onBlocked('tcp');
    // Report the failure as a connection error, so that callers handle it in the usual way.
    this.destroy(new NetworkBlockedError());
    return this;
  };

  dgram.Socket.prototype.bind = () => refuse('udp');
  dgram.Socket.prototype.connect = () => refuse('udp');
  dgram.Socket.prototype.send = () => refuse('udp');

  const lookups = Object.keys(dns).filter((name) => /^(lookup|resolve|reverse)/.test(name));
  for (const name of lookups) Object.assign(dns, { [name]: () => refuse('dns') });
  for (const name of lookups.filter((name) => name in dns.promises)) {
    Object.assign(dns.promises, {
      [name]: () => {
        onBlocked('dns');
        return Promise.reject(new NetworkBlockedError());
      },
    });
  }
}
