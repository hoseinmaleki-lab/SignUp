// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isToken } from '../../supabase/functions/_shared/contract.ts';
import {
  importLinkKey,
  newToken,
  openToken,
  sealToken,
} from '../../supabase/functions/_shared/link-cipher.ts';

const randomKey = () =>
  importLinkKey(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64'));
const HASH = 'ab'.repeat(32);

describe('sealed links', () => {
  it('opens to the same token, and looks different every time', async () => {
    const key = await randomKey();
    const token = newToken();
    expect(isToken(token)).toBe(true);
    const first = await sealToken(token, HASH, key);
    expect(first).toHaveLength(71 * 2);
    expect(await sealToken(token, HASH, key)).not.toBe(first);
    expect(first).not.toContain(Buffer.from(token).toString('hex'));
    expect(await openToken(first, HASH, key)).toBe(token);
  });

  it('does not open with another key, for another invitation, or once altered', async () => {
    const key = await randomKey();
    const sealed = await sealToken(newToken(), HASH, key);
    const altered = sealed.slice(0, -1) + (sealed.endsWith('0') ? '1' : '0');
    expect(await openToken(sealed, HASH, await randomKey())).toBeNull();
    expect(await openToken(sealed, 'cd'.repeat(32), key)).toBeNull();
    expect(await openToken(altered, HASH, key)).toBeNull();
    expect(await openToken('', HASH, key)).toBeNull();
  });

  it('refuses to start with a missing or short key', async () => {
    for (const bad of [undefined, '', 'not base64!', btoa('short')]) {
      await expect(importLinkKey(bad)).rejects.toThrow('INVITATION_TOKEN_KEY');
    }
  });
});
