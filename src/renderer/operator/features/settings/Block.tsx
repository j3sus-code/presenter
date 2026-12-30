import type { ReactNode } from 'react';

export const Block = ({ title, hint, children, action }: { title: string; hint?: string; children: ReactNode; action?: ReactNode }) => (
  <section className="grid max-w-4xl grid-cols-[minmax(0,260px)_minmax(0,1fr)] gap-x-10 border-b border-line py-4 first:pt-0 last:border-b-0"><div><h3 className="font-semibold leading-7">{title}</h3>{hint && <p className="text-xs text-muted">{hint}</p>}{action}</div><div className="max-w-lg min-w-0">{children}</div></section>
);
