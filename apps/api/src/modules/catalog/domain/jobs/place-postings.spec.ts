import { describe, expect, it } from 'vitest';
import fixture from '../dedup/__fixtures__/tune-pairs.json' with { type: 'json' };
import { type OpeningPrint, openingPrint } from '../dedup/same-opening.js';
import { type JobToPlaceIn, type PostingToPlace, placePostings } from './place-postings.js';

// Real postings from the eval 5 tune split (dedup/__fixtures__/tune-pairs.json names each one), as
// the attach step prints them: the company's name, and the board's id. "Board 1" is the company's
// Greenhouse board; "board 2" another board of the same company listing the same ads.
type Side = (typeof fixture.pairs)[number]['a'];
const pair = (id: string) => fixture.pairs.find((p) => p.id === id)!;
const printOn = (p: Side, board: string): OpeningPrint =>
  openingPrint({
    company: p.board,
    board,
    title: p.title,
    locationText: p.locationText,
    descriptionText: p.descriptionText,
  });

// MongoDB's two "Senior Solutions Architect" openings in Paris: one key, text 0.94 alike.
const A = printOn(pair('pair-011').a, '1');
const B = printOn(pair('pair-011').b, '1');
const A2 = printOn(pair('pair-011').a, '2'); // A's ad on the company's second board
const B2 = printOn(pair('pair-011').b, '2');
// DigitalOcean: Denver and Seattle, two keys, one requisition.
const DENVER = printOn(pair('pair2-063').a, '1');
const SEATTLE = printOn(pair('pair2-063').b, '1');

const posting = (
  postingId: string,
  print: OpeningPrint,
  jobId: string | null = null,
  storedKey: string | null = jobId === null ? null : print.key,
): PostingToPlace => ({ postingId, print, jobId, storedKey });

const open = (key: string, postings: [string, OpeningPrint | null][]): JobToPlaceIn => ({
  key,
  open: true,
  postings: new Map(postings),
});
const closed = (key: string): JobToPlaceIn => ({ key, open: false, postings: new Map() });

/** The placement as job -> its postings, new jobs named by the posting that opened them. */
function grouped(result: ReturnType<typeof placePostings>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [postingId, ref] of result.jobOf) {
    const name = result.created.has(ref) ? `new(${result.created.get(ref)})` : ref;
    (out[name] ??= []).push(postingId);
  }
  for (const list of Object.values(out)) list.sort();
  return out;
}

/** Runs the placement again on its own result, as a second attach of the same postings would. */
function again(postings: PostingToPlace[], first: ReturnType<typeof placePostings>) {
  const ids = new Map<string, string>();
  let n = 100;
  for (const ref of first.created.keys()) ids.set(ref, String(n++));
  const jobOf = (ref: string) => ids.get(ref) ?? ref;
  const jobs = new Map<string, JobToPlaceIn>();
  for (const p of postings) {
    const id = jobOf(first.jobOf.get(p.postingId)!);
    const job = jobs.get(id) ?? open(p.print.key, []);
    job.postings.set(p.postingId, p.print);
    jobs.set(id, job);
  }
  const placed = postings.map((p) => ({
    ...p,
    jobId: jobOf(first.jobOf.get(p.postingId)!),
    storedKey: p.print.key,
  }));
  return { second: placePostings(placed, jobs), jobOf };
}

