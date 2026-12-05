import { ConsentAnswer, ConsentResponse } from '@jobfily/shared';
import { isFailure, jsonBody, request } from '../http';

/** The consent page's request; null when it expired, was answered, or never existed. */
export async function getConsent(requestId: string): Promise<ConsentResponse | null> {
  try {
    return ConsentResponse.parse(
      await (await request(`/oauth/requests/${encodeURIComponent(requestId)}`)).json(),
    );
  } catch (error) {
    if (isFailure(error, 'not_found')) return null;
    throw error;
  }
}

/** Approve or deny: where the browser goes next (the assistant, with a code or the refusal). */
export async function answerConsent(
  requestId: string,
  answer: 'approve' | 'deny',
): Promise<string | null> {
  try {
    const res = await request(
      `/oauth/requests/${encodeURIComponent(requestId)}/${answer}`,
      jsonBody('POST', {}),
    );
    return ConsentAnswer.parse(await res.json()).redirectTo;
  } catch (error) {
    if (isFailure(error, 'not_found')) return null;
    throw error;
  }
}
