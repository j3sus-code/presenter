import { t } from '@shared/i18n';
import { X } from 'lucide-react';
import { AlertDialog as RAlert, Dialog as RDialog, Popover as RPopover, Tooltip as RTooltip } from 'radix-ui';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { currentOpener, returnFocus } from '@/lib/focus';
import { isShowing, useLive } from '@/stores/live';

export const TipProvider = RTooltip.Provider;
export function Tip({ label, hint, side = 'bottom', children }: { label: string; hint?: string; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactNode }) {
  return (
    <RTooltip.Root>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content side={side} sideOffset={6} collisionPadding={8} className="z-60 max-w-64 rounded-sm border border-line bg-raised px-2 py-1 text-xs text-ink">
          {label}{hint && <span className="ml-2 text-muted">{hint}</span>}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

const shade = 'fixed inset-0 z-50 bg-black/60';
const surface = 'fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100vh-64px)] w-[calc(100vw-48px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-md border border-line bg-panel text-ink';

/** Dialogs here are created when they open, so the control in use at that moment is the one to go back to. */
function useReturnFocus() {
  const [opener] = useState(currentOpener);
  return (e: Event) => { e.preventDefault(); returnFocus(opener); };
}

export function Dialog({ open, onClose, title, description, width = 480, children, footer, testId, beside }: {
  open: boolean; onClose: () => void; title: string; description?: string; width?: number; children: ReactNode; footer?: ReactNode; testId?: string;
  /** While something is on air this leaves the live bar and the clicker working instead of taking over the window. */ beside?: boolean;
}) {
  const back = useReturnFocus();
  // Settled when it opens: changing it later would throw away what has been typed.
  const [apart] = useState(() => !!beside && isShowing(useLive.getState().state));
  return (
    <RDialog.Root modal={!apart} open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <RDialog.Portal>
        {!apart && <RDialog.Overlay className={shade} />}
        <RDialog.Content onCloseAutoFocus={back} {...(apart && { 'data-side-panel': true, onInteractOutside: (e: Event) => e.preventDefault() })} className={cn(surface, apart && 'top-[calc(50%-58px)] max-h-[calc(100vh-180px)]')} style={{ maxWidth: width }} data-testid={testId} {...(description ? {} : { 'aria-describedby': undefined })}>
          <header className="flex items-start gap-3 px-5 pb-3 pt-4">
            <div className="min-w-0 flex-1">
              <RDialog.Title className="text-md font-semibold">{title}</RDialog.Title>
              {description && <RDialog.Description className="mt-1 text-muted">{description}</RDialog.Description>}
            </div>
            <RDialog.Close aria-label={t('Close')} className="-mr-1.5 grid size-7 place-items-center rounded-sm text-muted hover:bg-hover hover:text-ink"><X size={16} /></RDialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
          {footer && <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

export function AlertFrame({ open, onCancel, title, body, children }: { open: boolean; onCancel: () => void; title: string; body: ReactNode; children: ReactNode }) {
  const back = useReturnFocus();
  return (
    <RAlert.Root open={open} onOpenChange={(o) => { if (!o) onCancel(); }}>
      <RAlert.Portal>
        <RAlert.Overlay className={shade} />
        <RAlert.Content onCloseAutoFocus={back} className={cn(surface, 'p-5')} style={{ maxWidth: 440 }} data-testid="confirm-dialog">
          <RAlert.Title className="text-md font-semibold">{title}</RAlert.Title>
          <RAlert.Description asChild><div className="mt-2 overflow-y-auto whitespace-pre-line text-muted">{body}</div></RAlert.Description>
          <div className="mt-5 flex justify-end gap-2">{children}</div>
        </RAlert.Content>
      </RAlert.Portal>
    </RAlert.Root>
  );
}
export const AlertCancel = RAlert.Cancel;
export const AlertAction = RAlert.Action;

export const Popover = RPopover.Root;
export const PopoverTrigger = RPopover.Trigger;
export const PopoverClose = RPopover.Close;
export function PopoverContent({ className, ...props }: ComponentProps<typeof RPopover.Content>) {
  return <RPopover.Portal><RPopover.Content sideOffset={6} collisionPadding={8} className={cn('z-50 rounded-md border border-line bg-panel p-3 text-ink', className)} {...props} /></RPopover.Portal>;
}
