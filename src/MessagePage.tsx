import type { ReactNode } from 'react';

interface MessagePageProps {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}

/** A page with one thing to say: no link, a link that does not work, or a failed load. */
export function MessagePage({ title, children, action }: MessagePageProps) {
  return (
    <main className="grid min-h-dvh content-end bg-scarlet px-6 py-12 text-on-scarlet sm:px-12 lg:px-16 lg:py-16">
      <title>{title}</title>
      <h1 className="max-w-[14ch] text-head lg:text-[4.5rem]">{title}</h1>
      <p className="mt-6 max-w-[46ch]">{children}</p>
      {action && <div className="mt-8">{action}</div>}
    </main>
  );
}
