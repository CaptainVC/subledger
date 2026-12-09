import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORT || 3000);
const entry = new URL('../dist/demo/index.html', import.meta.url);
await readFile(entry);

createServer(async (request, response) => {
  if (new URL(request.url, 'http://localhost').pathname !== '/') {
    response.writeHead(404).end('Not found');
    return;
  }
  try {
    const page = await readFile(entry);
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(page);
  } catch {
    response.writeHead(503).end('Build SubLedger before loading the demo.');
  }
}).listen(port, '0.0.0.0', () => console.log('SubLedger demo at http://localhost:' + port));
