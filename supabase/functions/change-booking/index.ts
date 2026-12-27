import { serveSpeakerEndpoint } from '../_shared/endpoint.ts';
import { parseSlotId } from '../_shared/validation.ts';

serveSpeakerEndpoint({
  rpc: 'speaker_change_booking',
  fields: ['slot_id'],
  args: (body) => {
    const slotId = parseSlotId(body.slot_id);
    return slotId === null ? null : { p_slot_id: slotId };
  },
});
