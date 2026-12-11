import type { AutofillPlan } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { general } from './general';
import { formAddress, siteFor } from './index';

const job: AutofillPlan['job'] = {
  id: '00000000-0000-4000-8000-000000000001',
  title: 'Software Engineer',
  company: 'Example Software Ltd',
  countries: ['GB'],
  status: 'open',
  ats: 'greenhouse',
  boardSlug: 'example',
  externalId: '1',
  url: 'https://careers.example.com/jobs/1',
};

describe('which adapter fills which site', () => {
  it.each(['https://jobs.example.com/apply', 'https://example.breezy.hr/p/1/apply'])(
    'a site without one of its own gets the general one: %s',
    (url) => {
      expect(siteFor(new URL(url))).toBe(general);
    },
  );

  it.each(['greenhouse', 'lever', 'ashby', 'workable'] as const)(
    "a job on %s opens on that site's own form, which its own adapter fills",
    (ats) => {
      const address = new URL(formAddress({ ...job, ats }));
      expect(address.protocol).toBe('https:');
      expect(siteFor(address).name).toBe(ats);
    },
  );

  it('a host that only ends in the same letters gets the general one', () => {
    expect(siteFor(new URL('https://notgreenhouse.io/embed/job_app'))).toBe(general);
  });
});
