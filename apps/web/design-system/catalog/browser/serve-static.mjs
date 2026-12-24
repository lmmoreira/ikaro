// Serves the built catalog (`pnpm design-system:catalog:build`) for the browser checks. A plain
// static file server: Storybook's `iframe.html` is ES modules and does not load from `file://`.
import { createReadStream, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, relative, sep } from 'node:path';

// The folder and the port are fixed: nothing a caller passes can point the server somewhere else.
const root = join(import.meta.dirname, '..', '..', '..', 'storybook-static');
const port = 6007;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

// The files served are listed once, at start, from the built folder. A request is looked up in
// that list by its URL path and never joined onto a directory, so no request can name a file that
// is not part of the build.
function listFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listFiles(join(directory, entry.name)) : [join(directory, entry.name)],
  );
}

const files = new Map(
  listFiles(root).map((file) => [`/${relative(root, file).split(sep).join('/')}`, file]),
);

createServer((request, response) => {
  const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
  const file = files.get(pathname === '/' ? '/index.html' : pathname);
  if (file === undefined) {
    response.writeHead(404).end('not found');
    return;
  }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
}).listen(port, '127.0.0.1');
