import type { AutofillPlan } from '@jobfily/shared';
import type { FormAddress, Site } from '../form/types';
import { ashby, ashbyAddress } from './ashby';
import { general } from './general';
import { greenhouse, greenhouseAddress } from './greenhouse';
import { lever, leverAddress } from './lever';
import { workable, workableAddress } from './workable';

/** Which adapter fills which site. A new site is one line in SITES. */

type Ats = AutofillPlan['job']['ats'];

interface Entry {
  /** The hosts its forms are on. */
  hosts: RegExp;
  site: Site;
  address: FormAddress;
}

const SITES: Record<Ats, Entry> = {
  greenhouse: { hosts: /(^|\.)greenhouse\.io$/, site: greenhouse, address: greenhouseAddress },
  lever: { hosts: /(^|\.)lever\.co$/, site: lever, address: leverAddress },
  ashby: { hosts: /(^|\.)ashbyhq\.com$/, site: ashby, address: ashbyAddress },
  workable: { hosts: /(^|\.)workable\.com$/, site: workable, address: workableAddress },
};

/** The adapter for a page, by its host; the general one for any other site. */
export function siteFor(url: URL): Site {
  const known = Object.values(SITES).find(({ hosts }) => hosts.test(url.hostname));
  return known?.site ?? general;
}

/** Where a job's form opens with no click: the site's own page, also when the posting's link is the company's. */
export function formAddress(job: AutofillPlan['job']): string {
  return SITES[job.ats].address(job);
}
