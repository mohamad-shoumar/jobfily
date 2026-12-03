/**
 * A failed model call. The message holds the exit status or a short reason only: never the prompt,
 * the posting or the model's reply, and it carries no `cause`.
 */
export class TagModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TagModelError';
  }
}
