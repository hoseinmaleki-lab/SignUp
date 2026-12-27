import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { useState } from 'react';
import { emailDraft, invitationUrl } from './emailDraft.ts';
import { useAdmin } from './useAdmin.ts';

interface InvitationDialogProps {
  name: string;
  token: string;
  onClose: () => void;
}

/** One person's link and a draft to send it with. Nothing is sent from here. */
export function InvitationDialog({ name, token, onClose }: InvitationDialogProps) {
  const { dashboard } = useAdmin();
  const [copied, setCopied] = useState<string | null>(null);
  const url = invitationUrl(token);
  const { subject, body } = emailDraft(name, url, dashboard.series, dashboard.slots);

  async function copy(what: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(`${what} copied.`);
    } catch {
      setCopied('Your browser did not allow copying. Select the text and copy it yourself.');
    }
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      width="min(44rem, calc(100vw - 2rem))"
      purpose="info"
      padding={6}
      aria-label={`Invitation for ${name}`}
    >
      <div className="grid gap-6">
        <DialogHeader
          title={`Invitation for ${name}`}
          subtitle="Whoever has this link can act as this person. Send it only to them."
          onOpenChange={onClose}
        />
        <Copyable what="Link" text={url} onCopy={copy} />
        <Copyable what="Subject" text={subject} onCopy={copy} />
        <Copyable what="Message" text={body} onCopy={copy} />
        <p role="status" className="min-h-6 text-gray">
          {copied}
        </p>
      </div>
    </Dialog>
  );
}

interface CopyableProps {
  what: string;
  text: string;
  onCopy: (what: string, text: string) => Promise<void>;
}

function Copyable({ what, text, onCopy }: CopyableProps) {
  return (
    <section className="grid gap-2">
      <div className="flex items-center justify-between gap-4">
        <h3 className="font-bold tracking-normal">{what}</h3>
        <Button label={`Copy ${what.toLowerCase()}`} onClick={() => void onCopy(what, text)} />
      </div>
      <p className="bg-mist p-4 [overflow-wrap:anywhere] whitespace-pre-line select-all">{text}</p>
    </section>
  );
}
