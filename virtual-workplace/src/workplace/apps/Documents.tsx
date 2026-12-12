/** JOVLIS Documents: rich-text editor, templates, tables, autosave, version history; files live in Drive. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Bold, Copy, Download, FilePlus2, FileText, Heading1, Heading2, History, Italic, List, ListOrdered, Pilcrow, Redo2, Strikethrough, Table, Underline, Undo2, Eye, Star } from 'lucide-react';
import { Button } from '../../design-system/components/ui';
import { useWorkplace } from '../context';
import { AppFrame, Empty, ErrorBar, IconBtn, Modal, RailItem, RailLabel, SaveState, Search, Select, Toolbar, download, cx } from '../kit';
import { displayName, fmtWhen, htmlToText, type Doc, type Folder } from '../model';
import { openApp, useFocus } from '../nav';
import type { Rec, WorkplaceStore } from '../store';

export const TEMPLATES: { key: string; name: string; html: string }[] = [
  { key: 'blank', name: 'Blank document', html: '<p></p>' },
  { key: 'agenda', name: 'Meeting agenda', html: '<h1>Meeting agenda</h1><p><strong>Date:</strong> <br><strong>Time:</strong> <br><strong>Location:</strong> </p><h2>Attendees</h2><ul><li></li></ul><h2>Objectives</h2><p></p><h2>Agenda items</h2><table><tbody><tr><th>Item</th><th>Lead</th><th>Time</th></tr><tr><td></td><td></td><td></td></tr><tr><td></td><td></td><td></td></tr></tbody></table><h2>Actions</h2><ul><li></li></ul>' },
  { key: 'minutes', name: 'Meeting minutes', html: '<h1>Minutes</h1><p><strong>Meeting:</strong> <br><strong>Date:</strong> <br><strong>Present:</strong> </p><h2>Decisions</h2><ol><li></li></ol><h2>Actions</h2><table><tbody><tr><th>Action</th><th>Owner</th><th>Due</th></tr><tr><td></td><td></td><td></td></tr></tbody></table>' },
  { key: 'report', name: 'Report', html: '<h1>Report title</h1><p><em>Prepared for: </em></p><h2>Summary</h2><p></p><h2>Findings</h2><p></p><h2>Recommendations</h2><ol><li></li></ol>' },
  { key: 'sop', name: 'Standard operating procedure', html: '<h1>SOP: </h1><h2>Purpose</h2><p></p><h2>Scope</h2><p></p><h2>Responsibilities</h2><ul><li></li></ul><h2>Procedure</h2><ol><li></li></ol><h2>Review</h2><p>Owner, review date.</p>' },
  { key: 'letter', name: 'Business letter', html: '<p>Kestrel &amp; Vine Holdings<br>Victoria Island, Lagos</p><p>[Date]</p><p>Dear [Name],</p><p></p><p>Yours sincerely,</p><p>[Name]<br>Executive Assistant to the Managing Director</p>' },
];

/** Removes anything that could run script from pasted or stored HTML before it enters the editor. */
export function sanitize(html: string): string {
  if (typeof DOMParser === 'undefined') return html.replace(/<script[\s\S]*?<\/script>/gi, '');
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const allowed = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'TABLE', 'TBODY', 'THEAD', 'TR', 'TD', 'TH', 'BLOCKQUOTE', 'DIV', 'SPAN', 'A']);
  const walk = (el: Element) => {
    for (const c of [...el.children]) {
      if (!allowed.has(c.tagName)) { c.replaceWith(...[...c.childNodes]); continue; }
      for (const a of [...c.attributes]) if (!(c.tagName === 'A' && a.name === 'href' && /^https?:/i.test(a.value))) c.removeAttribute(a.name);
      walk(c);
    }
  };
  const root = doc.body.firstElementChild!; walk(root);
  return root.innerHTML;
}

export async function newDocument(ws: WorkplaceStore, opts: { template?: string; title?: string; folder_id?: string | null; html?: string }) {
  const t = TEMPLATES.find((x) => x.key === (opts.template ?? 'blank')) ?? TEMPLATES[0];
  const html = opts.html ?? t.html;
  const d = ws.draft<Doc>('documents', 'doc', { title: opts.title ?? (t.key === 'blank' ? 'Untitled document' : t.name), html, text: htmlToText(html), folder_id: opts.folder_id ?? null, template: t.key, versions: [], permission: 'owner' });
  const ok = await ws.save([d], [{ app: 'documents', type: 'documents.created', record_id: d.id, summary: `Document "${d.data.title}" created`, payload: { template: t.key } }]);
  return ok ? d.id : null;
}

