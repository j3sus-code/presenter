import { CalendarDays, FileInput, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { uid, type Service } from '@shared/model';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Empty, Loading, LoadError, useResizable } from '@/components/ui/misc';
import { Dialog } from '@/components/ui/overlay';
import { Segmented } from '@/components/ui/toggle';
import { act, api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { commands } from '@/lib/commands';
import { parseDate, plural, shortDate } from '@/lib/format';
import { once } from '@/lib/once';
import { useQuery } from '@/lib/query';
import { serviceDoc } from '@/stores/documents';
import { go, useNav } from '@/stores/nav';
import { ServiceEditor } from './ServiceEditor';

/** The coming Sunday, the usual answer to "when?". */
function comingSunday(): string {
  const d = new Date();
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function NewService({ templates, onClose }: { templates: Service[]; onClose: () => void }) {
  const [name, setName] = useState('Sunday service');
  const [date, setDate] = useState(comingSunday);
  const [time, setTime] = useState('10:00');
  const [template, setTemplate] = useState(templates[0]?.id ?? '');
  const when = date ? (time ? `${date}T${time}` : date) : null;
  const create = () => once('service', async () => {
    const now = new Date().toISOString();
    const base = template ? await act(api.services.duplicate(template, { asTemplate: false, name: name.trim() })) : { id: uid(), name: name.trim(), date: null, isTemplate: false, notes: '', items: [], createdAt: now, updatedAt: now };
    const saved = base && (await act(api.services.save({ ...base, date: when })));
    if (saved) { onClose(); await go('services', saved.id); }
  });
  return (
    <Dialog open onClose={onClose} title="New service" width={440} footer={<><Button size="md" onClick={onClose}>Cancel</Button><Button size="md" variant="primary" type="submit" form="new-service" disabled={!name.trim()} data-testid="new-service-create">Create service</Button></>}>
      <form id="new-service" className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create(); }}>
        <Field label="Name">{(id) => <Input id={id} autoFocus value={name} maxLength={200} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} data-testid="new-service-name" />}</Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Date">{(id) => <Input id={id} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}</Field>
          <Field label="Start time">{(id) => <Input id={id} type="time" value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
        </div>
        <Field label="Start from">{(id) => <Select id={id} value={template} onChange={setTemplate} options={[['', 'An empty service'], ...templates.map((t) => [t.id, t.name] as const)]} />}</Field>
      </form>
    </Dialog>
  );
}

export function ServicesPage() {
  const id = useNav((s) => s.ids.services);
  const intent = useNav((s) => s.intent);
  const list = useQuery('all', ['services'], () => api.services.list());
  const doc = serviceDoc.use((s) => s.doc);
  const [tab, setTab] = useState<'services' | 'templates'>('services');
  const [missing, setMissing] = useState(false);
  const { width, handle } = useResizable('services', 250, 200, 360, 'right');
  useEffect(() => {
    if (!id || serviceDoc.get()?.id === id) return;
    let current = true;
    void serviceDoc.flush().then(() => api.services.get(id)).then((s) => { if (current) { serviceDoc.open(s); setMissing(false); setTab(s.isTemplate ? 'templates' : 'services'); } }, () => { if (current) setMissing(true); });
    return () => { current = false; };
  }, [id]);
  const all = list.data ?? [];
  const shown = all.filter((s) => s.isTemplate === (tab === 'templates')).sort((a, b) => (b.date ? parseDate(b.date).getTime() : Infinity) - (a.date ? parseDate(a.date).getTime() : Infinity) || a.name.localeCompare(b.name));
  const open = doc && doc.id === id ? doc : null;
  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex shrink-0 flex-col" style={{ width }} aria-label="Services">
        <div className="flex h-13 shrink-0 items-center gap-2 border-b border-line px-4"><h1 className="mr-auto truncate text-lg font-semibold">Services</h1>
          <Button size="icon" variant="ghost" aria-label="Import a service" title="Import a service" onClick={commands.importService.run}><FileInput size={16} /></Button>
          <Button onClick={() => useNav.setState({ intent: 'new' })} data-testid="service-new"><Plus size={15} aria-hidden />New</Button>
        </div>
        <div className="p-3 pb-2"><Segmented stretch label="Show" value={tab} onChange={setTab} options={[{ value: 'services', label: 'Services' }, { value: 'templates', label: 'Templates' }]} /></div>
        {list.error ? <LoadError message={list.error} onRetry={list.reload} /> : !list.data ? <Loading /> : (
          <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {shown.map((s) => (
              <li key={s.id}><button type="button" data-testid="service-row" aria-current={s.id === id ? 'true' : undefined} onClick={() => void go('services', s.id)} className={cn('w-full rounded-sm px-2 py-1.5 text-left hover:bg-hover', s.id === id && 'bg-raised')}>
                <span className="block truncate font-medium">{s.id === doc?.id ? doc.name : s.name}</span><span className="block truncate text-xs text-muted">{s.isTemplate ? 'Template' : s.date ? shortDate(s.date) : 'No date'}, {plural(s.items.length, 'item')}</span>
              </button></li>
            ))}
            {!shown.length && <li className="px-2 py-6 text-muted">{tab === 'templates' ? 'No templates yet. Open a service and choose "Save as template" to reuse its order.' : 'No services yet.'}</li>}
          </ul>
        )}
      </aside>
      {handle}
      <section className="flex min-w-0 flex-1 flex-col" aria-label="Service plan">
        {open ? <ServiceEditor key={open.id} service={open} />
          : id && !missing ? <Loading />
            : <Empty title={missing ? 'This service no longer exists' : 'Choose a service, or plan a new one'} body="A service holds everything in order: songs, readings, slides, video and announcements."><Button variant="primary" onClick={() => useNav.setState({ intent: 'new' })}><CalendarDays size={15} aria-hidden />New service</Button></Empty>}
      </section>
      {intent === 'new' && list.data && <NewService templates={all.filter((s) => s.isTemplate)} onClose={() => useNav.setState({ intent: null })} />}
    </div>
  );
}
