// A stand-in for the api behind a second Caddy, in the smoke test only (deploy/compose.smoke.yml).
// It shows what Caddy forwards, which the real api does not reveal:
//   POST /mcp     answers in two parts, one second apart, like a streamed Streamable HTTP answer;
//   anything else echoes the method, the path with its query, and the forwarding headers.
import { createServer } from 'node:http';

createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/mcp') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    res.write(`event: message\ndata: first ${'.'.repeat(2048)}\n\n`);
    setTimeout(() => res.end('event: message\ndata: second\n\n'), 1000);
    return;
  }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(
    JSON.stringify({
      method: req.method,
      path: req.url,
      xForwardedFor: req.headers['x-forwarded-for'] ?? null,
      xForwardedProto: req.headers['x-forwarded-proto'] ?? null,
      xForwardedHost: req.headers['x-forwarded-host'] ?? null,
      host: req.headers.host ?? null,
      peer: req.socket.remoteAddress,
    }),
  );
}).listen(3000);