export function DocumentsApp() {
  const ws = useWorkplace();
  const focus = useFocus('documents');
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(false);
  useEffect(() => { if (focus) setOpenId(focus); }, [focus]);
  const docs = ws.list<Doc>('doc', (d) => !(d.data as { trashed?: boolean }).trashed).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const mine = docs.filter((d) => !d.data.shared_by);
  const shared = docs.filter((d) => d.data.shared_by);
  const current = openId ? (ws.get(openId) as Rec<Doc> | undefined) : undefined;
  const filtered = (l: Rec<Doc>[]) => l.filter((d) => `${d.data.title} ${d.data.text}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <AppFrame label="JOVLIS Documents" rail={
      <div className="p-3">
        <Button variant="primary" icon={FilePlus2} className="w-full" onClick={() => setPick(true)}>New document</Button>
        <div className="mt-3"><Search value={q} onChange={setQ} placeholder="Search documents" /></div>
        <RailLabel>My documents</RailLabel>
        <div className="space-y-0.5">{filtered(mine).map((d) => <RailItem key={d.id} icon={FileText} label={d.data.title} active={openId === d.id} onClick={() => setOpenId(d.id)} />)}</div>
        <RailLabel>Shared with me</RailLabel>
        <div className="space-y-0.5">{filtered(shared).length === 0 ? <p className="px-2.5 text-[12px] text-text-2">Nothing shared yet.</p> : filtered(shared).map((d) => <RailItem key={d.id} icon={Eye} label={d.data.title} active={openId === d.id} onClick={() => setOpenId(d.id)} />)}</div>
      </div>
    }>
      <ErrorBar />
      {current ? <Editor key={current.id} rec={current} /> : (
        <div className="scroll-thin flex-1 overflow-y-auto p-6">
          <h2 className="mb-1 font-display text-[20px] font-semibold">Start a document</h2>
          <p className="mb-4 text-[13.5px] text-text-2">Documents save automatically to your workspace and appear in Drive.</p>
          <ul className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">{TEMPLATES.map((t) => (
            <li key={t.key}><button onClick={async () => { const id = await newDocument(ws, { template: t.key }); if (id) setOpenId(id); }} className="group w-full text-left">
              <div className="aspect-[3/4] overflow-hidden rounded-lg border border-line bg-white p-3 text-[6px] leading-tight text-slate-700 shadow-card group-hover:border-brand [&_h1]:text-[9px] [&_h1]:font-bold [&_h2]:mt-1 [&_h2]:font-semibold [&_table]:w-full [&_td]:border [&_th]:border" dangerouslySetInnerHTML={{ __html: t.html }} />
              <div className="mt-1.5 text-[13px] font-medium">{t.name}</div>
            </button></li>))}
          </ul>
          <h2 className="mb-2 mt-8 font-display text-[16px] font-semibold">Recent</h2>
          {docs.length === 0 ? <Empty icon={FileText} title="No documents yet" body="Pick a template above to create your first document." /> : (
            <ul className="divide-y divide-line rounded-lg border border-line bg-surface">{docs.slice(0, 10).map((d) => (
              <li key={d.id}><button onClick={() => setOpenId(d.id)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-hover"><FileText size={16} aria-hidden className="text-brand-text" /><span className="flex-1 truncate text-[13.5px]">{d.data.title}</span>{d.data.shared_by && <span className="text-[12px] text-text-2">Shared by {displayName(d.data.shared_by)}</span>}<span className="text-[12px] text-text-2">{fmtWhen(d.updated_at)}</span></button></li>))}
            </ul>
          )}
        </div>
      )}
      {pick && <Modal title="New document" onClose={() => setPick(false)}><ul className="grid grid-cols-2 gap-2">{TEMPLATES.map((t) => <li key={t.key}><Button className="w-full justify-start" icon={FileText} onClick={async () => { const id = await newDocument(ws, { template: t.key }); setPick(false); if (id) setOpenId(id); }}>{t.name}</Button></li>)}</ul></Modal>}
    </AppFrame>
  );
}

const exec = (cmd: string, arg?: string) => document.execCommand(cmd, false, arg);

function Editor({ rec }: { rec: Rec<Doc> }) {
  const ws = useWorkplace();
  const ref = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState(rec.data.title);
  const [dirty, setDirty] = useState(false);
  const [history, setHistory] = useState(false);
  const readOnly = rec.data.permission === 'view';
  const folders = ws.list<Folder>('folder');
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const lastVersionAt = useRef(0);

  useEffect(() => { if (ref.current) ref.current.innerHTML = sanitize(rec.data.html); }, [rec.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void ws.save([ws.patch(rec, { opened_at: new Date().toISOString() })]); }, [rec.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const persist = useCallback(async (label?: string) => {
    const cur = ws.get(rec.id) as Rec<Doc> | undefined;
    if (!cur || !ref.current) return;
    const html = sanitize(ref.current.innerHTML);
    const now = Date.now();
    // A version is kept when asked for, and automatically at most every 10 minutes of editing.
    const snap = label || now - lastVersionAt.current > 10 * 60000;
    if (snap) lastVersionAt.current = now;
    const versions = snap ? [{ at: new Date().toISOString(), html: cur.data.html, label: label ?? 'Autosaved version' }, ...cur.data.versions].slice(0, 20) : cur.data.versions;
    const ok = await ws.save([ws.patch(cur, { title: title.trim() || 'Untitled document', html, text: htmlToText(html), versions })],
      label || snap ? [{ app: 'documents', type: label ? 'documents.version_saved' : 'documents.autosaved', record_id: rec.id, summary: `${label ? 'Version saved' : 'Autosaved'}: "${title}"` }] : []);
    if (ok) setDirty(false);
  }, [ws, rec.id, title]);

  const changed = () => { setDirty(true); clearTimeout(timer.current); timer.current = setTimeout(() => void persist(), 1200); };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (title !== rec.data.title && !readOnly) changed(); }, [title]); // eslint-disable-line react-hooks/exhaustive-deps

  const insertTable = () => { exec('insertHTML', '<table><tbody><tr><th>Column 1</th><th>Column 2</th><th>Column 3</th></tr><tr><td><br></td><td><br></td><td><br></td></tr><tr><td><br></td><td><br></td><td><br></td></tr></tbody></table><p><br></p>'); changed(); };
  const addRow = () => {
    const sel = window.getSelection(); const cell = sel?.anchorNode && (sel.anchorNode as HTMLElement).parentElement?.closest('tr');
    if (cell) { const row = cell.cloneNode(true) as HTMLTableRowElement; row.querySelectorAll('td,th').forEach((c) => { const td = document.createElement('td'); td.innerHTML = '<br>'; c.replaceWith(td); }); cell.after(row); changed(); }
  };
  const tools: [typeof Bold, string, () => void][] = [
    [Undo2, 'Undo', () => exec('undo')], [Redo2, 'Redo', () => exec('redo')],
    [Pilcrow, 'Normal text', () => exec('formatBlock', 'P')], [Heading1, 'Heading 1', () => exec('formatBlock', 'H1')], [Heading2, 'Heading 2', () => exec('formatBlock', 'H2')],
    [Bold, 'Bold', () => exec('bold')], [Italic, 'Italic', () => exec('italic')], [Underline, 'Underline', () => exec('underline')], [Strikethrough, 'Strikethrough', () => exec('strikeThrough')],
    [List, 'Bulleted list', () => exec('insertUnorderedList')], [ListOrdered, 'Numbered list', () => exec('insertOrderedList')], [Table, 'Insert table', insertTable],
  ];
  const event = rec.data.event_id ? ws.get(rec.data.event_id) : undefined;
  return (
    <>
      <Toolbar>
        <input aria-label="Document title" value={title} disabled={readOnly} onChange={(e) => setTitle(e.target.value)} className="min-w-0 flex-1 rounded-md bg-transparent px-1.5 py-1 font-display text-[16px] font-semibold outline-none hover:bg-hover focus:bg-hover" />
        <IconBtn icon={Star} label={rec.data.starred ? 'Unstar' : 'Star'} active={rec.data.starred} onClick={() => void ws.save([ws.patch(rec, { starred: !rec.data.starred })])} />
        <label className="sr-only" htmlFor="doc-folder">Save in folder</label>
        {!readOnly && <Select id="doc-folder" className="h-8 w-auto" value={rec.data.folder_id ?? ''} onChange={(e) => void ws.save([ws.patch(rec, { folder_id: e.target.value || null })], [{ app: 'drive', type: 'drive.moved', record_id: rec.id, summary: `"${rec.data.title}" moved in Drive` }])}>
          <option value="">Drive: My Drive</option>{folders.map((f) => <option key={f.id} value={f.id}>Drive: {f.data.name}</option>)}
        </Select>}
        {readOnly ? <span className="text-[12px] text-text-2">View only (shared by {displayName(rec.data.shared_by ?? '')})</span> : <span className="text-[12px] text-text-2">{dirty ? 'Unsaved changes…' : <SaveState />}</span>}
        <IconBtn icon={History} label="Version history" onClick={() => setHistory(true)} />
        {!readOnly && <Button size="sm" onClick={() => void persist('Saved version')}>Save version</Button>}
        {readOnly && <Button size="sm" icon={Copy} onClick={async () => { const id = await newDocument(ws, { title: `Copy of ${rec.data.title}`, html: rec.data.html }); if (id) openApp('documents', id); }}>Make a copy</Button>}
        <IconBtn icon={Download} label="Download as HTML" onClick={() => download(`${title || 'document'}.html`, `<!doctype html><meta charset="utf-8"><title>${title}</title>${rec.data.html}`, 'text/html')} />
      </Toolbar>
      {!readOnly && (
        <div role="toolbar" aria-label="Formatting" className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-line bg-surface px-3 py-1">
          {tools.map(([I, label, fn]) => <IconBtn key={label} icon={I} label={label} onClick={() => { ref.current?.focus(); fn(); changed(); }} />)}
          <Button size="sm" variant="ghost" onClick={() => { ref.current?.focus(); addRow(); }}>Add table row</Button>
        </div>
      )}
      {event && <p className="shrink-0 border-b border-line bg-surface-2 px-4 py-1.5 text-[12.5px]">Agenda for <button className="font-medium text-brand-text hover:underline" onClick={() => openApp('calendar', event.id)}>{(event.data as { title: string }).title}</button></p>}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto bg-surface-2 py-6">
        <div ref={ref} contentEditable={!readOnly} suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Document body" onInput={changed}
          onPaste={(e) => { e.preventDefault(); const h = e.clipboardData.getData('text/html'); const t = e.clipboardData.getData('text/plain'); exec('insertHTML', h ? sanitize(h) : t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!).replace(/\n/g, '<br>')); changed(); }}
          className={cx('doc-page mx-auto min-h-[900px] w-full max-w-[816px] rounded-sm bg-surface px-10 py-12 text-[14.5px] leading-relaxed shadow-card outline-none md:px-16',
            '[&_h1]:mb-3 [&_h1]:font-display [&_h1]:text-[26px] [&_h1]:font-semibold [&_h2]:mb-2 [&_h2]:mt-5 [&_h2]:font-display [&_h2]:text-[18px] [&_h2]:font-semibold [&_p]:mb-2 [&_ul]:mb-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:mb-2 [&_ol]:list-decimal [&_ol]:pl-6',
            '[&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-line [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-line [&_th]:bg-surface-2 [&_th]:px-2 [&_th]:py-1 [&_th]:text-left')} />
      </div>
      {history && (
        <Modal title="Version history" wide onClose={() => setHistory(false)}>
          {rec.data.versions.length === 0 ? <p className="text-[13.5px] text-text-2">No earlier versions yet. Use "Save version" to keep a named copy; versions are also kept automatically while you edit.</p> : (
            <ul className="divide-y divide-line">{rec.data.versions.map((v, i) => (
              <li key={v.at + i} className="flex items-center gap-3 py-2.5"><History size={15} aria-hidden className="text-text-2" /><div className="flex-1"><div className="text-[13.5px] font-medium">{v.label}</div><div className="text-[12px] text-text-2">{new Date(v.at).toLocaleString('en-GB')} · {htmlToText(v.html).slice(0, 80)}</div></div>
                {!readOnly && <Button size="sm" onClick={async () => { const cur = ws.get(rec.id) as Rec<Doc>; const ok = await ws.save([ws.patch(cur, { html: v.html, text: htmlToText(v.html), versions: [{ at: new Date().toISOString(), html: cur.data.html, label: 'Before restore' }, ...cur.data.versions].slice(0, 20) })], [{ app: 'documents', type: 'documents.restored', record_id: rec.id, summary: `Restored a version of "${cur.data.title}"` }]); if (ok && ref.current) { ref.current.innerHTML = sanitize(v.html); setHistory(false); } }}>Restore</Button>}</li>))}
            </ul>
          )}
        </Modal>
      )}
    </>
  );
}
