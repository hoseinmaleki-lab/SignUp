import { serveSpeakerEndpoint } from '../_shared/endpoint.ts';
import { parseSlotId, parseText } from '../_shared/validation.ts';

serveSpeakerEndpoint({
  rpc: 'speaker_request_change',
  fields: ['type', 'message', 'preferred_slot_id'],
  args: ({ type, message, preferred_slot_id }) => {
    const text = parseText(message);
    const slotId = preferred_slot_id == null ? undefined : parseSlotId(preferred_slot_id);
    if ((type !== 'change' && type !== 'decline') || text === null || slotId === null) return null;
    return { p_type: type, p_message: text, p_preferred_slot_id: slotId ?? null };
  },
});
