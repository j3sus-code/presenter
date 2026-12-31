import { Copy, Monitor, MonitorSmartphone, Network, X, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { t } from '@shared/i18n';
import type { NetworkRole, NetworkStatus, PageLink } from '@shared/network';
import { Button, IconButton } from '@/components/ui/button';
import { Field, Input, NumberInput } from '@/components/ui/input';
import { Loading, Warning } from '@/components/ui/misc';
import { Switch } from '@/components/ui/toggle';
import { act, api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { ago } from '@/lib/format';
import { once } from '@/lib/once';
import { useData } from '@/stores/data';
import { confirm } from '@/stores/dialogs';
import { network, useNetwork } from '@/stores/network';
import { Block } from './Block';
import { LowerThirdLookEditor } from './LowerThirdLookEditor';

/** clipboard needs focus and a secure page; the old way works without either. */
async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    const box = document.createElement('textarea');
    box.value = text;
    document.body.append(box);
    box.select();
    const ok = document.execCommand('copy');
    box.remove();
    return ok;
  }
}
const roleName = (role: NetworkRole): string => ({ remote: t('Phone remote'), speaker: t('Speaker view'), lowerThird: t('Livestream') })[role];

function Scope({ value, onChange }: { value: boolean; onChange: (thisComputerOnly: boolean) => void }) {
  const option = (only: boolean, Icon: LucideIcon, title: string, note: string, testId: string) => (
    <button type="button" role="radio" aria-checked={value === only} onClick={() => onChange(only)} data-testid={testId} className={cn('flex items-start gap-3 rounded-sm border border-line px-3 py-2 text-left hover:bg-hover', value === only && 'border-ink bg-raised')}>
      <Icon size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden /><span><span className="block">{title}</span><span className="block text-xs text-muted">{note}</span></span>
    </button>
  );
  return <div role="radiogroup" aria-label={t('Who can connect')} className="flex flex-col gap-1.5">{option(false, Network, t('Devices on the church network'), t('Phones and tablets on the same Wi-Fi, after typing the code.'), 'network-scope-all')}{option(true, Monitor, t('This computer only'), t('Enough when OBS runs on this computer.'), 'network-scope-own')}</div>;
}

function PhonePage({ role, note, status }: { role: 'remote' | 'speaker'; note: string; status: NetworkStatus }) {
  const [link, setLink] = useState<PageLink | null>(null);
  const address = status.addresses[0];
  useEffect(() => {
    let current = true;
    void act(api.network.pageLink(role)).then((l) => { if (current && l) setLink(l); });
    return () => { current = false; };
  }, [role, status.code, address]);
  return (
    <div className="flex gap-3" data-testid={`network-${role}`}>
      <div className="size-36 shrink-0 rounded-sm bg-ink p-1.5">{link && <img src={link.qr} alt={t('QR code for: {page}', { page: roleName(role) })} className="size-full [image-rendering:pixelated]" />}</div>
      <div className="min-w-0"><h4 className="font-semibold">{roleName(role)}</h4><p className="text-xs text-muted">{note}</p><p className="mt-2 select-text break-all text-xs" data-testid={`network-${role}-url`}>{link?.url.split('#')[0]}</p></div>
    </div>
  );
}

function Livestream({ other }: { /** This computer's address on the network, if others may connect. */ other: string | undefined }) {
  const [own, setOwn] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const copy = (elsewhere: boolean) => once('lower-third', async () => {
    const link = own ?? (await act(api.network.pageLink('lowerThird')))?.url;
    if (!link) return;
    setOwn(link);
    // The same key works at both addresses; only the name of the computer differs.
    const made = elsewhere && other ? link.replace(/^http:\/\/[^/]+/, other) : link;
    setUrl(made);
    if (await copyText(made)) toast.success(t('Address copied.'));
  });
  return (
    <>
      <ol className="mb-3 list-decimal space-y-1 pl-5 text-muted">
        <li>{t('Copy the address, depending on where OBS runs:')}</li><li>{t('In OBS, add a source of the kind "Browser" and paste the address there.')}</li><li>{t('Set its width to 1920 and its height to 1080, and put it above the camera.')}</li>
      </ol>
      <div className="flex flex-wrap gap-2"><Button onClick={() => void copy(false)} data-testid="network-copy"><Copy size={14} aria-hidden />{t('OBS on this computer')}</Button>{other && <Button onClick={() => void copy(true)} data-testid="network-copy-other"><Copy size={14} aria-hidden />{t('OBS on another computer')}</Button>}</div>
      {url && <Input readOnly aria-label={t('Address for OBS')} className="mt-2 select-text" value={url} onFocus={(e) => e.target.select()} data-testid="network-lower-url" />}
      <p className="mt-2 text-xs text-muted">{t('Treat this address like a key: whoever has it can read the words on air.')}</p>
    </>
  );
}

function Devices({ status }: { status: NetworkStatus }) {
  const removeAll = async () => { if (await confirm({ title: t('Remove all devices?'), body: t('They stop working at once and have to be connected again with a new code.'), confirm: t('Remove all'), danger: true })) await network.removeAll(); };
  if (!status.devices.length) return <p className="leading-7 text-muted">{t('No device has connected yet.')}</p>;
  return (
    <>
      <ul className="border-t border-line">{status.devices.map((d) => (
        <li key={d.id} className="flex items-center gap-3 border-b border-line py-1.5" data-testid="network-device">
          <span className="min-w-0 flex-1"><span className="block truncate">{d.name || roleName(d.role)}</span><span className="block text-xs text-muted">{roleName(d.role)}, {d.online ? t('connected now') : ago(d.lastSeen)}</span></span>
          <IconButton icon={X} label={t('Remove {name}', { name: d.name || roleName(d.role) })} onClick={() => void network.remove(d.id)} data-testid="network-remove" />
        </li>
      ))}</ul>
      {status.devices.length > 1 && <Button variant="danger" className="mt-2" onClick={() => void removeAll()}>{t('Remove all…')}</Button>}
    </>
  );
}

