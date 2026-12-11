import {
  type Application,
  AUTOFILL_SILENT_SECONDS,
  type AutofillRun,
  type ExtensionHello,
} from '@jobfily/shared';
import type { startAutofill } from '../extension/extension';
import { type Click, type View, viewOf } from './view';

/** What following the fills needs of the world outside. */
export interface World {
  /** The extension in this browser; null without one. */
  hello: () => Promise<ExtensionHello | null>;
  fill: (jobId: string) => ReturnType<typeof startAutofill>;
  /** Has the extension say when the api knows more about a fill, while Chrome keeps it awake. */
  onNews: (heard: () => void) => void;
  /** Every card of the tracker, each with its last run. */
  cards: () => Promise<Application[]>;
  /** Whether the user can see this page. */
  visible: () => boolean;
  /** The cards could not be read. */
  failed: (error: unknown) => void;
}

/** What the page shows. Replaced, never changed, so React sees every change. */
export interface Shown {
  /** Undefined while asking; null when this browser has none. */
  extension: ExtensionHello | null | undefined;
  viewOf: (jobId: string) => View;
  /** The last change, for screen readers. */
  said: string;
  /** The install dialog is open. */
  installing: boolean;
}

interface Asked {
  title: string;
  click: Click;
  at: number;
  /** Counts clicks and reads of the api in the order they were made. */
  turn: number;
  /** When the run the page knew then was last heard of: the same one is not news. */
  before: string | null;
}

interface Known {
  title: string;
  saved: boolean;
  run: AutofillRun | null;
}

/**
 * The extension says when there is news; a page it cannot reach asks this often while a fill is at
 * work, and after a quiet minute less often.
 */
const ASK_EVERY_MS = 2_000;
const ASK_QUIET_EVERY_MS = 10_000;
const QUIET_AFTER_MS = 60_000;
/** A bot check left alone for this long is asked about no more, until the user comes back. */
const CHECK_LEFT_MS = 10 * 60_000;

const WAITING: ReadonlySet<Click> = new Set<Click>(['asking', 'started', 'already_filling']);

/**
 * Starts fills and follows them, for the shortlist and the tracker alike. The extension tells the api
 * how a fill goes, and the page reads it there: when the extension says so, every few seconds while
 * one is at work or waits at a bot check and the page is in sight, and once when the user comes back
 * to the page.
 */
export class Fills {
  private readonly clicks = new Map<string, Asked>();
  private known = new Map<string, Known>();
  private extension: ExtensionHello | null | undefined;
  private said = '';
  private installing = false;
  private shown: Shown;
  private turn = 0;
  /** A card is known here: from then on the tracker is read again when the user comes back. */
  private read = false;
  private reading: Promise<Application[]> | null = null;
  private newsAt = 0;
  private down = false;
  private watching = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly watchers = new Set<() => void>();
  private readonly pages = new Set<(cards: Application[]) => void>();

  constructor(private readonly world: World) {
    this.shown = this.show();
  }

  get = (): Shown => this.shown;

  subscribe = (changed: () => void): (() => void) => {
    this.watchers.add(changed);
    return () => this.watchers.delete(changed);
  };

  /** Each list of cards read from now on. Gives back how to stop. */
  onCards(page: (cards: Application[]) => void): () => void {
    this.pages.add(page);
    return () => this.pages.delete(page);
  }

  /** The page is open: looks for the extension, and follows what is being filled. */
  watch(): () => void {
    this.watching = true;
    if (this.extension === undefined)
      void this.world.hello().then((found) => {
        this.extension = found;
        this.changed();
      });
    this.schedule();
    return () => {
      this.watching = false;
      clearTimeout(this.timer);
    };
  }

  /** The user left this page, or came back to it. */
  looked(): void {
    clearTimeout(this.timer);
    if (this.world.visible() && (this.read || this.atWork())) void this.refresh();
  }

  /** Fills the job's form. `save` puts the job on the tracker, at the same moment. */
  async start({ id, title }: { id: string; title: string }, save: () => void): Promise<void> {
    if (this.shown.viewOf(id).busy) return;
    const asked: Asked = {
      title,
      click: 'asking',
      at: Date.now(),
      turn: ++this.turn,
      before: this.known.get(id)?.run?.updatedAt ?? null,
    };
    const earlier = this.clicks.get(id);
    this.clicks.set(id, asked);
    if (!this.extension) {
      this.changed();
      // It may have been loaded since: a page that another extension lets in would see it.
      this.extension = await this.world.hello();
      if (!this.extension) {
        if (earlier) this.clicks.set(id, earlier);
        else this.clicks.delete(id);
        this.installing = true;
        return this.changed();
      }
    }
    this.newsAt = Date.now();
    this.say([[title, 'Filling the form…']]);
    this.changed();
    save();
    this.world.onNews(this.heard);
    const click = await this.world.fill(id);
    // The extension's first report may be here before its answer.
    if (this.clicks.get(id) !== asked) return;
    asked.click = click;
    const { status, problem } = this.viewOf(id);
    if (problem) this.say([[title, status]]);
    this.changed();
  }

