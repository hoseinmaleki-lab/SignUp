import { MAX_COMMENT_LENGTH } from './contract.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Returns null when the slot id is missing or malformed. */
export function parseSlotId(value: unknown): string | null {
  return typeof value === 'string' && UUID.test(value) ? value : null;
}

/** Returns null when the text is invalid. It is optional, so an absent one is ''. */
export function parseText(value: unknown): string | null {
  const text = value ?? '';
  return typeof text === 'string' && text.length <= MAX_COMMENT_LENGTH ? text.trim() : null;
}
