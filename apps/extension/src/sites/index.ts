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
  /** The posting an address of the site is about, as the site itself numbers it: also its thank-you page. */
  posting: RegExp;
}

const SITES: Record<Ats, Entry> = {
  greenhouse: {
    hosts: /(^|\.)greenhouse\.io$/,
    site: greenhouse,
    address: greenhouseAddress,
    posting: /^\/embed\/job_app\b.*[?&]token=([^&]+)|^\/[^/?]+\/jobs\/([^/?]+)/,
  },
  lever: {
    hosts: /(^|\.)lever\.co$/,
    site: lever,
    address: leverAddress,
    posting: /^\/[^/?]+\/([^/?]+)/,
  },
  ashby: {
    hosts: /(^|\.)ashbyhq\.com$/,
    site: ashby,
    address: ashbyAddress,
    posting: /^\/[^/?]+\/([^/?]+)/,
  },
  workable: {
    hosts: /(^|\.)workable\.com$/,
    site: workable,
    address: workableAddress,
    posting: /^(?:\/[^/?]+)?\/j\/([^/?]+)/,
  },
};

const entryFor = (url: URL) =>
  (Object.entries(SITES) as [Ats, Entry][]).find(([, { hosts }]) => hosts.test(url.hostname));

/** The adapter for a page, by its host; the general one for any other site. */
export const siteFor = (url: URL): Site => entryFor(url)?.[1].site ?? general;

/**
 * The posting a page on one of the four sites is about (`id` null: the company's list of jobs, an
 * error); null on any other site. Without the board: an id is one posting's on the whole site, and a
 * board that got a new name leads on from its old one.
 */
export function postingOf(url: URL): { ats: Ats; id: string | null } | null {
  const [ats, entry] = entryFor(url) ?? [];
  if (!ats || !entry) return null;
  const found = entry.posting.exec(url.pathname + url.search);
  return { ats, id: found ? decodeURIComponent(found[1] ?? found[2]!) : null };
}

/** Where a job's form opens with no click: the site's own page, also when the posting's link is the company's. */
export function formAddress(job: AutofillPlan['job']): string {
  return SITES[job.ats].address(job);
}
