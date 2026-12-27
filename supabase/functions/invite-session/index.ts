import { clientHash, serveSpeakerEndpoint } from '../_shared/endpoint.ts';

serveSpeakerEndpoint({
  rpc: 'speaker_session',
  fields: [],
  args: async (_body, request) => ({ p_client_hash: await clientHash(request) }),
});
