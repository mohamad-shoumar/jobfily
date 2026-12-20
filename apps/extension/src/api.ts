import {
  AutofillPlan,
  type AutofillReport,
  MeResponse,
  type SaveAnswers,
  SaveAnswersResponse,
  type UndoAnswer,
} from '@jobfily/shared';

/** No answer for this long is a failure. */
const ANSWER_WITHIN_MS = 15_000;

export class NotConnected extends Error {
  override name = 'NotConnected';
}

/** Jobfily will not take this, now or later: the job is gone, or the user hid it. */
export class Refused extends Error {
  override name = 'Refused';
}

/** Jobfily's routes for the extension (/autofill), with the connection's token and never a cookie. */
export class JobfilyApi {
  constructor(
    private readonly origin: string,
    /** `refused`: the token Jobfily did not take, so a newer one is needed. */
    private readonly accessToken: (refused?: string) => Promise<string | null>,
    private readonly request: typeof fetch,
  ) {}

  /** The email of the account the extension is connected to; null when there is none. */
  async account(): Promise<string | null> {
    try {
      return MeResponse.parse(await (await this.call('GET', 'account')).json()).email;
    } catch (error) {
      if (error instanceof NotConnected) return null;
      throw error;
    }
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

  async undo(jobId: string, undo: UndoAnswer): Promise<void> {
    await this.call('POST', `jobs/${encodeURIComponent(jobId)}/answers/undo`, undo);
  }

  async applied(jobId: string): Promise<void> {
    await this.call('POST', `jobs/${encodeURIComponent(jobId)}/applied`, {});
  }

  private async call(
    method: 'GET' | 'PUT' | 'POST',
    path: string,
    body?: unknown,
    allowed: number[] = [],
    refused?: string,
  ): Promise<Response> {
    const token = await this.accessToken(refused);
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
    if (answer.status === 401) {
      if (refused !== undefined) throw new NotConnected('Jobfily refused a new token too');
      // Disconnected at Jobfily, most often: asking for a new token finds out, and forgets the connection.
      return this.call(method, path, body, allowed, token);
    }
    if (!answer.ok && !allowed.includes(answer.status)) {
      const said = `Jobfily answered ${answer.status} to ${method} ${path}`;
      throw answer.status < 500 && answer.status !== 429 ? new Refused(said) : new Error(said);
    }
    return answer;
  }
}
