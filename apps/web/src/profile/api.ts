import {
  type AnswerInput,
  SavedAnswer,
  type SavedAnswer as SavedAnswerType,
  SavedAnswersResponse,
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

export async function saveAnswer(answer: AnswerInput): Promise<SavedAnswerType> {
  return SavedAnswer.parse(await (await request('/me/answers', jsonBody('PUT', answer))).json());
}

export async function deleteAnswer(question: string): Promise<void> {
  await request(`/me/answers?${new URLSearchParams({ question }).toString()}`, {
    method: 'DELETE',
  });
}
