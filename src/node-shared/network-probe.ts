import { connect } from 'node:net';
import { NetworkBlockedError } from './network-guard';

/** Tries to open a connection from this process, and reports whether DocuMind itself refused it. */
export function isNetworkBlocked(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect(9, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(false);
    });
    socket.once('error', (error) => resolve(error instanceof NetworkBlockedError));
  });
}
