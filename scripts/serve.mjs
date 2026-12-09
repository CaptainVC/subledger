import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORT || 3000);
const entry = new URL('../dist/demo/index.html', import.meta.url);
await readFile(entry);
const files = new Map([
  ['/', ['demo/index.html', 'text/html; charset=utf-8']],
  ['/app/', ['pwa/index.html', 'text/html; charset=utf-8']],
  ['/app/index.html', ['pwa/index.html', 'text/html; charset=utf-8']],
  ['/app/sw.js', ['pwa/sw.js', 'text/javascript; charset=utf-8']],
  ['/app/manifest.webmanifest', ['pwa/manifest.webmanifest', 'application/manifest+json']],
  ...[180,192,512].map(size => ['/app/icon-' + size + '.png', ['pwa/icon-' + size + '.png', 'image/png']])
]);

createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  if (path === '/app') {
    response.writeHead(302, { Location: '/app/' }).end();
    return;
  }
  const file = files.get(path);
  if (!file) {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const [filename, type] = file;
    const content = await readFile(new URL('../dist/' + filename, import.meta.url));
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(content);
  } catch {
    response.writeHead(503).end('Build SubLedger before loading the demo.');
  }
}).listen(port, '0.0.0.0', () => console.log('SubLedger local app at http://localhost:' + port + '/app/'));
