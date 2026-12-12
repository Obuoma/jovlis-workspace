/** Application launcher: icons, categories, search, recent, favourites, programme apps and quick shortcuts. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Hammer, Lock, Star } from 'lucide-react';
import { useWorkplace } from './context';
import { catalogFor, allApps, appRouteKey, type CatalogApp } from './catalog';
import { cx } from './kit';
import { PROGRAMMES, programme as progOf, type ProgrammeCode } from '../prototype/registry';
import type { Rec } from './store';

interface Prefs { favourites: string[]; recent: string[] }
/** Favourites and recently opened apps are saved in the student's workspace, so they follow them between devices. */
export function usePrefs() {
  const ws = useWorkplace();
  const rec = ws.list<Prefs>('prefs')[0] as Rec<Prefs> | undefined;
  const prefs: Prefs = { favourites: rec?.data.favourites ?? ['mail', 'calendar', 'documents', 'drive'], recent: rec?.data.recent ?? [] };
  const update = (p: Partial<Prefs>) => ws.save([rec ? ws.patch(rec, { ...prefs, ...p }) : ws.draft('workplace', 'prefs', { ...prefs, ...p })]);
  return { prefs, update };
}

export function AppIcon({ app, size = 44 }: { app: CatalogApp; size?: number }) {
  const I = app.icon;
  return (
    <span aria-hidden className="grid shrink-0 place-items-center rounded-xl text-white shadow-card" style={{ width: size, height: size, background: `linear-gradient(135deg, ${app.colour}, color-mix(in srgb, ${app.colour} 65%, #081426))` }}>
      <I size={size * 0.48} />
    </span>
  );
}

