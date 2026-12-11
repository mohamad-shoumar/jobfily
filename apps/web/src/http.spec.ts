import { describe, expect, it } from 'vitest';
import { ApiFailure, failureOf } from './http';
import { canRetry, messageFor, problemMessage } from './messages';

describe('what kind of failure an api answer is', () => {
  it('401 is signed out, 404 not found, 429 rate limited, 400 a refusal', () => {
    expect(failureOf(401, { error: 'signed_out' }, null).kind).toBe('signed_out');
    expect(failureOf(404, { error: 'not_found' }, null).kind).toBe('not_found');
    expect(failureOf(429, { error: 'rate_limited' }, '120').kind).toBe('rate_limited');
    expect(failureOf(400, { problems: ['roles: x'] }, null).kind).toBe('refused');
  });

  it('a 5xx, or no answer at all (status 0), is "unavailable", whatever the body says', () => {
    expect(failureOf(500, null, null).kind).toBe('unavailable');
    expect(failureOf(502, '<html>Bad Gateway</html>', null).kind).toBe('unavailable');
    expect(failureOf(503, { error: 'x' }, null).kind).toBe('unavailable');
    expect(failureOf(0, null, null).kind).toBe('unavailable');
  });

  it('any other 4xx is a plain failure', () => {
    expect(failureOf(403, { error: 'origin' }, null).kind).toBe('failed');
    expect(failureOf(409, null, null).kind).toBe('failed');
  });

  it("keeps the api's short code and its problem lines, and nothing that is not a string", () => {
    const refused = failureOf(400, { error: 'invalid_email', problems: ['a', 2, 'b'] }, null);
    expect(refused.code).toBe('invalid_email');
    expect(refused.problems).toEqual(['a', 'b']);
    expect(failureOf(400, 'not json', null).problems).toEqual([]);
    expect(failureOf(400, null, null).code).toBeNull();
  });

  it('reads Retry-After as whole seconds, and ignores a value that is not one', () => {
    expect(failureOf(429, null, '120').retryAfterSeconds).toBe(120);
    expect(failureOf(429, null, 'soon').retryAfterSeconds).toBeNull();
    expect(failureOf(429, null, null).retryAfterSeconds).toBeNull();
  });
});

describe('what the page says about a failure: its own words, never the api text', () => {
  it('a refused CV says why: not a PDF inside, or too big', () => {
    expect(messageFor(failureOf(415, { error: 'pdf_only' }, null))).toBe(
      'That file is not a PDF. Save your CV as a PDF and add it again.',
    );
    expect(messageFor(failureOf(413, { error: 'too_large' }, null))).toBe(
      'That file is over 5 MB. Please send a smaller PDF.',
    );
  });

  it('a refused filter is told in plain words, by its field', () => {
    expect(problemMessage('roles: pick at least one role (data rule 8)')).toBe(
      'Pick at least one role.',
    );
    expect(problemMessage('countries.0: a two-letter country code')).toBe(
      'Countries are two-letter codes, like DE or GB.',
    );
    expect(problemMessage('skills: not in the skill registry: Cobol, Fortran')).toBe(
      'Jobfily does not know these skills: Cobol, Fortran. Check the spelling, or leave them out.',
    );
  });

  it('a save or a removal the tracker refuses says why; an unknown code gets the fixed sentence', () => {
    const refused = (code: string) => messageFor(failureOf(409, { error: code }, null));
    expect(refused('hidden')).toContain('You marked this job "not for me"');
    expect(refused('moved')).toContain('This job has moved on your tracker since');
    expect(refused('constructor')).toBe('Something went wrong. Please try again.');
  });

  it('asking to be emailed about a field that has jobs is told in plain words', () => {
    expect(problemMessage('notifyWhenFieldOpens: only for a field with no jobs yet')).toBe(
      'Emails are only for a field Jobfily has no jobs in yet. Pick your field and try again.',
    );
  });

  it('a problem it does not know gets one fixed sentence, so no api text reaches the page', () => {
    expect(problemMessage('cursor: not a cursor from this shortlist')).toBe(
      'These filters could not be used. Please check them and try again.',
    );
    expect(problemMessage('<b>anything</b>')).toBe(
      'These filters could not be used. Please check them and try again.',
    );
  });

  it('a refusal lists each problem once', () => {
    const failure = new ApiFailure('refused', 400, null, ['limit: x', 'cursor: y'], null);
    expect(messageFor(failure)).toBe(
      'These filters could not be used. Please check them and try again.',
    );
  });

  it('an api that is down says so plainly and can be tried again', () => {
    const down = failureOf(502, null, null);
    expect(messageFor(down)).toBe(
      'Jobfily is not answering right now. Please try again in a moment.',
    );
    expect(canRetry(down)).toBe(true);
    expect(canRetry(failureOf(400, null, null))).toBe(false);
  });

  it('rate limited: wait, in minutes rounded up when the api says how long', () => {
    expect(messageFor(failureOf(429, null, '61'))).toBe(
      'Too many tries. Please wait 2 minutes and try again.',
    );
    expect(messageFor(failureOf(429, null, '30'))).toBe(
      'Too many tries. Please wait 1 minute and try again.',
    );
    expect(messageFor(failureOf(429, null, null))).toBe(
      'Too many tries. Please wait a few minutes and try again.',
    );
  });

  it('anything else is one plain sentence, never the error text', () => {
    expect(messageFor(new Error('api answered 418 teapot'))).toBe(
      'Something went wrong. Please try again.',
    );
    expect(messageFor(failureOf(403, { error: 'bad_origin' }, null))).toBe(
      'Something went wrong. Please try again.',
    );
  });
});
