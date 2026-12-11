import {
  Application,
  type ApplicationStage,
  ApplicationsResponse,
  type MoveApplication,
} from '@jobfily/shared';
import { ApiFailure, jsonBody, request } from '../http';

const pathOf = (jobId: string) => `/me/applications/${encodeURIComponent(jobId)}`;

/** Settles once every change sent so far has its answer. */
let changes: Promise<unknown> = Promise.resolve();

/**
 * The page shows a change before the api answers, so a second click, or the tracker's page, can come
 * first. Changes are sent one after the other, in the order they were made.
 */
function inOrder<T>(change: () => Promise<T>): Promise<T> {
  const answer = changes.then(change);
  changes = answer.catch(() => undefined);
  return answer;
}

/** Every card of your tracker, the last changed first, with the changes still on their way. */
export async function getApplications(): Promise<Application[]> {
  await changes;
  return ApplicationsResponse.parse(await (await request('/me/applications')).json()).applications;
}

/** Saves a job to your tracker. One already there keeps its stage, which the answer says. */
export async function saveJob(jobId: string): Promise<Application> {
  return inOrder(async () =>
    Application.parse(await (await request(pathOf(jobId), { method: 'PUT' })).json()),
  );
}

export async function moveApplication(jobId: string, move: MoveApplication): Promise<Application> {
  return inOrder(async () =>
    Application.parse(await (await request(pathOf(jobId), jsonBody('PATCH', move))).json()),
  );
}

/** Removes the card, if it is still in the stage this page shows it in. */
export async function removeApplication(jobId: string, stage: ApplicationStage): Promise<void> {
  await inOrder(() => request(`${pathOf(jobId)}?stage=${stage}`, { method: 'DELETE' }));
}

/**
 * Takes back a Save. Gives the stage the job is in afterwards: none, or where it has moved since
 * (applied to from another tab), in which case it stays.
 */
export async function unsaveJob(jobId: string): Promise<ApplicationStage | undefined> {
  try {
    await removeApplication(jobId, 'saved');
    return undefined;
  } catch (error) {
    if (!(error instanceof ApiFailure)) throw error;
    if (error.kind === 'not_found') return undefined;
    if (error.code === 'moved') return (await saveJob(jobId)).stage;
    throw error;
  }
}
