// Forge supplies the principal independently of browser-provided payloads.
export function signedInOnly(definitions) {
  return Object.fromEntries(Object.entries(definitions).map(([key, resolve]) => [
    key, request => {
      const {accountId, accountType} = request.context ?? {};
      if (typeof accountId !== 'string' || !accountId.trim() ||
          accountId === 'anonymous' || accountType === 'anonymous') {
        throw new Error('Sign in to access live Archiva data.');
      }
      return resolve(request);
    }
  ]));
}
