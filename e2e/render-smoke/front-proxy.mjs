// A stand-in for what sits in front of the container on Render (Cloudflare, then Render's load
// balancer), in the Render smoke test only. Render's docs say all traffic passes through Cloudflare
// and that X-Forwarded-For holds the client IP; one deployed app logged the chain as
//   X-Forwarded-For: <what the client sent>, <client>, <a Cloudflare address>
// from a private load-balancer address. This proxy forwards to TARGET (host:port) in that shape:
//   X-Forwarded-For   the client's own value, then the visitor, then an edge address (public);
//   CF-Connecting-IP  the visitor, replacing any value the client sent (as Cloudflare does);
//   X-Forwarded-Proto https.
// The visitor's address is what the test says it is (x-test-visitor), since every test request
// really comes from this machine; x-test-no-cf: 1 leaves CF-Connecting-IP out.
import { request as httpRequest, createServer } from 'node:http';

const [host, port] = (process.env.TARGET ?? '').split(':');
const EDGE = '198.51.100.200';

createServer((req, res) => {
  const visitor = req.headers['x-test-visitor'] ?? '203.0.113.10';
  const headers = { ...req.headers };
  delete headers['x-test-visitor'];
  delete headers['x-test-no-cf'];
  delete headers['cf-connecting-ip'];
  const sent = req.headers['x-forwarded-for'];
  headers['x-forwarded-for'] = `${sent ? `${sent}, ` : ''}${visitor}, ${EDGE}`;
  if (req.headers['x-test-no-cf'] !== '1') headers['cf-connecting-ip'] = visitor;
  headers['x-forwarded-proto'] = 'https';
  const upstream = httpRequest(
    { host, port: Number(port), method: req.method, path: req.url, headers },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    },
  );
  upstream.on('error', () => {
    res.writeHead(502);
    res.end('front proxy: upstream not reachable');
  });
  req.pipe(upstream);
}).listen(8080);
