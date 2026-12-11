import {
  AutofillPlan,
  type AutofillReport,
  type SaveAnswers,
  SaveAnswersResponse,
} from '@jobfily/shared';

/** No answer for this long is a failure. */
const ANSWER_WITHIN_MS = 15_000;

export class NotConnected extends Error {
  override name = 'NotConnected';
}

/** Jobfily's routes for the extension (/autofill), with the connection's token and never a cookie. */
export class JobfilyApi {
  constructor(
    private readonly origin: string,
    private readonly accessToken: () => Promise<string | null>,
    private readonly request: typeof fetch,
  ) {}

  async connected(): Promise<boolean> {
    return (await this.accessToken()) !== null;
  }

  async plan(jobId: string): Promise<AutofillPlan> {
    const answer = await this.call('GET', `jobs/${encodeURIComponent(jobId)}`);
    return AutofillPlan.parse(await answer.json());
  }

  /** The user's CV; null when they have none. */
  async resume(): Promise<Uint8Array | null> {
    const answer = await this.call('GET', 'resume', undefined, [404]);
    return answer.ok ? new Uint8Array(await answer.arrayBuffer()) : null;
  }

  async report(jobId: string, report: AutofillReport): Promise<void> {
    await this.call('PUT', `jobs/${encodeURIComponent(jobId)}/run`, report);
  }

  async save(jobId: string, answers: SaveAnswers): Promise<SaveAnswersResponse> {
    const answer = await this.call('POST', `jobs/${encodeURIComponent(jobId)}/answers`, answers);
    return SaveAnswersResponse.parse(await answer.json());
  }

  async applied(jobId: string): Promise<void> {
    await this.call('POST', `jobs/${encodeURIComponent(jobId)}/applied`, {});
  }

  private async call(
    method: 'GET' | 'PUT' | 'POST',
    path: string,
    body?: unknown,
    allowed: number[] = [],
  ): Promise<Response> {
    const token = await this.accessToken();
    if (token === null) throw new NotConnected('not connected to a Jobfily account');
    const request = this.request;
    const answer = await request(`${this.origin}/api/autofill/${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined && { 'content-type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      credentials: 'omit',
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    });
    if (answer.status === 401) throw new NotConnected('Jobfily ended the connection');
    if (!answer.ok && !allowed.includes(answer.status))
      throw new Error(`Jobfily answered ${answer.status} to ${method} ${path}`);
    return answer;
  }
}