describe('placePostings: which job each posting in hand belongs to', () => {
  it('a posting with no job and no job like it opens a new job', () => {
    const result = placePostings([posting('10', A)], new Map());
    expect(grouped(result)).toEqual({ 'new(10)': ['10'] });
    expect(result.created).toEqual(new Map([['new:0', '10']]));
    expect(result.reopened).toEqual([]);
  });

  it('joins the open job holding a copy of its ad on another board of the company', () => {
    const jobs = new Map([['7', open(A.key, [['1', A]])]]);
    expect(grouped(placePostings([posting('10', A2)], jobs))).toEqual({ '7': ['10'] });
  });

  it('two openings with one title and place on one board get two jobs, in one batch or one by one (MongoDB)', () => {
    const batch = placePostings([posting('11', B), posting('10', A)], new Map());
    expect(grouped(batch)).toEqual({ 'new(10)': ['10'], 'new(11)': ['11'] });
    expect(batch.created).toEqual(
      new Map([
        ['new:0', '10'],
        ['new:1', '11'],
      ]),
    );
    const jobs = new Map([['7', open(A.key, [['1', A]])]]);
    expect(grouped(placePostings([posting('11', B)], jobs))).toEqual({ 'new(11)': ['11'] });
  });

  it("a job holding a posting on the newcomer's board with its key, not a copy of it, is another opening's job, though another of its postings shares text", () => {
    // {A, A2} is A's job. B shares 0.94 of its text with A2 (another board: enough), but A, on
    // B's own board with B's key, is not a copy of B: B's opening is not that job's.
    const jobs = new Map([
      [
        '7',
        open(A.key, [
          ['1', A],
          ['2', A2],
        ]),
      ],
    ]);
    expect(grouped(placePostings([posting('11', B)], jobs))).toEqual({ 'new(11)': ['11'] });
  });

  it('copies on a second board join the right one of two jobs with one key, whatever order they come in', () => {
    const ids = { A: '1', B: '2', A2: '3', B2: '4' };
    const prints = { A, B, A2, B2 };
    const orders = [
      ['A', 'B', 'A2', 'B2'],
      ['A', 'A2', 'B', 'B2'],
      ['B2', 'A2', 'B', 'A'],
      ['B', 'A', 'A2', 'B2'],
    ] as const;
    // Not every order: while a job holds only A2, B (another board) shares 0.94 of its text, which
    // across two boards is the pair rule's "one opening". The rule itself says so, so the placement
    // cannot know better until the job holds a posting on B's board (ADR 013).
    for (const order of orders) {
      // One posting at a time, each attach seeing the jobs the earlier ones made.
      const jobs = new Map<string, JobToPlaceIn>();
      let next = 50;
      for (const name of order) {
        const result = placePostings([posting(ids[name], prints[name])], jobs);
        const ref = result.jobOf.get(ids[name])!;
        const id = result.created.has(ref) ? String(next++) : ref;
        const job = jobs.get(id) ?? open(prints[name].key, []);
        job.postings.set(ids[name], prints[name]);
        jobs.set(id, job);
      }
      const together = [...jobs.values()].map((j) => [...j.postings.keys()].sort());
      expect(together.sort(), order.join(' ')).toEqual([
        ['1', '3'],
        ['2', '4'],
      ]);
    }
  });

  it('one title in two places the text names as alternatives gets one job, in a batch or one by one, in either order (Interstates)', () => {
    const center = printOn(pair('pair-126').a, '1');
    const falls = printOn(pair('pair-126').b, '1');
    expect(center.key).not.toBe(falls.key);
    expect(
      grouped(placePostings([posting('10', center), posting('11', falls)], new Map())),
    ).toEqual({ 'new(10)': ['10', '11'] });
    for (const [first, second] of [
      [center, falls],
      [falls, center],
    ] as const) {
      const jobs = new Map([['7', open(first.key, [['1', first]])]]);
      expect(grouped(placePostings([posting('2', second)], jobs))).toEqual({ '7': ['2'] });
    }
  });

  it('two places with identical text and nothing tying them get two jobs, in either order (Vynyl)', () => {
    const seattle = printOn(pair('pair-387').a, '1');
    const dallas = printOn(pair('pair-387').b, '1');
    expect(seattle.sketch).toEqual(dallas.sketch);
    expect(
      grouped(placePostings([posting('10', seattle), posting('11', dallas)], new Map())),
    ).toEqual({ 'new(10)': ['10'], 'new(11)': ['11'] });
    for (const [first, second] of [
      [seattle, dallas],
      [dallas, seattle],
    ] as const) {
      const jobs = new Map([['7', open(first.key, [['1', first]])]]);
      expect(grouped(placePostings([posting('2', second)], jobs))).toEqual({ 'new(2)': ['2'] });
    }
  });

  it("Filevine's Salt Lake City posting joins no job holding San Francisco, on either board: tied places need a copy", () => {
    // A sentence lists both cities with "or", but they share 0.19 of their text.
    const sf = printOn(pair('pair-416').a, '1');
    const sf2 = printOn(pair('pair-416').a, '2');
    const slc = printOn(pair('pair-416').b, '1');
    for (const job of [
      [['3', sf2]],
      [['1', sf]],
      [
        ['1', sf],
        ['3', sf2],
      ],
    ] as [string, OpeningPrint][][]) {
      const jobs = new Map([['7', open(sf.key, job)]]);
      expect(grouped(placePostings([posting('11', slc)], jobs))).toEqual({ 'new(11)': ['11'] });
    }
  });

  /** Places the prints one at a time, each attach seeing the jobs the earlier ones made. */
  const oneByOne = (order: [string, OpeningPrint][]) => {
    const jobs = new Map<string, JobToPlaceIn>();
    let next = 50;
    for (const [id, print] of order) {
      const result = placePostings([posting(id, print)], jobs);
      const ref = result.jobOf.get(id)!;
      const jobId = result.created.has(ref) ? String(next++) : ref;
      const job = jobs.get(jobId) ?? open(print.key, []);
      job.postings.set(id, print);
      jobs.set(jobId, job);
    }
    return [...jobs.values()].map((j) => [...j.postings.keys()].sort()).sort();
  };

  const orders = <T>(items: T[]): T[][] =>
    items.length <= 1
      ? [items]
      : items.flatMap((item, i) =>
          orders([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
        );

  it("LS3P's location list joins its Raleigh posting, and its Jacksonville posting stays apart, in every order", () => {
    const list = printOn(pair('pair-338').b, '1'); // "Asheville, Charlotte, ..., Raleigh, ..."
    const raleigh = printOn(pair('pair-338').a, '1');
    const jacksonville = printOn(pair('pair-361').a, '1');
    for (const order of orders<[string, OpeningPrint]>([
      ['1', list],
      ['2', raleigh],
      ['3', jacksonville],
    ])) {
      expect(oneByOne(order), order.map(([id]) => id).join(' ')).toEqual([['1', '2'], ['3']]);
    }
  });

  it("a list posting never puts two untied places of one title on one job: a job holding the same title in another place on its board, not its opening, is another opening's", () => {
    // A copy of the list's text in Jacksonville: one opening with the list, but not with Raleigh,
    // whose place nothing ties to Jacksonville. Two jobs in every order, never Raleigh with
    // Jacksonville.
    const list = printOn(pair('pair-338').b, '1');
    const raleigh = printOn(pair('pair-338').a, '1');
    const jacksonville = { ...printOn(pair('pair-361').a, '1'), sketch: list.sketch };
    for (const order of orders<[string, OpeningPrint]>([
      ['1', list],
      ['2', raleigh],
      ['3', jacksonville],
    ])) {
      const jobs = oneByOne(order);
      expect(jobs, order.map(([id]) => id).join(' ')).toHaveLength(2);
      expect(jobs).not.toContainEqual(expect.arrayContaining(['2', '3']));
    }
  });

  it('judged again, two openings an old rule put on one job are split, a copy staying with its own (MongoDB on two boards)', () => {
    const jobs = new Map([
      [
        '7',
        open(A.key, [
          ['1', null],
          ['2', null],
          ['3', null],
          ['4', null],
        ]),
      ],
    ]);
    const postings = [
      posting('1', A, '7'),
      posting('2', B, '7'),
      posting('3', A2, '7'),
      posting('4', B2, '7'),
    ];
    const result = placePostings(postings, jobs);
    expect(grouped(result)).toEqual({ '7': ['2', '4'], 'new(1)': ['1', '3'] });
    const { second, jobOf } = again(postings, result);
    for (const p of postings) {
      expect(second.jobOf.get(p.postingId)).toBe(jobOf(result.jobOf.get(p.postingId)!));
    }
    expect(second.created.size + second.reopened.length).toBe(0);
  });

  it('one requisition joins two keys: Denver and Seattle get one job', () => {
    const jobs = new Map([['7', open(DENVER.key, [['1', DENVER]])]]);
    expect(grouped(placePostings([posting('2', SEATTLE)], jobs))).toEqual({ '7': ['2'] });
    expect(
      grouped(placePostings([posting('1', DENVER), posting('2', SEATTLE)], new Map())),
    ).toEqual({ 'new(1)': ['1', '2'] });
  });

  it('judged again, two jobs an old rule kept apart for one requisition become one; the second run moves nothing', () => {
    const jobs = new Map([
      ['7', open(DENVER.key, [['1', null]])],
      ['8', open(SEATTLE.key, [['2', null]])],
    ]);
    const postings = [posting('1', DENVER, '7'), posting('2', SEATTLE, '8')];
    const result = placePostings(postings, jobs);
    expect(grouped(result)).toEqual({ '8': ['1', '2'] });
    const { second } = again(postings, result);
    expect(grouped(second)).toEqual({ '8': ['1', '2'] });
  });

  it('a posting whose job has another posting not judged yet (no print) stays: unknown is not different', () => {
    const jobs = new Map([
      [
        '7',
        open(A.key, [
          ['1', A],
          ['3', null],
        ]),
      ],
    ]);
    expect(grouped(placePostings([posting('1', A, '7')], jobs))).toEqual({ '7': ['1'] });
    // A known conflict still wins over an unknown: B is on A's board with A's key.
    const mixed = new Map([
      [
        '7',
        open(A.key, [
          ['1', A],
          ['2', B],
          ['3', null],
        ]),
      ],
    ]);
    expect(grouped(placePostings([posting('2', B, '7')], mixed))).toEqual({ 'new(2)': ['2'] });
  });

  it('a posting alone on its job keeps it while its own key stays, and leaves it when its title or place changes', () => {
    const jobs = new Map([['7', open(A.key, [['1', A]])]]);
    expect(grouped(placePostings([posting('1', A, '7')], jobs))).toEqual({ '7': ['1'] });
    // Its text edited: same key, still its job.
    const edited = { ...A, sketch: A.sketch.slice(0, 10) };
    expect(grouped(placePostings([posting('1', edited, '7', A.key)], jobs))).toEqual({
      '7': ['1'],
    });
    // Its title changed: another key, another opening.
    const renamed = { ...A, key: 'mongodb|staff solutions architect|paris' };
    const result = placePostings([posting('1', renamed, '7', A.key)], jobs);
    expect(grouped(result)).toEqual({ 'new(1)': ['1'] });
    expect([...result.created.keys()]).toEqual(['new:0']);
  });

  it("a posting that joined by its requisition keeps the job alone, by its own stored key, not the job's", () => {
    const jobs = new Map([['7', open(DENVER.key, [['2', SEATTLE]])]]);
    expect(grouped(placePostings([posting('2', SEATTLE, '7', SEATTLE.key)], jobs))).toEqual({
      '7': ['2'],
    });
  });

  it('a requisition holds two postings that share no text at all', () => {
    const blank = { ...SEATTLE, sketch: [] };
    const jobs = new Map([['7', open(DENVER.key, [['1', DENVER]])]]);
    expect(grouped(placePostings([posting('2', blank)], jobs))).toEqual({ '7': ['2'] });
    const both = new Map([
      [
        '7',
        open(DENVER.key, [
          ['1', DENVER],
          ['2', blank],
        ]),
      ],
    ]);
    expect(grouped(placePostings([posting('2', blank, '7')], both))).toEqual({ '7': ['2'] });
  });

  it('only a posting on the same board with the same key that is not a copy turns a job away', () => {
    // A's job also holds a posting of another key on A's board, and one of A's key on another board
    // sharing no text: neither is A's opening, neither is a conflict, so A stays with its copy A2.
    const otherKey = { ...DENVER, board: '1' };
    const otherBoard = { ...B, board: '2', sketch: [] };
    const jobs = new Map([
      [
        '7',
        open(A.key, [
          ['1', A],
          ['3', A2],
          ['5', otherKey],
          ['6', otherBoard],
        ]),
      ],
    ]);
    expect(grouped(placePostings([posting('1', A, '7')], jobs))).toEqual({ '7': ['1'] });
  });

  it('judged again, two companies named Flex an old rule put on one job are split: no shared text', () => {
    const flexA = printOn(pair('pair-289').a, '1');
    const flexB = printOn(pair('pair-289').b, '2');
    expect(flexA.key).toBe(flexB.key);
    const jobs = new Map([
      [
        '7',
        open(flexA.key, [
          ['1', null],
          ['2', null],
        ]),
      ],
    ]);
    const result = placePostings([posting('1', flexA, '7'), posting('2', flexB, '7')], jobs);
    expect(grouped(result)).toEqual({ 'new(1)': ['1'], '7': ['2'] });
  });

  it("a posting with no stored key yet is judged against its job's key", () => {
    const jobs = new Map([['7', open(A.key, [['1', null]])]]);
    expect(grouped(placePostings([posting('1', A, '7', null)], jobs))).toEqual({ '7': ['1'] });
    const renamed = { ...A, key: 'mongodb|staff solutions architect|paris' };
    expect(grouped(placePostings([posting('1', renamed, '7', null)], jobs))).toEqual({
      'new(1)': ['1'],
    });
  });

  it('a closed posting listed again reopens its own closed job when no open job is its opening', () => {
    const jobs = new Map([['7', closed(A.key)]]);
    const result = placePostings([posting('1', A, '7')], jobs);
    expect(grouped(result)).toEqual({ '7': ['1'] });
    expect(result.reopened).toEqual(['7']);
  });

  it('...but joins an open job holding its opening instead, and a renamed one opens a new job', () => {
    const jobs = new Map([
      ['7', closed(A.key)],
      ['8', open(A.key, [['2', A2]])],
    ]);
    const joined = placePostings([posting('1', A, '7')], jobs);
    expect([grouped(joined), joined.reopened]).toEqual([{ '8': ['1'] }, []]);
    const renamed = { ...A, key: 'mongodb|staff solutions architect|paris' };
    const moved = placePostings(
      [posting('1', renamed, '7', A.key)],
      new Map([['7', closed(A.key)]]),
    );
    expect([grouped(moved), moved.reopened]).toEqual([{ 'new(1)': ['1'] }, []]);
  });

  it('two postings of one closed job listed again: the first reopens it, the second joins when it is a copy, else opens its own', () => {
    const copies = placePostings(
      [posting('1', A, '7'), posting('2', A2, '7')],
      new Map([['7', closed(A.key)]]),
    );
    expect([grouped(copies), copies.reopened]).toEqual([{ '7': ['1', '2'] }, ['7']]);
    const two = placePostings(
      [posting('1', A, '7'), posting('2', B, '7')],
      new Map([['7', closed(A.key)]]),
    );
    expect([grouped(two), two.reopened]).toEqual([{ '7': ['1'], 'new(2)': ['2'] }, ['7']]);
  });

  it('of two open jobs holding its opening, joins the one sharing the most text, then the older', () => {
    // A2 matches both A's job (a copy, 1.0) and B's (0.94 across boards): A's.
    const jobs = new Map([
      ['8', open(A.key, [['1', A]])],
      ['7', open(B.key, [['2', B]])],
    ]);
    expect(grouped(placePostings([posting('3', A2)], jobs))).toEqual({ '8': ['3'] });
    // Two copies equally alike: the older job (lower id), compared as numbers.
    const tie = new Map([
      ['10', open(A.key, [['1', A]])],
      ['9', open(A.key, [['2', { ...A, board: '3' }]])],
    ]);
    expect(grouped(placePostings([posting('3', A2)], tie))).toEqual({ '9': ['3'] });
  });

  it('a job that only has unknown or other-board postings with no shared text is no match', () => {
    const jobs = new Map([['7', open(A.key, [['1', null]])]]);
    expect(grouped(placePostings([posting('2', A2)], jobs))).toEqual({ 'new(2)': ['2'] });
  });

  it('postings are placed again until none moves: one that went first follows a later one into its job', () => {
    // Made-up requisition "r1" on two real prints; no tune pair has this shape. X (id 1) shares only
    // the requisition with Y (id 2), a copy of P's ad on another board. X goes first and finds no
    // job (P is not its opening), so it opens one; Y then joins P's job as a copy; placed again, X
    // follows Y there, and the job X opened is never made.
    const X = { ...DENVER, board: '3', requisitions: ['mongodb|r1'] };
    const Y = { ...A2, requisitions: ['mongodb|r1'] };
    const jobs = new Map([['7', open(A.key, [['5', A]])]]);
    const postings = [posting('1', X), posting('2', Y)];
    const result = placePostings(postings, jobs);
    expect(grouped(result)).toEqual({ '7': ['1', '2'] });
    expect(result.created.size).toBe(0);
    const { second } = again(postings, result);
    expect(grouped(second)).toEqual({ '7': ['1', '2'] });
  });

  it('a job left empty is not reported; a new job is named by the first posting on it', () => {
    const result = placePostings([posting('2', A2), posting('1', A)], new Map());
    expect([...result.created.values()]).toEqual(['1']);
    expect(grouped(result)).toEqual({ 'new(1)': ['1', '2'] });
  });
});
