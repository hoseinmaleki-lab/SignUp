import { describe, expect, it } from 'vitest';
import {
  isErrorCode,
  isToken,
  MAX_COMMENT_LENGTH,
} from '../../supabase/functions/_shared/contract.ts';
import { parseSlotId, parseText } from '../../supabase/functions/_shared/validation.ts';

describe('request validation', () => {
  it('accepts only 43 base64url characters as a token', () => {
    expect(isToken('a'.repeat(43))).toBe(true);
    for (const bad of ['', 'a'.repeat(42), 'a'.repeat(44), `${'a'.repeat(42)}=`, null, 43]) {
      expect(isToken(bad)).toBe(false);
    }
  });

  it('does not mistake inherited object keys for error codes', () => {
    expect(isErrorCode('slot_taken')).toBe(true);
    expect(isErrorCode('toString')).toBe(false);
  });

  it('accepts only a uuid as a slot id', () => {
    const id = crypto.randomUUID();
    expect(parseSlotId(id)).toBe(id);
    expect(parseSlotId(`${id}'`)).toBeNull();
    expect(parseSlotId(undefined)).toBeNull();
  });

  it('treats a message as optional, trims it and limits its length', () => {
    expect(parseText(undefined)).toBe('');
    expect(parseText('  Hello ')).toBe('Hello');
    expect(parseText('a'.repeat(MAX_COMMENT_LENGTH + 1))).toBeNull();
    expect(parseText(5)).toBeNull();
  });
});
