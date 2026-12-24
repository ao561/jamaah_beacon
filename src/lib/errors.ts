/** The request never got an answer, so nothing can be assumed about whether it worked. */
export class ConnectionError extends Error {
  constructor() {
    super("Couldn't reach the server, so nothing is confirmed. Check your signal and try again.");
    this.name = 'ConnectionError';
  }
}
