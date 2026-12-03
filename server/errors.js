export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export function requireInput(valid, message) {
  if (!valid) throw new RequestError(400, message);
}
