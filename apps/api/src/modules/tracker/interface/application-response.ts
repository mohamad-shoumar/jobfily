import type { Application } from '@jobfily/shared';
import type { StoredApplication } from '../application/ports/application-store.js';

/** A card as the api answers it (packages/shared Application): times as ISO text. */
export function applicationResponse(a: StoredApplication): Application {
  return {
    jobId: a.jobId,
    title: a.title,
    company: a.company,
    url: a.url,
    jobStatus: a.jobStatus,
    arrangement: a.arrangement,
    countries: a.countries,
    stage: a.stage,
    closedReason: a.closedReason,
    savedAt: a.savedAt.toISOString(),
    appliedAt: a.appliedAt?.toISOString() ?? null,
    appliedHow: a.appliedHow,
    stageChangedAt: a.stageChangedAt.toISOString(),
    autofill: a.autofill && {
      ...a.autofill,
      startedAt: a.autofill.startedAt.toISOString(),
      updatedAt: a.autofill.updatedAt.toISOString(),
    },
    answers: a.answers.map((answer) => ({ ...answer, updatedAt: answer.updatedAt.toISOString() })),
  };
}