export function Launcher({ code, isAdmin, level, adminView, go }: { code: ProgrammeCode; isAdmin: boolean; level: number; adminView: boolean; go: (to: string) => void }) {
  const ws = useWorkplace();
  const { prefs, update } = usePrefs();
  const [q, setQ] = useState('');
  const [devView, setDevView] = useState(false);
  const [tab, setTab] = useState<'all' | 'favourites' | 'recent'>('all');
  const searchRef = useRef<HTMLInputElement>(null);
  const showAll = isAdmin && devView;
  const base = showAll ? allApps() : catalogFor(code);
  // Students see only applications that are built, inside their level, and allowed by the server.
  const visible = base.filter((a) => showAll || adminView || (a.implemented && a.level <= level && ws.allowed(appRouteKey(a.route ?? '') as never)));
  const ql = q.trim().toLowerCase();
  const list = visible.filter((a) => !ql || `${a.name} ${a.summary} ${a.category}`.toLowerCase().includes(ql))
    .filter((a) => tab === 'all' || (tab === 'favourites' ? prefs.favourites.includes(key(a)) : prefs.recent.includes(key(a))));
  const groups = useMemo(() => {
    const m = new Map<string, CatalogApp[]>();
    for (const a of list) { const g = showAll ? progOf(a.programme as ProgrammeCode).name : a.programme === 'shared' ? a.category : `${progOf(code).workspace}`; m.set(g, [...(m.get(g) ?? []), a]); }
    return [...m.entries()];
  }, [list, showAll, code]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const launch = (a: CatalogApp) => { if (!a.route) return; void update({ recent: [key(a), ...prefs.recent.filter((x) => x !== key(a))].slice(0, 8) }); go(a.route); };
  const favs = visible.filter((a) => a.implemented && prefs.favourites.includes(key(a)));
  const recents = prefs.recent.map((k) => visible.find((a) => key(a) === k)).filter((a): a is CatalogApp => !!a && a.implemented).slice(0, 6);
  return (
    <div className="mx-auto max-w-6xl">
      <header className="mb-5 flex flex-wrap items-end gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 text-[12px] font-semibold uppercase tracking-[0.12em]" style={{ color: 'var(--ws)' }}>{progOf(code).workspace}</div>
          <h2 className="font-display text-[26px] font-semibold tracking-tight">Applications</h2>
          <p className="mt-1 text-[14px] text-text-2">{adminView ? 'Administrator Preview: every application, with build status.' : 'The applications available to you at your level. Press Ctrl/⌘ K to search.'}</p>
        </div>
        {isAdmin && <label className="inline-flex items-center gap-2 rounded-md border border-line bg-surface px-3 py-1.5 text-[13px]"><input type="checkbox" checked={devView} onChange={(e) => setDevView(e.target.checked)} />Development view: all 57 applications, all programmes</label>}
      </header>
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <label className="relative block w-full max-w-md"><span className="sr-only">Search applications</span>
          <input ref={searchRef} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search applications (Ctrl/⌘ K)" className="h-10 w-full rounded-lg border border-line bg-surface px-3 text-[14px] outline-none focus:border-brand" /></label>
        <div role="tablist" aria-label="Application lists" className="flex rounded-md border border-line p-0.5">
          {(['all', 'favourites', 'recent'] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={cx('rounded px-3 py-1 text-[13px] capitalize', tab === t ? 'bg-text font-semibold text-bg' : 'text-text-2')}>{t}</button>)}
        </div>
      </div>
      {tab === 'all' && !ql && (favs.length > 0 || recents.length > 0) && (
        <div className="mb-6 grid gap-4 md:grid-cols-2">
          <QuickRow title="Favourites" icon={Star} apps={favs} onOpen={launch} empty="Star an application to pin it here." />
          <QuickRow title="Recently opened" icon={Clock} apps={recents} onOpen={launch} empty="Applications you open appear here." />
        </div>
      )}
      {groups.length === 0 && <p className="rounded-lg border border-line bg-surface p-6 text-[14px] text-text-2">{ql ? 'No application matches your search.' : tab === 'favourites' ? 'No favourites yet.' : tab === 'recent' ? 'Nothing opened yet.' : 'No applications are available at your level yet.'}</p>}
      {groups.map(([g, apps]) => (
        <section key={g} className="mb-6" aria-label={g}>
          <h3 className="mb-2 text-[12px] font-semibold uppercase tracking-[0.1em] text-text-2">{g}</h3>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {apps.map((a) => {
              const fav = prefs.favourites.includes(key(a));
              const locked = !adminView && !showAll && a.level > level;
              return (
                <li key={a.id} className={cx('group relative flex gap-3 rounded-xl border border-line bg-surface p-3.5 transition-shadow hover:shadow-pop', !a.implemented && 'opacity-80')}>
                  <button disabled={!a.implemented || locked} onClick={() => launch(a)} className="flex min-w-0 flex-1 gap-3 text-left disabled:cursor-not-allowed" aria-label={a.implemented ? `Open ${a.name}` : `${a.name} (not built yet)`}>
                    <AppIcon app={a} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[14px] font-semibold">{a.name.replace('JOVLIS ', '')}</span>
                      <span className="line-clamp-2 block text-[12.5px] text-text-2">{a.summary}</span>
                      <span className="mt-1.5 flex flex-wrap gap-1">
                        {a.implemented ? <span className="rounded-full border border-[color-mix(in_srgb,var(--brand-green)_60%,transparent)] px-1.5 text-[10.5px] text-green-text">Working</span>
                          : <span className="inline-flex items-center gap-0.5 rounded-full border border-dashed border-line px-1.5 text-[10.5px] text-muted"><Hammer size={10} aria-hidden />Not built yet</span>}
                        {(adminView || showAll) && <span className="rounded-full border border-line px-1.5 text-[10.5px] text-text-2">Level {a.level}+</span>}
                        {locked && <span className="inline-flex items-center gap-0.5 text-[10.5px] text-text-2"><Lock size={10} aria-hidden />Level {a.level}</span>}
                      </span>
                    </span>
                  </button>
                  {a.implemented && <button onClick={() => void update({ favourites: fav ? prefs.favourites.filter((x) => x !== key(a)) : [...prefs.favourites, key(a)] })} aria-pressed={fav} aria-label={fav ? `Remove ${a.name} from favourites` : `Add ${a.name} to favourites`} className="self-start rounded p-1 text-text-2 hover:bg-hover">
                    <Star size={15} aria-hidden className={fav ? 'fill-[var(--gold)] text-[var(--gold)]' : ''} /></button>}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {isAdmin && !showAll && <p className="text-[12.5px] text-text-2">Programme workspaces: {PROGRAMMES.map((p) => p.workspace).join(' · ')}. Unbuilt applications are only shown to administrators.</p>}
    </div>
  );
}
const key = (a: CatalogApp) => (a.route ? appRouteKey(a.route) : a.id);

function QuickRow({ title, icon: I, apps, onOpen, empty }: { title: string; icon: typeof Star; apps: CatalogApp[]; onOpen: (a: CatalogApp) => void; empty: string }) {
  return (
    <section className="rounded-xl border border-line bg-surface p-3.5" aria-label={title}>
      <h3 className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold"><I size={14} aria-hidden />{title}</h3>
      {apps.length === 0 ? <p className="text-[12.5px] text-text-2">{empty}</p> : (
        <ul className="flex flex-wrap gap-3">{apps.map((a) => <li key={a.id}><button onClick={() => onOpen(a)} className="flex w-16 flex-col items-center gap-1 rounded-lg p-1 text-center hover:bg-hover"><AppIcon app={a} size={40} /><span className="w-full truncate text-[11.5px]">{a.name.replace('JOVLIS ', '')}</span></button></li>)}</ul>
      )}
    </section>
  );
}
