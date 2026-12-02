import type { Database } from '../../../database/database.js';
import type {
  BoardRepository,
  CatalogRepositories,
  CatalogStore,
  JobRepository,
  PostingRepository,
} from '../application/ports/catalog-store.js';
import { KyselyBoards } from './kysely-boards.js';
import { KyselyJobs } from './kysely-jobs.js';
import { KyselyPostings } from './kysely-postings.js';

function repositories(db: Database): CatalogRepositories {
  return {
    boards: new KyselyBoards(db),
    postings: new KyselyPostings(db),
    jobs: new KyselyJobs(db),
  };
}

/** The catalog repositories on Kysely; `transaction` gives the same repositories on one transaction. */
export class KyselyCatalogStore implements CatalogStore {
  readonly boards: BoardRepository;
  readonly postings: PostingRepository;
  readonly jobs: JobRepository;

  constructor(private readonly db: Database) {
    ({ boards: this.boards, postings: this.postings, jobs: this.jobs } = repositories(db));
  }

  transaction<T>(work: (repositories: CatalogRepositories) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => work(repositories(trx)));
  }
}
