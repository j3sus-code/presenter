import { Smartphone } from 'lucide-react';
import { t } from '@shared/i18n';
import { useNetwork } from '@/stores/network';

/** Calm sign in the top bar while the server runs. */
export function NetworkSign({ onOpen }: { onOpen: () => void }) {
  const status = useNetwork((s) => s.status);
  if (!status?.running) return null;
  const n = status.devices.filter((d) => d.online).length;
  const label = n ? t('Phones and livestream: {n} connected', { n }) : t('Phones and livestream: on, nobody connected');
  return <button type="button" onClick={onOpen} aria-label={label} title={label} data-testid="network-sign" className="no-drag ml-auto flex h-7 items-center gap-1.5 rounded-sm px-2 text-xs text-muted hover:bg-hover hover:text-ink"><Smartphone size={14} aria-hidden /><span className="tabular-nums">{n}</span></button>;
}
