import { Button } from '@astryxdesign/core/Button';
import { type ReactNode, useEffect, useRef } from 'react';
import { useAdmin } from './useAdmin.ts';

interface SectionHeadProps {
  title: string;
  note?: ReactNode;
  children?: ReactNode;
}

export function SectionHead({ title, note, children }: SectionHeadProps) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 pb-6">
      <div>
        <h2 className="text-title">{title}</h2>
        {note && <p className="mt-1 max-w-[64ch] text-gray">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap gap-3">{children}</div>}
    </div>
  );
}

interface InlineFormProps {
  title: string;
  note?: ReactNode;
  actionLabel: string;
  isReady?: boolean;
  onSubmit: () => void;
  onCancel: () => void;
  children: ReactNode;
}

/** A small form that opens in place, next to what it changes. */
export function InlineForm({
  title,
  note,
  actionLabel,
  isReady = true,
  onSubmit,
  onCancel,
  children,
}: InlineFormProps) {
  const { busy } = useAdmin();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <form
      className="grid gap-5 bg-mist p-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (isReady) onSubmit();
      }}
    >
      <div>
        <h3 ref={heading} tabIndex={-1} className="font-bold tracking-normal">
          {title}
        </h3>
        {note && <p className="mt-1 max-w-[64ch] text-gray">{note}</p>}
      </div>
      {children}
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <Button
          type="submit"
          variant="primary"
          label={actionLabel}
          isLoading={busy}
          isDisabled={!isReady}
        />
        <Button variant="ghost" label="Go back" isDisabled={busy} onClick={onCancel} />
      </div>
    </form>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="border-y border-line py-6 text-gray">{children}</p>;
}
