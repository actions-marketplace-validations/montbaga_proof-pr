import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { join, resolve, extname, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { run, SECRET_ENV, AI_KEY_ENV } from './run.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.webmanifest': 'application/manifest+json',
};

/** Find the file a URL path points to inside a folder, or null. Never leaves the folder. */
export function resolveInside(dir, urlPath) {
  const base = resolve(dir);
  let path;
  try {
    path = decodeURIComponent(urlPath.split('?')[0].split('#')[0]);
  } catch {
    return null;
  }
  if (path.includes('\0')) return null;
  let file = resolve(base, `.${path.startsWith('/') ? path : `/${path}`}`);
  if (file !== base && !file.startsWith(base + sep)) return null;
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

/** A tiny web server for one folder, on this computer only. */
export function serveFolder(dir) {
  const server = createServer((req, res) => {
    const file = resolveInside(dir, req.url ?? '/');
    if (!file) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () =>
      ok({
        port: server.address().port,
        // The browser keeps its connection open; close it ourselves instead of waiting minutes for it.
        close: () =>
          new Promise((r) => {
            server.close(() => r());
            server.closeAllConnections();
          }),
      }),
    );
  });
}

/** The address a server answers on: 127.0.0.1, or ::1 when it listens on a "localhost" that means IPv6 (like Vite). */
async function answers(port) {
  for (const host of ['127.0.0.1', '[::1]']) {
    try {
      await fetch(`http://${host}:${port}/`, { signal: AbortSignal.timeout(1500) });
      return host;
    } catch {}
  }
  return null;
}

function stopTree(child) {
  if (child.exitCode !== null) return;
  if (process.platform === 'win32') {
    try {
      run('taskkill', ['/pid', String(child.pid), '/T', '/F']);
    } catch {}
  } else {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      child.kill('SIGTERM');
    }
  }
}

/** Start the project's own server (like "npm run dev") in one copy of the code, and wait until it answers. */
export async function startServer(command, { cwd, port, timeoutMs = 90000 }) {
  if (await answers(port)) {
    throw new Error(`Something is already running on port ${port}. Stop it first, or choose another port with --port.`);
  }
  const env = { ...process.env, PORT: String(port) };
  for (const k of [...SECRET_ENV, ...AI_KEY_ENV]) delete env[k];
  const child = spawn(command, { cwd, env, shell: true, stdio: 'ignore', detached: process.platform !== 'win32', windowsHide: true });
  const deadline = Date.now() + timeoutMs;
  let host;
  while (!(host = await answers(port))) {
    if (child.exitCode !== null) throw new Error(`The server command stopped before it answered on port ${port}.`);
    if (Date.now() > deadline) {
      stopTree(child);
      throw new Error(`The server did not answer on port ${port} within ${Math.round(timeoutMs / 1000)} s.`);
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return {
    port,
    host,
    async close() {
      stopTree(child);
      for (let i = 0; i < 40 && (await answers(port)); i++) await new Promise((r) => setTimeout(r, 250));
    },
  };
}
