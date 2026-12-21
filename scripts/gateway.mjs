// One address for everything (so one free ngrok domain is enough):
//   /            -> advisor app + backend (:8080)
//   /mock/...    -> mock Nebula panel and chat page (:4000), prefix removed
//   /mcp/...     -> the AI connector on the mock (:4000)
import http from 'node:http';
import net from 'node:net';

const PORT = Number(process.env.GATEWAY_PORT ?? 9000);
const APP = 8080, MOCK = 4000;
const route = (url) => {
  if (url === '/mock') return { port: MOCK, path: '/' };
  if (url.startsWith('/mock/') || url.startsWith('/mock?')) return { port: MOCK, path: url.slice(5) || '/' };
  if (url.startsWith('/mcp/')) return { port: MOCK, path: url };
  return { port: APP, path: url };
};

const server = http.createServer((req, res) => {
  const r = route(req.url);
  if (req.url === '/mock') { res.writeHead(301, { location: '/mock/' }).end(); return; }
  const up = http.request({ host: '127.0.0.1', port: r.port, path: r.path, method: req.method, headers: req.headers }, (ur) => { res.writeHead(ur.statusCode, ur.headers); ur.pipe(res); });
  up.on('error', () => { res.writeHead(502).end('upstream not reachable'); });
  req.pipe(up);
});

server.on('upgrade', (req, socket, head) => {
  const r = route(req.url);
  const up = net.connect(r.port, '127.0.0.1', () => {
    const lines = [`${req.method} ${r.path} HTTP/1.1`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    up.write(lines.join('\r\n') + '\r\n\r\n');
    if (head?.length) up.write(head);
    socket.pipe(up).pipe(socket);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
});

server.listen(PORT, () => console.log(`gateway on :${PORT}`));