function TurnOn() {
  const own = useData((s) => s.settings.network.thisComputerOnly);
  return (
    <div className="max-w-xl">
      <MonitorSmartphone size={28} className="mb-3 text-muted" aria-hidden />
      <p>{t('Change slides from a phone, show the preacher the words and the timer on a tablet, and put the words into a livestream.')}</p>
      <p className="mt-2 text-muted">{t('Graceland then answers other devices on your network. Nothing goes over the internet.')}</p>
      <div className="my-4"><Scope value={own} onChange={(thisComputerOnly) => void network.set({ thisComputerOnly })} /></div>
      {!own && <ul className="mb-4 list-disc space-y-1 pl-5 text-muted"><li>{t('Use the church\'s own Wi-Fi with a password, not an open guest network: others on it could read along.')}</li><li>{t('Windows may ask whether Graceland may use the network. Choose "Private networks" and allow it.')}</li></ul>}
      <Button size="md" variant="primary" onClick={() => void network.set({ enabled: true })} data-testid="network-on">{t('Turn on')}</Button>
    </div>
  );
}

/** Until a first phone has connected, the likely reasons why none can. */
function CannotConnect() {
  return (
    <div className="max-w-2xl rounded-sm border border-line px-3.5 py-3" data-testid="network-help">
      <h4 className="mb-1.5 font-semibold">{t('The phone cannot open the page?')}</h4>
      <ol className="list-decimal space-y-1.5 pl-5 text-muted">
        <li>{t('Connect the phone to the same Wi-Fi as this computer, and turn off its mobile data.')}</li>
        <li>{t('Do not use a "guest" network: it usually keeps devices apart from each other.')}</li>
        {navigator.userAgent.includes('Windows') && <>
          <li>{t('Windows Firewall may be blocking Graceland. Press the Windows key, type "firewall" and open "Allow an app through Windows Firewall". Click "Change settings", tick Graceland and the "Private" box beside it, then click OK. Windows may ask for an administrator password.')}</li>
          <li>{t('Still nothing? In Windows, open Settings > Network & internet > Wi-Fi, then the properties of the church Wi-Fi, and choose "Private network". Do this only on a network you trust.')}</li>
        </>}
      </ol>
    </div>
  );
}

export function NetworkSettings() {
  const status = useNetwork((s) => s.status);
  const settings = useData((s) => s.settings.network);
  if (!status) return <Loading />;
  if (!settings.enabled) return <TurnOn />;
  const phones = status.running && !settings.thisComputerOnly;
  return (
    <>
      {status.problem && <Warning className="mb-4 max-w-4xl"><p role="alert" data-testid="network-problem">{status.problem}</p></Warning>}
      <Block title={t('Connection')}>
        <Switch label={status.running ? t('On') : t('Starting…')} checked onChange={() => void network.set({ enabled: false })} testId="network-off" />
        <div className="my-2"><Scope value={settings.thisComputerOnly} onChange={(thisComputerOnly) => void network.set({ thisComputerOnly })} /></div>
        <Field label={t('Port')} hint={t('Change it only when another program already uses this number.')} className="w-56">{(id) => <NumberInput id={id} value={settings.port} min={1024} max={65535} onChange={(port) => void network.set({ port })} data-testid="network-port" />}</Field>
      </Block>
      {phones && (
        <Block title={t('Connect a phone or tablet')} hint={t('Point its camera at the picture, or type the address into its browser and then the code.')}>
          {!status.addresses.length ? <p className="leading-7 text-warn">{t('This computer is on no network. Connect it to the church Wi-Fi.')}</p> : (
            <div className="flex flex-col gap-4">
              <div className="flex items-center gap-4"><p className="text-xs text-muted">{t('Code')}</p><p className="select-text text-xl font-semibold tabular-nums tracking-[0.2em]" data-testid="network-code">{status.code}</p><Button onClick={() => void network.newCode()} data-testid="network-new-code">{t('New code')}</Button></div>
              <PhonePage role="remote" status={status} note={t('Next, previous, black and the slide list. Only for people you trust with the screen.')} />
              <PhonePage role="speaker" status={status} note={t('Words, notes, clock and sermon timer for the preacher. It cannot change anything.')} />
              {status.addresses.length > 1 && <p className="select-text text-xs text-muted">{t('If a phone cannot open it, try: {addresses}', { addresses: status.addresses.slice(1).join(', ') })}</p>}
              {!status.devices.some((d) => d.role !== 'lowerThird') && <CannotConnect />}
            </div>
          )}
        </Block>
      )}
      <Block title={t('Devices')}><Devices status={status} /></Block>
      <Block title={t('Words for the livestream')} hint={t('A transparent page with the words at the bottom, for OBS and similar programs.')}><Livestream other={phones ? status.addresses[0] : undefined} /></Block>
      <Block title={t('Look of the words')}><LowerThirdLookEditor /></Block>
    </>
  );
}
