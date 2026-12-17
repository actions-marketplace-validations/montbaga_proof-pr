const RETRY = new Set([429, 500, 502, 503, 504]);
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

/** A site's error text as one short line: git's "remote:" prefixes and repeated lines are dropped. */
function oneLine(msg) {
  const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
  const lines = [...new Set(text.split('\n').map((l) => l.replace(/^\s*remote:\s*/, '').trim()).filter(Boolean))];
  const line = lines.join(' ');
  return line.length > 300 ? `${line.slice(0, 297)}...` : line;
}

/**
 * Calls one site's JSON API with a login. Waits and tries again after "too many requests" (429) and server errors.
 * A new comment (a POST whose path matches onceFor) is never sent twice after a server error: it may already be
 * saved. Only 429 means it was not. The login is only ever sent to base. An empty answer gives its Location header.
 */
export function makeRest({ name, base, auth, fetchImpl = globalThis.fetch, onceFor, retryWaitMs, message = (j) => j?.message }) {
  const root = base.replace(/\/+$/, '');
  return async (method, path, body) => {
    const url = /^https?:\/\//i.test(path) ? path : `${root}${path}`;
    if (url !== root && !url.startsWith(`${root}/`) && !url.startsWith(`${root}?`)) {
      throw new Error(`${name}: not sending the login to ${url}, which is not ${root}.`);
    }
    const form = typeof FormData !== 'undefined' && body instanceof FormData;
    const init = {
      method,
      headers: {
        Authorization: auth,
        Accept: 'application/json',
        'User-Agent': 'proof-pr',
        ...(body && !form ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? (form ? body : JSON.stringify(body)) : undefined,
    };
    const once = method === 'POST' && Boolean(onceFor?.test(path));
    let res;
    for (let attempt = 1; ; attempt++) {
      try {
        res = await fetchImpl(url, init);
      } catch (e) {
        if (once || attempt >= 5 || e.name === 'TimeoutError') throw e;
        await sleep((retryWaitMs ?? 3000) * attempt);
        continue;
      }
      if (!RETRY.has(res.status) || attempt >= 5 || (once && res.status !== 429)) break;
      const after = Number(res.headers?.get?.('retry-after'));
      const wait =
        retryWaitMs !== undefined
          ? retryWaitMs * attempt
          : Number.isFinite(after) && after > 0
            ? Math.min(65000, after * 1000 + 500)
            : Math.min(65000, (res.status === 429 ? 15000 : 3000) * attempt);
      await sleep(wait);
    }
    const text = await res.text();
    if (!res.ok) {
      let msg = text;
      try {
        msg = message(JSON.parse(text)) ?? msg;
      } catch {}
      const err = new Error(`${name} said ${res.status}: ${oneLine(msg)}`);
      err.status = res.status;
      throw err;
    }
    return text ? JSON.parse(text) : { location: res.headers?.get?.('location') ?? null };
  };
}

/** Files in groups of at most about 8 MB, so one upload never gets too big for the server. */
export function inBatches(files, maxBytes = 8 * 1024 * 1024) {
  const out = [];
  let group = [];
  let size = 0;
  for (const f of files) {
    if (group.length && size + f.data.length > maxBytes) {
      out.push(group);
      group = [];
      size = 0;
    }
    group.push(f);
    size += f.data.length;
  }
  if (group.length) out.push(group);
  return out;
}
