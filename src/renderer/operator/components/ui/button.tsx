import { cva, type VariantProps } from 'class-variance-authority';
import type { LucideIcon } from 'lucide-react';
import type { ComponentProps, MouseEvent } from 'react';
import { cn } from '@/lib/cn';
import { Tip } from './overlay';

const button = cva(
  'inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-sm text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-40 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'border border-line bg-raised text-ink hover:bg-hover',
        /** One per view. */
        primary: 'border border-ink bg-ink text-booth hover:bg-ink/90',
        ghost: 'text-muted hover:bg-hover hover:text-ink aria-pressed:bg-raised aria-pressed:text-ink data-[state=open]:bg-hover data-[state=open]:text-ink',
        danger: 'border border-warn/60 bg-raised text-warn hover:bg-hover',
      },
      size: { sm: 'h-7 px-2.5', md: 'h-8 px-3', icon: 'size-7' },
    },
    defaultVariants: { variant: 'default', size: 'sm' },
  },
);

/** repeat: pressing it quickly several times is meant (add slide, undo). Elsewhere the second click of a double click is ignored. */
export type ButtonProps = ComponentProps<'button'> & VariantProps<typeof button> & { repeat?: boolean };

export function Button({ className, variant, size, type = 'button', repeat, onClick, ...props }: ButtonProps) {
  const click = (e: MouseEvent<HTMLButtonElement>) => { if (!repeat && e.detail > 1) e.preventDefault(); else onClick?.(e); };
  return <button type={type} className={cn(button({ variant, size }), className)} onClick={click} {...props} />;
}

export function IconButton({ icon: Icon, label, hint, side, variant = 'ghost', size = 'icon', iconSize = 16, ...props }: Omit<ButtonProps, 'children'> & { icon: LucideIcon; label: string; hint?: string; side?: 'top' | 'bottom' | 'left' | 'right'; iconSize?: number }) {
  return (
    <Tip label={label} hint={hint} side={side}>
      <Button variant={variant} size={size} aria-label={label} {...props}><Icon size={iconSize} aria-hidden /></Button>
    </Tip>
  );
}

/** Pointer clicks must not move focus here, or Space would press this button again instead of advancing. */
export const keepFocus = { onMouseDown: (e: { preventDefault(): void }) => e.preventDefault() };