  private waits = false;
  /** The api knows more, maybe since the read that is under way: then it is read once more. */
  private readonly heard = async (): Promise<void> => {
    if (this.waits) return;
    this.waits = true;
    await this.reading?.catch(() => undefined);
    this.waits = false;
    await this.refresh();
  };

  closeInstall(): void {
    this.installing = false;
    this.changed();
  }

  /** Reads the tracker. One read at a time: a second one asked for meanwhile is the same. */
  load = (): Promise<Application[]> => {
    if (this.reading) return this.reading;
    const turn = ++this.turn;
    this.reading = this.world
      .cards()
      .then((cards) => {
        this.down = false;
        this.read = true;
        this.learn(cards, turn);
        for (const page of this.pages) page(cards);
        return cards;
      })
      .finally(() => {
        this.reading = null;
        this.schedule();
      });
    return this.reading;
  };

  /** A card the api answered to a change made on the page. */
  learnCard(card: Application): void {
    this.known.set(card.jobId, knownOf(card));
    this.read = true;
    const asked = this.clicks.get(card.jobId);
    // Answered as the fill was starting: a run that began before the click is the one before it, a
    // later one that has already ended is this fill's.
    if (asked && card.autofill && card.autofill.state !== 'filling') {
      if (Date.parse(card.autofill.startedAt) < asked.at) asked.before = card.autofill.updatedAt;
      else {
        this.clicks.delete(card.jobId);
        this.say([[card.title, this.viewOf(card.jobId).status]]);
      }
    }
    this.changed();
  }

  /** The job is off the tracker, and its run with it. */
  forget(jobId: string): void {
    this.known.delete(jobId);
    this.clicks.delete(jobId);
    this.changed();
  }

  /** Tells screen readers about a change the page made of a list of cards. */
  tell(text: string): void {
    this.said = text;
    this.changed();
  }

  /** Whether the page knows how this job's last fill went. */
  knows = (jobId: string): boolean => this.known.has(jobId);

  /** Reads the tracker again. A failure changes nothing on the page. */
  async refresh(): Promise<void> {
    try {
      await this.load();
    } catch (error) {
      this.down = true;
      this.world.failed(error);
    }
  }

  private learn(cards: Application[], turn: number): void {
    const before = this.known;
    const views = new Map(
      [...before.keys(), ...this.clicks.keys()].map((id) => [id, this.viewOf(id)]),
    );
    this.known = new Map(cards.map((card) => [card.jobId, knownOf(card)]));
    const news: [title: string, status: string | null][] = [];
    for (const [id, { title, run, saved }] of this.known) {
      const asked = this.clicks.get(id);
      if (run?.updatedAt !== before.get(id)?.run?.updatedAt) this.newsAt = Date.now();
      if (asked && run && run.updatedAt !== asked.before) {
        if (turn > asked.turn) this.clicks.delete(id);
        // Read before the click: how an earlier fill ended, which the page did not know.
        else asked.before = run.updatedAt;
      }
      const was = views.get(id);
      const now = this.viewOf(id);
      if (saved && was && now.status !== null && !now.busy && now.status !== was.status)
        news.push([title, now.status]);
    }
    for (const [id, asked] of this.clicks)
      if (WAITING.has(asked.click) && Date.now() - asked.at >= AUTOFILL_SILENT_SECONDS * 1000) {
        asked.click = 'silent';
        news.push([asked.title, this.viewOf(id).status]);
      }
    if (news.length > 0) this.say(news);
    this.changed();
  }

  private viewOf(jobId: string): View {
    return viewOf(this.clicks.get(jobId)?.click, this.known.get(jobId)?.run ?? null);
  }

  private say(news: [title: string, status: string | null][]): void {
    this.said = news.map(([title, status]) => `${title}: ${status}`).join('. ');
  }

  /** Whether the api may have news: a fill is at work, or waits for the user at a bot check. */
  private atWork(): boolean {
    return (
      [...this.clicks.values()].some(({ click }) => WAITING.has(click)) ||
      [...this.known.values()].some(
        ({ saved, run }) =>
          saved &&
          (run?.state === 'filling' ||
            (run?.state === 'needs_check' &&
              Date.now() - Date.parse(run.updatedAt) < CHECK_LEFT_MS)),
      )
    );
  }

  private schedule(): void {
    clearTimeout(this.timer);
    if (!this.watching || this.reading || !this.atWork() || !this.world.visible()) return;
    const quiet = this.down || Date.now() - this.newsAt >= QUIET_AFTER_MS;
    this.timer = setTimeout(() => void this.refresh(), quiet ? ASK_QUIET_EVERY_MS : ASK_EVERY_MS);
  }

  private show(): Shown {
    const views = new Map(
      [...this.known.keys(), ...this.clicks.keys()].map((id) => [id, this.viewOf(id)]),
    );
    const { extension, said, installing } = this;
    return {
      extension,
      said,
      installing,
      viewOf: (id) => views.get(id) ?? viewOf(undefined, null),
    };
  }

  private changed(): void {
    this.shown = this.show();
    for (const watcher of this.watchers) watcher();
    this.schedule();
  }
}

const knownOf = ({ title, stage, autofill }: Application): Known => ({
  title,
  saved: stage === 'saved',
  run: autofill,
});
