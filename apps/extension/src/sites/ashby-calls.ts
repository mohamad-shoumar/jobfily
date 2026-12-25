import { inTurn, pause, turn } from './react';

/**
 * Ashby's page sends each answer to Ashby as it changes, and only an answer that got there is in the
 * application. A failed save leaves no sign on the page. The browser's own list of the page's
 * requests does tell: one entry per request when it is over, with its start and HTTP status.
 */

/** saved; limited: Ashby turned it away for now (too many at once, or a failure); silent: nothing was sent. */
export type Outcome = 'saved' | 'limited' | 'silent';

interface Call {
  op: string;
  start: number;
  status: number;
}

/** A change to the page, and the stretch of time in which the page sent it. */
interface Change {
  from: number;
  to: number;
}

/**
 * Saves may overlap (the server keeps them all); more than this many at once is not faster.
 * Ashby answers 429 after about 100 requests a minute from one address, whatever they ask, and a form
 * takes 10 to 50. Then one change at a time, as slowly as it lets them through.
 */
const AT_ONCE = 8;
const SLOW_MS = 700;
const ANSWER_MS = 10_000;
/** This long after typing, the page sends a text again when it does not see it saved. */
const RESEND_MS = 500;

const OP = /\/api\/non-user-graphql\?op=(\w+)/;
export const SAVE = /^ApiSetFormValue$/;

export class AshbyCalls {
  private readonly calls: Call[] = [];
  private readonly open = new Set<Change>();
  private last: Change | null = null;
  private readonly waiting = new Set<() => void>();
  private notBefore = 0;
  private slow = false;
  private inLine = 0;
  private readonly oneByOne = inTurn();

  constructor() {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
        const op = OP.exec(entry.name)?.[1];
        if (op) this.calls.push({ op, start: entry.startTime, status: entry.responseStatus });
      }
      this.look();
    }).observe({ type: 'resource', buffered: true });
  }

  /**
   * Makes a change that the page saves at once. Changes are made one after the other, their saves
   * overlap. `make` answers false when there was nothing to change after all; then so does this.
   */
  async change(make: () => Promise<boolean | void> | void): Promise<Change | null> {
    this.inLine++;
    this.look(); // the one waiting as the last is not the last any more
    return this.oneByOne(async () => {
      this.inLine--;
      // Each reply holds the whole form, and the page draws it again from that. Replies can overtake
      // each other, so the last change goes alone: its reply knows every answer, and every question
      // those answers bring up.
      await this.wait(() => this.open.size === 0 || this.inLine > 0, ANSWER_MS);
      await this.room();
      const change: Change = { from: performance.now(), to: Infinity };
      if (this.last) this.last.to = change.from;
      this.last = change;
      this.open.add(change);
      try {
        if ((await make()) === false) {
          this.close(change);
          return null;
        }
        // The page sends the save within these turns.
        for (let i = 0; i < 3; i++) await turn();
        return change;
      } catch (error) {
        this.close(change);
        throw error;
      }
    });
  }

  /**
   * Something else whose reply holds the whole form, done beside the changes: sending a file. The
   * last change waits for it too.
   */
  async beside<T>(work: () => Promise<T>): Promise<T> {
    const now = performance.now();
    const sending: Change = { from: now, to: now };
    this.open.add(sending);
    try {
      return await work();
    } finally {
      this.close(sending);
    }
  }

  /** How the save of a change ended. */
  async outcome(change: Change): Promise<Outcome> {
    const call = await this.call(SAVE, change, ANSWER_MS);
    this.close(change);
    return this.judge(call);
  }

  /**
   * The same for a text. With replies overtaking each other the page may not see it saved and send it
   * again, and a late reply to that one would undo newer answers on the page. To `leave` the box once
   * more, now that the page was drawn with the reply, stops it.
   */
  async typed(change: Change, leave: () => Promise<void>): Promise<Outcome> {
    const outcome = this.judge(await this.call(SAVE, change, ANSWER_MS));
    if (performance.now() - change.from < RESEND_MS) {
      if (outcome === 'saved') await turn().then(leave);
      this.close(change);
    } else {
      // Too late: it may have been sent again. Only the last change waits for that, and not for long:
      // mostly a reply to another answer had told the page in time.
      const again = { from: change.from + RESEND_MS, to: change.from + 2 * RESEND_MS };
      const left = change.from + 2.5 * RESEND_MS - performance.now();
      void this.call(SAVE, again, left).then(() => this.close(change));
    }
    return outcome;
  }

  /** The first call of this kind the page made since `from`, once it is over. */
  async since(op: RegExp, from: number, ms: number): Promise<Outcome> {
    return this.judge(await this.call(op, { from, to: Infinity }, ms));
  }

  /** Whether a call of this kind was turned away since `from`. */
  turnedAway(op: RegExp, from: number): boolean {
    return this.calls.some((c) => op.test(c.op) && c.start >= from && c.status !== 200);
  }

  /** Waits until every change has had its answer. */
  async settled(): Promise<void> {
    await this.wait(() => this.open.size === 0, ANSWER_MS);
  }

  private close(change: Change): void {
    this.open.delete(change);
    this.look();
  }

  private judge(call: Call | null): Outcome {
    if (!call) return 'silent';
    if (call.status === 200) return 'saved';
    this.slow = true;
    this.notBefore = performance.now() + 2 * SLOW_MS;
    return 'limited';
  }

  private async call(op: RegExp, within: Change, ms: number): Promise<Call | null> {
    const find = () =>
      this.calls.find((c) => op.test(c.op) && c.start >= within.from && c.start < within.to);
    await this.wait(() => find() !== undefined, ms);
    return find() ?? null;
  }

  /** Waits until the page may ask Ashby one more thing. */
  async room(): Promise<void> {
    await this.wait(() => this.open.size < (this.slow ? 1 : AT_ONCE), ANSWER_MS);
    if (!this.slow) return;
    const wait = this.notBefore - performance.now();
    this.notBefore = Math.max(this.notBefore, performance.now()) + SLOW_MS;
    if (wait > 0) await pause(wait);
  }

  private look(): void {
    for (const look of [...this.waiting]) look();
  }

  private wait(done: () => boolean, ms: number): Promise<void> {
    if (done()) return Promise.resolve();
    return new Promise((resolve) => {
      const end = () => {
        clearTimeout(timer);
        this.waiting.delete(look);
        resolve();
      };
      const look = () => {
        if (done()) end();
      };
      const timer = setTimeout(end, ms);
      this.waiting.add(look);
    });
  }
}
