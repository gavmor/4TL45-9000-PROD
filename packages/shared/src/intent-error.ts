/** A refusal the client is told about (`ack {ok: false, code}`), as opposed to a malformed payload. */
export class IntentError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = "IntentError";
  }
}
