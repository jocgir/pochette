// Reading the web on someone's behalf: public addresses only, checked again at each redirect, with a time limit and a
// size limit. Workers cannot reach a private network anyway; this keeps the same promise wherever the code runs.
import type { Env } from './types.ts';

const HOPS = 5;
/** Whether an address is on the public web: a name (never a bare IP address), not one of a local network. */
export function isPublic(url: string, env?: Pick<Env, 'DEV' | 'OFFLINE'>): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return false;
  // The tests serve their pages from this machine.
  if (env?.DEV === '1' && env.OFFLINE === '1' && u.hostname === '127.0.0.1') return true;
  const host = u.hostname.replace(/\.$/, '');
  if (host.startsWith('[') || /^[\d.]+$/.test(host) || !host.includes('.')) return false;
  return !/\.(localhost|local|internal|lan|home|corp|intranet|arpa|test|invalid|onion)$/i.test(host);
}

/** A page or a file, or null: not public, no answer in time, or more than `max` bytes when `whole` is asked. */
export async function read(
  env: Env,
  start: string,
  headers: Record<string, string>,
  max: number,
  whole = false,
): Promise<{ url: string; type: string | null; bytes: Uint8Array } | null> {
  const signal = AbortSignal.timeout(12000);
  let url = start;
  try {
    for (let hop = 0; hop <= HOPS; hop++) {
      if (!isPublic(url, env)) return null;
      const r = await fetch(url, {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; Pochette; +https://pochette.descaps.ca)', ...headers },
        redirect: 'manual',
        signal,
      });
      const to = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
      if (to) {
        await r.body?.cancel();
        url = new URL(to, url).href;
        continue;
      }
      if (!r.ok || !r.body) return null;
      const parts: Uint8Array[] = [];
      let size = 0;
      const reader = r.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        size += value.length;
        if (size > max) {
          await reader.cancel();
          if (whole) return null;
          break;
        }
      }
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const p of parts) {
        bytes.set(p, at);
        at += p.length;
      }
      return { url, type: r.headers.get('content-type'), bytes };
    }
  } catch (e) {
    console.log('read:', (e as Error).message);
  }
  return null;
}
