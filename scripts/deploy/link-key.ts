/** What is wrong with an INVITATION_TOKEN_KEY, or null. Never quotes the value. */
export function linkKeyProblem(value: string): string | null {
  // Node ignores characters that are not base64, so the text has to survive a round trip.
  const bytes = Buffer.from(value, 'base64');
  return bytes.length === 32 && bytes.toString('base64') === value
    ? null
    : 'must be 32 random bytes as base64: 44 characters ending in =, with no spaces or line breaks.';
}
