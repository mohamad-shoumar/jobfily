import type { Database } from '../../../database/database.js';
import { type AiTagQueue, noAiTagQueue } from '../application/ports/ai-tag-queue.js';
import type {
  BoardRepository,
  CatalogRepositories,
  CatalogStore,
  JobRepository,
  PostingRepository,
  PostingTagRepository,
} from '../application/ports/catalog-store.js';
import type { UserWork } from '../application/ports/user-work.js';
import { KyselyBoards } from './kysely-boards.js';
import { KyselyJobs } from './kysely-jobs.js';
import { KyselyPostingTags } from './kysely-posting-tags.js';
import { KyselyPostings } from './kysely-postings.js';
import { KyselyUserWork } from './kysely-user-work.js';

/** Builds the AI-tag queue on a database or transaction; none when the AI tagger is off. */
export type AiTagQueueOn = (db: Database) => AiTagQueue;

function repositories(db: Database, aiTagQueueOn: AiTagQueueOn): CatalogRepositories {
  return {
    boards: new KyselyBoards(db),
    postings: new KyselyPostings(db),
    jobs: new KyselyJobs(db),
    tags: new KyselyPostingTags(db),
    userWork: new KyselyUserWork(db),
    aiTagQueue: aiTagQueueOn(db),
  };
}

/**
 * The catalog repositories on Kysely; `transaction` gives the same repositories on one transaction,
 * the AI-tag queue included, so a job queued there commits with the transaction's writes.
 */
export class KyselyCatalogStore implements CatalogStore {
  readonly boards: BoardRepository;
  readonly postings: PostingRepository;
  readonly jobs: JobRepository;
  readonly tags: PostingTagRepository;
  readonly userWork: UserWork;
  readonly aiTagQueue: AiTagQueue;

  constructor(
    private readonly db: Database,
    private readonly aiTagQueueOn: AiTagQueueOn = () => noAiTagQueue,
  ) {
    ({
      boards: this.boards,
      postings: this.postings,
      jobs: this.jobs,
      tags: this.tags,
      userWork: this.userWork,
      aiTagQueue: this.aiTagQueue,
    } = repositories(db, aiTagQueueOn));
  }

  transaction<T>(work: (repositories: CatalogRepositories) => Promise<T>): Promise<T> {
    return this.db.transaction().execute((trx) => work(repositories(trx, this.aiTagQueueOn)));
  }
}
