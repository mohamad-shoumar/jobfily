import { readFileSync } from 'node:fs';
import type { HttpClient } from '../modules/catalog/application/ports/board-source.js';
import { HttpStatusError } from '../modules/catalog/infrastructure/http/fetch-http-client.js';

/** A recorded real board reply from `modules/catalog/infrastructure/boards/__fixtures__/`. */
export function boardFixture(name: string): unknown {
  return JSON.parse(
    readFileSync(
      new URL(`../modules/catalog/infrastructure/boards/__fixtures__/${name}`, import.meta.url),
      'utf8',
    ),
  );
}

/**
 * The job boards, played back: each URL answers a recorded real reply (or fails the way a board
 * fails). Job boards are an outside service, so this is the one allowed stand-in; the database
 * and the queue in these tests are real. A URL with no answer gets a 404, as an unknown board does.
 */
export class RecordedBoards implements HttpClient {
  private readonly answers = new Map<string, () => unknown>();
  readonly requests: string[] = [];

  /** `url` answers a copy of `body`, so a test may change what it gets back without touching the recording. */
  answer(url: string, body: unknown): this {
    this.answers.set(url, () => structuredClone(body));
    return this;
  }

  /** `url` fails with `error` (an HttpStatusError, a timeout...). */
  fail(url: string, error: Error): this {
    this.answers.set(url, () => {
      throw error;
    });
    return this;
  }

  async getJson(url: string): Promise<unknown> {
    this.requests.push(url);
    const answer = this.answers.get(url);
    if (!answer) throw new HttpStatusError(404, url);
    return answer();
  }
}
