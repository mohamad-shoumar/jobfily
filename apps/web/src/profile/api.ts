import {
  type AnswerInput,
  type JobAnswer,
  JobAnswersResponse,
  SavedAnswer,
  type SavedAnswer as SavedAnswerType,
  SavedAnswersResponse,
  type SaveAnswerBody,
  type WorkHistoryInput,
  WorkHistoryResponse,
} from '@jobfily/shared';
import { jsonBody, request } from '../http';

/** Your jobs and schools, in your order; `updatedAt` is null when nothing is saved yet. */
export async function getWorkHistory(): Promise<WorkHistoryResponse> {
  return WorkHistoryResponse.parse(await (await request('/me/work-history')).json());
}

/**
 * Saves the whole list in place of the one `basedOn` names (its `updatedAt`, null for none): a 409
 * `changed` when another has been saved since.
 */
export async function saveWorkHistory(
  history: WorkHistoryInput & { basedOn: string | null },
): Promise<WorkHistoryResponse> {
  return WorkHistoryResponse.parse(
    await (await request('/me/work-history', jsonBody('PUT', history))).json(),
  );
}

/** Your answers for every job's form, by question. */
export async function getSavedAnswers(): Promise<SavedAnswerType[]> {
  return SavedAnswersResponse.parse(await (await request('/me/answers')).json()).answers;
}

/** Saves one for every job's form; with `fromJob`, as an answer given for that job. */
export async function saveAnswer(answer: SaveAnswerBody): Promise<SavedAnswerType> {
  return SavedAnswer.parse(await (await request('/me/answers', jsonBody('PUT', answer))).json());
}

export async function deleteAnswer(question: string): Promise<void> {
  await request(`/me/answers?${new URLSearchParams({ question }).toString()}`, {
    method: 'DELETE',
  });
}

/** Your answers kept for one job only, with their job. */
export async function getJobAnswers(): Promise<JobAnswer[]> {
  return JobAnswersResponse.parse(await (await request('/me/job-answers')).json()).answers;
}

export async function saveJobAnswer(jobId: string, answer: AnswerInput): Promise<SavedAnswerType> {
  const path = `/me/applications/${encodeURIComponent(jobId)}/answers`;
  return SavedAnswer.parse(await (await request(path, jsonBody('PUT', answer))).json());
}

export async function deleteJobAnswer(jobId: string, question: string): Promise<void> {
  const query = new URLSearchParams({ question }).toString();
  await request(`/me/applications/${encodeURIComponent(jobId)}/answers?${query}`, {
    method: 'DELETE',
  });
}
