import { serveSpeakerEndpoint } from '../_shared/endpoint.ts';
import { parseText } from '../_shared/validation.ts';

serveSpeakerEndpoint({
  rpc: 'speaker_decline',
  fields: ['comment'],
  args: (body) => {
    const comment = parseText(body.comment);
    return comment === null ? null : { p_comment: comment };
  },
});
