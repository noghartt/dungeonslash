/** Thrown by sim stubs until their Phase 2 owner implements them. */
export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`not implemented: ${what}`);
    this.name = 'NotImplementedError';
  }
}

/** Body of a stub: `return notImplemented('sim/stats.computeStats')`. */
export function notImplemented(what: string): never {
  throw new NotImplementedError(what);
}

export function isNotImplemented(error: unknown): error is NotImplementedError {
  return error instanceof NotImplementedError || (error instanceof Error && error.message.startsWith('not implemented'));
}

/** Readable text of anything thrown. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.stack ? `${error.message}\n${error.stack}` : error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return String(error);
  }
}
