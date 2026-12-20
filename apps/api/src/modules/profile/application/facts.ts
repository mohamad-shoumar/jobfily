import type { Clock } from '../../../shared/clock.js';
import { type Fact, type Facts, fillEmptyFacts, takeBackFacts } from '../domain/facts.js';
import type { ProfileStore } from './ports/profiles.js';

/**
 * Facts the user typed on a form, for the profile's empty fields (domain/facts.ts). Judged on the
 * row as it is held for the save, so a change on the profile page at the same moment is never written
 * over. Nothing is written when nothing changes (data rule 3).
 */
export class FillEmptyProfileFacts {
  constructor(
    private readonly profiles: ProfileStore,
    private readonly clock: Clock,
  ) {}

  async execute(userId: string, facts: Facts): Promise<Fact[]> {
    const saved = await this.profiles.find(userId);
    if (fillEmptyFacts(saved?.answers ?? {}, facts).filled.length === 0) return [];
    let filled: Fact[] = [];
    const at = this.clock.now();
    await this.profiles.change(userId, at, (current) => {
      const next = fillEmptyFacts(current.answers, facts);
      filled = next.filled;
      return filled.length > 0 ? { ...current, answers: next.answers, updatedAt: at } : current;
    });
    return filled;
  }
}

/** Takes such facts out again, where the profile still says them: the user took the answer back. */
export class TakeBackProfileFacts {
  constructor(
    private readonly profiles: ProfileStore,
    private readonly clock: Clock,
  ) {}

  async execute(userId: string, facts: Facts): Promise<void> {
    const saved = await this.profiles.find(userId);
    if (!saved || sameAnswers(takeBackFacts(saved.answers, facts), saved.answers)) return;
    const at = this.clock.now();
    await this.profiles.change(userId, at, (current) => {
      const answers = takeBackFacts(current.answers, facts);
      return sameAnswers(answers, current.answers)
        ? current
        : { ...current, answers, updatedAt: at };
    });
  }
}

const sameAnswers = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
