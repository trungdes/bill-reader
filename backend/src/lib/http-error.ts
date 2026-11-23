// Throw this from a route to send a client error. The central error handler reads
// `status` and, because `expose` is true, sends `message` to the client.
export class HttpError extends Error {
  status: number;
  expose = true;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
