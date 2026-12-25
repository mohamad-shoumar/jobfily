import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';

/**
 * The routes whose contract holds more than the parser's usual 100 KB: a work history, and what an
 * assistant saves. The contracts count characters, and one takes up to 3 bytes: 30 jobs of 4,000
 * characters are 360 KB.
 */
const LONG = /^\/(?:mcp|me\/work-history)\/?(?:\?|$)/i;
const LONG_LIMIT = 512 * 1024;

const isLong = (req: IncomingMessage) =>
  LONG.test(req.url ?? '') &&
  /^application\/json[ \t]*(?:;|$)/i.test(req.headers['content-type'] ?? '');

const TOO_MUCH = 'Too much text at once: shorten it, or send it in parts';

/** Reads JSON bodies; one over its route's limit is a 413 that says what to do. */
export function readJsonBodies(app: NestExpressApplication): void {
  app.useBodyParser('json', { limit: LONG_LIMIT, type: isLong });
  // Nest adds this one itself only when there is no other. It leaves a body already read alone.
  app.useBodyParser('json');
  app.use(
    (
      error: { type?: unknown },
      req: IncomingMessage,
      res: ServerResponse,
      next: (error: unknown) => void,
    ) => {
      if (error.type !== 'entity.too.large') return next(error);
      const body = /^\/mcp\b/i.test(req.url ?? '')
        ? { jsonrpc: '2.0', id: null, error: { code: -32001, message: TOO_MUCH } }
        : { statusCode: 413, error: 'too_much_text', message: TOO_MUCH };
      res.writeHead(413, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    },
  );
}
