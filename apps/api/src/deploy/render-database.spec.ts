import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type RenderStandIn,
  STAND_IN_DATABASE,
  STAND_IN_KEY,
  startRenderStandIn,
} from '../testing/render-stand-in.js';
import { externalUrl, hideSecrets, RenderDatabase, TEMPORARY } from './render-database.js';

// Render's API is the outside service: it is played by a local HTTP server in the shapes of Render's
// OpenAPI file (testing/render-stand-in.ts).

const EXTERNAL = 'postgresql://jobfily:pa%2Fss-sentinel@dpg-abc123-a.example.com/jobfily';
const OFFICE = { cidrBlock: '198.51.100.0/24', description: 'office' };
const OURS = { cidrBlock: '203.0.113.7/32', description: TEMPORARY };

let render: RenderStandIn;
let waits: number[];
beforeEach(async () => {
  render = await startRenderStandIn(EXTERNAL);
  waits = [];
});
afterEach(() => render.close());

const api = (key = STAND_IN_KEY) => ({
  url: `${render.url}/v1`,
  key,
  sleep: async (ms: number) => void waits.push(ms),
});
const database = () => RenderDatabase.find(api(), STAND_IN_DATABASE.name);

describe('RenderDatabase: finding it', () => {
  it('by its name, or by its ID', async () => {
    expect((await database()).id).toBe('dpg-abc123-a');
    expect((await RenderDatabase.find(api(), 'dpg-abc123-a')).id).toBe('dpg-abc123-a');
  });

  it('a name Render does not know is refused', async () => {
    await expect(RenderDatabase.find(api(), 'other-db')).rejects.toThrow(
      'this key sees no database named other-db',
    );
  });

  it('a refused key is said at once, without the key', async () => {
    const error = await RenderDatabase.find(api('rnd_wrong'), 'jobfily-db').catch((e) => e);
    expect(error.message).toBe('Render refused the API key (401)');
    expect(waits).toEqual([]);
  });
});

describe('RenderDatabase: letting one address in and shutting it out again', () => {
  it('adds the address next to what was there, marked as temporary; closing puts the list back', async () => {
    render.allowList = [OFFICE];
    const db = await database();
    await db.letIn('203.0.113.7');
    expect(render.allowList).toEqual([OFFICE, OURS]);
    expect(await db.shutOut()).toBe(true);
    expect(render.allowList).toEqual([OFFICE]);
  });

  it('an entry someone adds meanwhile is kept', async () => {
    const db = await database();
    await db.letIn('203.0.113.7');
    render.allowList = [...render.allowList, OFFICE];
    await db.shutOut();
    expect(render.allowList).toEqual([OFFICE]);
  });

  it('refuses to open a database another run left open, or is using', async () => {
    render.allowList = [OURS];
    await expect((await database()).letIn('203.0.113.8')).rejects.toThrow(
      /already open.*tag-render close/,
    );
    expect(render.allowList).toEqual([OURS]);
  });

  it('closing a list with nothing temporary in it changes nothing', async () => {
    render.allowList = [OFFICE];
    expect(await (await database()).shutOut()).toBe(false);
    expect(render.requests.filter((r) => r.startsWith('PATCH'))).toEqual([]);
  });

  it('an address that is let in already is left alone, and stays after closing', async () => {
    render.allowList = [{ cidrBlock: '203.0.113.7/32', description: 'home' }];
    const db = await database();
    await db.letIn('203.0.113.7');
    await db.shutOut();
    expect(render.allowList).toEqual([{ cidrBlock: '203.0.113.7/32', description: 'home' }]);
  });

  it('a busy or failing API is asked again for about a minute', async () => {
    const db = await database();
    await db.letIn('203.0.113.7');
    render.failPatches = [500, 409, 429];
    await db.shutOut();
    expect(render.allowList).toEqual([]);
    expect(waits).toEqual([1000, 2000, 4000]);
  });

  it('an API that keeps failing ends in an error naming the status only', async () => {
    const db = await database();
    render.failPatches = Array.from({ length: 10 }, () => 503);
    await expect(db.letIn('203.0.113.7')).rejects.toThrow(
      'Render did not answer PATCH /postgres/dpg-abc123-a (503)',
    );
    expect(waits.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(60_000);
  });
});

describe('the address of the database', () => {
  it('asks for an encrypted connection with a checked certificate, except to this computer', async () => {
    expect(await (await database()).url()).toBe(`${EXTERNAL}?sslmode=verify-full`);
    expect(externalUrl('postgres://a:b@localhost:5432/c')).toBe('postgres://a:b@localhost:5432/c');
  });

  it('the host, the password and the whole address are taken out of a line of output', () => {
    const hide = hideSecrets(`${EXTERNAL}?sslmode=verify-full`);
    expect(hide(`connect to ${EXTERNAL}?sslmode=verify-full failed`)).toBe(
      'connect to [database] failed',
    );
    expect(hide('getaddrinfo ENOTFOUND dpg-abc123-a.example.com')).toBe(
      'getaddrinfo ENOTFOUND [database]',
    );
    expect(hide('password pa/ss-sentinel or pa%2Fss-sentinel')).toBe(
      'password [database] or [database]',
    );
    expect(hide('12 postings read')).toBe('12 postings read');
  });
});
