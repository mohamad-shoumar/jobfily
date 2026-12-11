import type { AutofillPlan } from '@jobfily/shared';
import type { FormAddress, Site } from '../form/types';
import { general } from './general';

/** Which adapter fills which site. A new site is one line in SITES. */

type Ats = AutofillPlan['job']['ats'];

interface Entry {
  /** The hosts its forms are on. */
  hosts: RegExp;
  site: Site;
  address: FormAddress;
}

const SITES: Partial<Record<Ats, Entry>> = {};

/** The adapter for a page, by its host; the general one for any other site. */
export function siteFor(url: URL): Site {
  const known = Object.values(SITES).find(({ hosts }) => hosts.test(url.hostname));
  return known?.site ?? general;
}

/** Where to open a job's form: the site's own form address, or else the posting's link. */
export function formAddress(job: AutofillPlan['job']): string {
  return SITES[job.ats]?.address(job) ?? job.url;
}
