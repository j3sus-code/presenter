import { Hourglass } from 'lucide-react';
import { t } from '@shared/i18n';
import { Button } from '@/components/ui/button';
import { canCountTo, countdownTo } from '@/stores/tools';

/** Offered on the day itself, while the service has not begun. Opens the countdown filled in; the operator still starts it. */
export function CountdownToStart({ start, size }: { start: Date | null; size?: 'sm' | 'md' }) {
  if (!start || !canCountTo(start)) return null;
  return <Button {...(size && { size })} onClick={() => countdownTo(start)} data-testid="countdown-to-start"><Hourglass size={15} aria-hidden />{t('Countdown to the start')}</Button>;
}
