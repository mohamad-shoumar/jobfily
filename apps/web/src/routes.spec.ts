import { describe, expect, it } from 'vitest';
import { legacyPath, routeFor, SIGNED_IN_ONLY, titleFor } from './routes';

describe('which page an address shows', () => {
  it('names every page of the app by its path', () => {
    expect(routeFor('/')).toBe('home');
    expect(routeFor('/shortlist')).toBe('shortlist');
    expect(routeFor('/hidden')).toBe('hidden');
    expect(routeFor('/tracker')).toBe('tracker');
    expect(routeFor('/account')).toBe('account');
    expect(routeFor('/profile')).toBe('profile');
    expect(routeFor('/welcome')).toBe('welcome');
    expect(routeFor('/privacy')).toBe('privacy');
    expect(routeFor('/sign-in')).toBe('sign_in');
    expect(routeFor('/sign-in/email')).toBe('email_landing');
    expect(routeFor('/oauth/consent')).toBe('consent');
    expect(routeFor('/stats')).toBe('stats');
  });

  it('a trailing slash is the same page', () => {
    expect(routeFor('/shortlist/')).toBe('shortlist');
    expect(routeFor('/privacy/')).toBe('privacy');
  });

  it('any other path is the not-found page, never the home page', () => {
    expect(routeFor('/nope')).toBe('not_found');
    expect(routeFor('/shortlist/extra')).toBe('not_found');
    expect(routeFor('/Shortlist')).toBe('not_found');
    expect(routeFor('/api')).toBe('not_found');
  });

  it('the tracker, the hidden jobs and the account need a session; the shortlist works signed out too', () => {
    expect(SIGNED_IN_ONLY.has('tracker')).toBe(true);
    expect(SIGNED_IN_ONLY.has('hidden')).toBe(true);
    expect(SIGNED_IN_ONLY.has('welcome')).toBe(true);
    expect(SIGNED_IN_ONLY.has('account')).toBe(true);
    expect(SIGNED_IN_ONLY.has('profile')).toBe(true);
    expect(SIGNED_IN_ONLY.has('shortlist')).toBe(false);
    expect(SIGNED_IN_ONLY.has('home')).toBe(false);
  });

  it('the site stats never send you to sign in: signed out, they are a page that does not exist', () => {
    expect(SIGNED_IN_ONLY.has('stats')).toBe(false);
  });
});

describe('page titles', () => {
  it('each page has its own title, with the app name last', () => {
    expect(titleFor('shortlist')).toBe('Shortlist · Jobfily');
    expect(titleFor('tracker')).toBe('Tracker · Jobfily');
    expect(titleFor('hidden')).toBe('Jobs you hid · Jobfily');
    expect(titleFor('profile')).toBe('Your profile · Jobfily');
    expect(titleFor('welcome')).toBe('Welcome · Jobfily');
    expect(titleFor('privacy')).toBe('Privacy · Jobfily');
    expect(titleFor('not_found')).toBe('Page not found · Jobfily');
    expect(titleFor('stats')).toBe('Site stats · Jobfily');
  });

  it('the home page is the app name alone', () => {
    expect(titleFor('home')).toBe('Jobfily');
  });
});

describe('older addresses', () => {
  it('the shortlist and the health check used to live after a #; the shortlist moves to its path', () => {
    expect(legacyPath('#/shortlist')).toBe('/shortlist');
    expect(legacyPath('#/')).toBe('/');
  });

  it("an email link's fragment or no fragment is left alone", () => {
    expect(legacyPath('#token=abc.def')).toBeNull();
    expect(legacyPath('')).toBeNull();
  });
});
