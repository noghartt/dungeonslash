/** Same test as src/core/errors.ts `isNotImplemented`, without importing TypeScript: stubs throw `not implemented: <what>`. */
export function isNotImplemented(e) {
  return e instanceof Error && (e.name === 'NotImplementedError' || e.message.startsWith('not implemented'));
}
export const notImplementedWhat = (e) => String(e.message).replace(/^not implemented:\s*/, '');
