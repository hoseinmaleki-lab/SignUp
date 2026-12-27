import { Button } from '@astryxdesign/core/Button';
import { TextArea } from '@astryxdesign/core/TextArea';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { MAX_COMMENT_LENGTH } from '../../supabase/functions/_shared/contract.ts';

interface ReplyFormProps {
  title: string;
  explanation: string;
  actionLabel: string;
  isBusy: boolean;
  onSubmit: (message: string) => void;
  onCancel: () => void;
  children?: ReactNode;
}

/** Declining, or asking the organizer for something, with an optional message. */
export function ReplyForm({
  title,
  explanation,
  actionLabel,
  isBusy,
  onSubmit,
  onCancel,
  children,
}: ReplyFormProps) {
  const [message, setMessage] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);

  return (
    <form
      className="grid gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(message);
      }}
    >
      <div>
        <h2 ref={heading} tabIndex={-1} className="text-title">
          {title}
        </h2>
        <p className="mt-2 max-w-[56ch] text-gray">{explanation}</p>
      </div>
      {children}
      <TextArea
        label="Message to the organizer (optional)"
        value={message}
        onChange={setMessage}
        htmlMaxLength={MAX_COMMENT_LENGTH}
        width="100%"
      />
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <Button type="submit" variant="primary" size="lg" label={actionLabel} isLoading={isBusy} />
        <Button variant="ghost" size="lg" label="Go back" isDisabled={isBusy} onClick={onCancel} />
      </div>
    </form>
  );
}
