/** JOVLIS Drive: folders, files, uploads, previews, rename, move, copy, trash, search, recent, starred, shared, storage. */
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ChevronRight, Clock, Copy, Download, Eye, FilePlus2, FileSpreadsheet, FileText, FileType, Folder as FolderIcon, FolderInput, FolderPlus, HardDrive, Image as ImageIcon, LayoutGrid, List, MoreHorizontal, Pencil, RotateCcw, Star, Trash2, Upload, Users } from 'lucide-react';
import { Button } from '../../design-system/components/ui';
import { useWorkplace } from '../context';
import { AppFrame, Empty, ErrorBar, IconBtn, Modal, RailItem, RailLabel, SaveState, Search, Toolbar, download, parseCsv, cx } from '../kit';
import { bytes, displayName, fmtWhen, type Doc, type DriveFile, type Folder } from '../model';
import { NameModal } from './Mail';
import { newDocument, sanitize } from './Documents';
import { openApp, useFocus } from '../nav';
import type { Change, Rec } from '../store';

const MAX_UPLOAD = 800 * 1024;
type Item = { rec: Rec; type: 'folder' | 'doc' | 'file'; name: string; folder: string | null; starred: boolean; trashed: boolean; shared_by?: string | null; permission: string; size: number; mime: string; updated: string; opened?: string };
type View = 'mine' | 'recent' | 'starred' | 'shared' | 'trash';

function toItem(r: Rec): Item | null {
  const d = r.data as Record<string, unknown>;
  const base = { rec: r, starred: !!d.starred, trashed: !!d.trashed, updated: r.updated_at, opened: d.opened_at as string | undefined, shared_by: d.shared_by as string | null | undefined };
  if (r.kind === 'folder') return { ...base, type: 'folder', name: String(d.name), folder: (d.parent_id as string) ?? null, permission: 'owner', size: 0, mime: 'folder' };
  if (r.kind === 'doc') return { ...base, type: 'doc', name: String(d.title), folder: (d.folder_id as string) ?? null, permission: String(d.permission ?? 'owner'), size: String(d.html ?? '').length, mime: 'application/vnd.jovlis.doc' };
  if (r.kind === 'file') return { ...base, type: 'file', name: String(d.name), folder: (d.folder_id as string) ?? null, permission: String(d.permission ?? 'owner'), size: Number(d.size ?? 0), mime: String(d.mime) };
  return null;
}
const iconFor = (i: Item) => i.type === 'folder' ? FolderIcon : i.type === 'doc' ? FileText : i.mime.startsWith('image/') ? ImageIcon : i.mime === 'text/csv' ? FileSpreadsheet : FileType;
const canEdit = (i: Item) => i.permission === 'owner' || i.permission === 'edit';

export function DriveApp() {
  const ws = useWorkplace();
  const [view, setView] = useState<View>('mine');
  const [folder, setFolder] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [layout, setLayout] = useState<'grid' | 'list'>('list');
  const [preview, setPreview] = useState<Item | null>(null);
  const [rename, setRename] = useState<Item | null>(null);
  const [move, setMove] = useState<Item | null>(null);
  const [newFolder, setNewFolder] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const focus = useFocus('drive');

  const all = ws.all().map(toItem).filter((x): x is Item => !!x);
  const byId = new Map(all.map((i) => [i.rec.id, i]));
  useEffect(() => { if (focus) { const it = byId.get(focus); if (it) { setView('mine'); setFolder(it.type === 'folder' ? it.rec.id : it.folder); if (it.type !== 'folder') setPreview(it); } } }, [focus]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = all.filter((i) => !i.trashed);
  const ql = q.trim().toLowerCase();
  let items: Item[];
  if (ql) items = live.filter((i) => i.name.toLowerCase().includes(ql) || (i.type === 'doc' && String((i.rec.data as unknown as Doc).text).toLowerCase().includes(ql)));
  else if (view === 'mine') items = live.filter((i) => i.folder === folder && !i.shared_by);
  else if (view === 'recent') items = live.filter((i) => i.type !== 'folder').sort((a, b) => (b.opened ?? b.updated).localeCompare(a.opened ?? a.updated)).slice(0, 20);
  else if (view === 'starred') items = live.filter((i) => i.starred);
  else if (view === 'shared') items = live.filter((i) => i.shared_by);
  else items = all.filter((i) => i.trashed);
  if (view !== 'recent' || ql) items = [...items].sort((a, b) => Number(b.type === 'folder') - Number(a.type === 'folder') || a.name.localeCompare(b.name));

  const crumbs: Item[] = [];
  for (let f = folder ? byId.get(folder) : undefined; f; f = f.folder ? byId.get(f.folder) : undefined) crumbs.unshift(f);
  const usage = live.reduce((n, i) => n + i.size, 0);
  const quota = ws.limits.bytes;

  const descendants = (id: string): Item[] => live.filter((i) => i.folder === id).flatMap((c) => [c, ...(c.type === 'folder' ? descendants(c.rec.id) : [])]);
  const patchItem = (i: Item, p: Record<string, unknown>): Change => ws.patch(i.rec, p);
  const act = (type: string, i: Item, summary: string) => ({ app: 'drive' as const, type: `drive.${type}`, record_id: i.rec.id, summary });

  const trash = async (i: Item) => {
    if (!canEdit(i)) { setNotice(`"${i.name}" was shared with you as view only. Ask ${displayName(i.shared_by ?? '')} to remove it.`); return; }
    const list = [i, ...(i.type === 'folder' ? descendants(i.rec.id) : [])];
    await ws.save(list.map((x) => patchItem(x, { trashed: true })), [act('trashed', i, `"${i.name}" moved to trash`)]);
  };
  const restore = async (i: Item) => {
    const list = [i, ...(i.type === 'folder' ? all.filter((x) => x.trashed && x.folder === i.rec.id) : [])];
    const parentGone = i.folder && byId.get(i.folder)?.trashed;
    await ws.save(list.map((x) => patchItem(x, { trashed: false, ...(x === i && parentGone ? (i.type === 'folder' ? { parent_id: null } : { folder_id: null }) : {}) })), [act('restored', i, `"${i.name}" restored`)]);
  };
  const destroy = async (i: Item) => { await ws.save([ws.remove(i.rec)], [act('deleted', i, `"${i.name}" deleted forever`)]); };
  const moveTo = async (i: Item, target: string | null) => {
    if (!canEdit(i)) { setNotice('View-only items cannot be moved. Make a copy first.'); return; }
    if (i.type === 'folder' && (target === i.rec.id || descendants(i.rec.id).some((d) => d.rec.id === target))) { setNotice('A folder cannot be moved inside itself.'); return; }
    await ws.save([patchItem(i, i.type === 'folder' ? { parent_id: target } : { folder_id: target })], [act('moved', i, `"${i.name}" moved to ${target ? byId.get(target)?.name : 'My Drive'}`)]);
  };
  const copy = async (i: Item) => {
    const d = i.rec.data as Record<string, unknown>;
    const data = i.type === 'doc' ? { ...d, title: `Copy of ${i.name}`, shared_by: null, permission: 'owner', versions: [], folder_id: view === 'mine' ? folder : null, event_id: null } : { ...d, name: `Copy of ${i.name}`, shared_by: null, permission: 'owner', folder_id: view === 'mine' ? folder : null };
    const c = ws.draft(i.rec.app, i.rec.kind, data);
    await ws.save([c], [{ app: 'drive', type: 'drive.copied', record_id: c.id, summary: `Copied "${i.name}"` }]);
  };
  const openItem = (i: Item) => {
    if (i.type === 'folder') { setView('mine'); setFolder(i.rec.id); setQ(''); return; }
    if (i.type === 'doc') { openApp('documents', i.rec.id); return; }
    setPreview(i); void ws.save([patchItem(i, { opened_at: new Date().toISOString() })]);
  };
  const upload = async (files: FileList | File[]) => {
    const list = [...files];
    const tooBig = list.filter((f) => f.size > MAX_UPLOAD);
    const ok = list.filter((f) => f.size <= MAX_UPLOAD);
    const changes = await Promise.all(ok.map((f) => new Promise<Change>((res) => {
      const r = new FileReader();
      r.onload = () => res(ws.draft<DriveFile>('drive', 'file', { name: f.name, mime: f.type || 'application/octet-stream', size: f.size, folder_id: view === 'mine' ? folder : null, content: String(r.result), permission: 'owner' }));
      if (f.type.startsWith('text/') || /\.(csv|txt|md|json)$/i.test(f.name)) r.readAsText(f); else r.readAsDataURL(f);
    })));
    if (changes.length) await ws.save(changes, changes.map((c) => ({ app: 'drive' as const, type: 'drive.uploaded', record_id: c.id, summary: `Uploaded "${(c.data as DriveFile).name}"` })));
    setNotice(tooBig.length ? `Not uploaded (over ${bytes(MAX_UPLOAD)} each in the practice Drive): ${tooBig.map((f) => f.name).join(', ')}` : changes.length ? `${changes.length} file${changes.length === 1 ? '' : 's'} uploaded to your workspace.` : null);
  };
  const onDropFolder = (e: DragEvent, target: string | null) => {
    e.preventDefault(); setDragOver(null);
    const id = e.dataTransfer.getData('application/x-jovlis-item');
    if (id) { const it = byId.get(id); if (it && it.folder !== target) void moveTo(it, target); return; }
    if (e.dataTransfer.files.length) void upload(e.dataTransfer.files);
  };
  const views: { key: View; label: string; icon: typeof HardDrive }[] = [
    { key: 'mine', label: 'My Drive', icon: HardDrive }, { key: 'recent', label: 'Recent', icon: Clock }, { key: 'starred', label: 'Starred', icon: Star }, { key: 'shared', label: 'Shared with me', icon: Users }, { key: 'trash', label: 'Trash', icon: Trash2 },
  ];
  const menuFor = (i: Item) => (
    <div role="menu" className="absolute right-2 top-9 z-20 w-48 rounded-md border border-line bg-surface py-1 text-[13px] shadow-pop" onMouseLeave={() => setMenu(null)}>
      {((i.trashed ? [
        ['Restore', RotateCcw, () => restore(i)], ['Delete forever', Trash2, () => destroy(i)],
      ] : [
        ['Open', Eye, () => openItem(i)],
        ...(canEdit(i) ? [['Rename', Pencil, () => setRename(i)], ['Move to…', FolderInput, () => setMove(i)]] : []),
        ...(i.type !== 'folder' ? [['Make a copy', Copy, () => copy(i)]] : []),
        [i.starred ? 'Remove star' : 'Star', Star, () => ws.save([patchItem(i, { starred: !i.starred })])],
        ...(i.type === 'file' ? [['Download', Download, () => downloadItem(i)]] : []),
        ...(canEdit(i) ? [['Move to trash', Trash2, () => trash(i)]] : []),
      ]) as [string, typeof Eye, () => unknown][]).map(([label, I, fn]: [string, typeof Eye, () => unknown]) => (
        <button key={label} role="menuitem" onClick={() => { setMenu(null); void fn(); }} className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-hover"><I size={14} aria-hidden />{label}</button>
      ))}
    </div>
  );

  return (
    <AppFrame label="JOVLIS Drive" rail={
      <div className="flex h-full flex-col p-3">
        <div className="grid grid-cols-2 gap-2">
          <Button variant="primary" icon={Upload} onClick={() => fileInput.current?.click()}>Upload</Button>
          <Button icon={FolderPlus} onClick={() => { setView('mine'); setNewFolder(true); }}>Folder</Button>
        </div>
        <Button className="mt-2 w-full" icon={FilePlus2} onClick={async () => { const id = await newDocument(ws, { folder_id: view === 'mine' ? folder : null }); if (id) openApp('documents', id); }}>New document</Button>
        <input ref={fileInput} type="file" multiple hidden onChange={(e) => { if (e.target.files) void upload(e.target.files); e.target.value = ''; }} />
        <div className="mt-3 space-y-0.5">{views.map((v) => <RailItem key={v.key} icon={v.icon} label={v.label} active={!ql && view === v.key} count={v.key === 'trash' ? all.filter((i) => i.trashed).length : undefined} onClick={() => { setView(v.key); setFolder(null); setQ(''); }} />)}</div>
        <RailLabel>Folders</RailLabel>
        <div className="space-y-0.5">{live.filter((i) => i.type === 'folder' && !i.folder).map((f) => (
          <div key={f.rec.id} onDragOver={(e) => { e.preventDefault(); setDragOver(f.rec.id); }} onDragLeave={() => setDragOver(null)} onDrop={(e) => onDropFolder(e, f.rec.id)} className={cx('rounded-md', dragOver === f.rec.id && 'ring-2 ring-brand')}>
            <RailItem icon={FolderIcon} colour={(f.rec.data as unknown as Folder).colour} label={f.name} active={view === 'mine' && folder === f.rec.id} onClick={() => { setView('mine'); setFolder(f.rec.id); setQ(''); }} />
          </div>))}</div>
        <div className="mt-auto pt-4">
          <div className="mb-1 flex justify-between text-[12px] text-text-2"><span>Storage</span><span>{bytes(usage)} of {bytes(quota)}</span></div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-2" role="meter" aria-label="Storage used" aria-valuemin={0} aria-valuemax={quota} aria-valuenow={usage}><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (usage / quota) * 100)}%` }} /></div>
        </div>
      </div>
    }>
      <ErrorBar />
      <Toolbar>
        <nav aria-label="Folder path" className="flex min-w-0 items-center gap-1 text-[14px]">
          <button onClick={() => { setFolder(null); setQ(''); }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDropFolder(e, null)} className="rounded px-1.5 py-0.5 font-semibold hover:bg-hover">{ql ? 'Search results' : views.find((v) => v.key === view)!.label}</button>
          {!ql && view === 'mine' && crumbs.map((c) => <span key={c.rec.id} className="flex items-center gap-1"><ChevronRight size={14} aria-hidden className="text-text-2" /><button onClick={() => setFolder(c.rec.id)} onDragOver={(e) => e.preventDefault()} onDrop={(e) => onDropFolder(e, c.rec.id)} className="truncate rounded px-1.5 py-0.5 hover:bg-hover">{c.name}</button></span>)}
        </nav>
        <span className="flex-1" />
        <Search value={q} onChange={setQ} placeholder="Search Drive" className="w-56" />
        <SaveState />
        <IconBtn icon={layout === 'grid' ? List : LayoutGrid} label={layout === 'grid' ? 'List view' : 'Grid view'} onClick={() => setLayout(layout === 'grid' ? 'list' : 'grid')} />
      </Toolbar>
      {notice && <p role="status" className="flex shrink-0 items-center gap-2 border-b border-line bg-surface-2 px-4 py-1.5 text-[12.5px]"><span className="flex-1">{notice}</span><button onClick={() => setNotice(null)} className="text-text-2 hover:text-text">Dismiss</button></p>}
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto p-4" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void upload(e.dataTransfer.files); } }}>
        {items.length === 0 ? <Empty icon={view === 'trash' ? Trash2 : FolderIcon} title={ql ? 'Nothing matches your search' : view === 'trash' ? 'Trash is empty' : 'This folder is empty'} body={view === 'mine' && !ql ? 'Drop files here, upload, or create a document.' : undefined} />
          : layout === 'list' ? (
            <table className="w-full border-separate border-spacing-0 text-[13px]">
              <thead><tr className="text-left text-[12px] text-text-2"><th className="border-b border-line px-2 py-2 font-medium">Name</th><th className="hidden border-b border-line px-2 py-2 font-medium md:table-cell">Owner</th><th className="hidden border-b border-line px-2 py-2 font-medium sm:table-cell">Modified</th><th className="hidden border-b border-line px-2 py-2 font-medium sm:table-cell">Size</th><th className="w-10 border-b border-line" /></tr></thead>
              <tbody>{items.map((i) => { const I = iconFor(i); return (
                <tr key={i.rec.id} draggable={canEdit(i) && !i.trashed} onDragStart={(e) => e.dataTransfer.setData('application/x-jovlis-item', i.rec.id)}
                  onDragOver={(e) => { if (i.type === 'folder') { e.preventDefault(); setDragOver(i.rec.id); } }} onDragLeave={() => setDragOver(null)} onDrop={(e) => i.type === 'folder' && onDropFolder(e, i.rec.id)}
                  className={cx('group hover:bg-hover', dragOver === i.rec.id && 'bg-[color-mix(in_srgb,var(--brand)_12%,transparent)]')}>
                  <td className="border-b border-line px-2 py-2"><button onDoubleClick={() => openItem(i)} onClick={() => openItem(i)} className="flex items-center gap-2 text-left"><I size={17} aria-hidden style={{ color: i.type === 'folder' ? (i.rec.data as unknown as Folder).colour ?? '#64748B' : i.type === 'doc' ? '#0054C7' : undefined }} /><span className="font-medium">{i.name}</span>{i.starred && <Star size={12} aria-label="Starred" className="fill-[var(--gold)] text-[var(--gold)]" />}{i.permission === 'view' && <span className="rounded bg-surface-2 px-1 text-[10.5px] text-text-2">View only</span>}</button></td>
                  <td className="hidden border-b border-line px-2 py-2 text-text-2 md:table-cell">{i.shared_by ? displayName(i.shared_by) : 'Me'}</td>
                  <td className="hidden border-b border-line px-2 py-2 text-text-2 sm:table-cell">{fmtWhen(i.updated)}</td>
                  <td className="hidden border-b border-line px-2 py-2 text-text-2 sm:table-cell">{i.type === 'folder' ? `${live.filter((x) => x.folder === i.rec.id).length} items` : bytes(i.size)}</td>
                  <td className="relative border-b border-line px-1"><IconBtn icon={MoreHorizontal} label={`Actions for ${i.name}`} onClick={() => setMenu(menu === i.rec.id ? null : i.rec.id)} />{menu === i.rec.id && menuFor(i)}</td>
                </tr>); })}</tbody>
            </table>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{items.map((i) => { const I = iconFor(i); return (
              <li key={i.rec.id} draggable={canEdit(i) && !i.trashed} onDragStart={(e) => e.dataTransfer.setData('application/x-jovlis-item', i.rec.id)} onDragOver={(e) => { if (i.type === 'folder') { e.preventDefault(); setDragOver(i.rec.id); } }} onDragLeave={() => setDragOver(null)} onDrop={(e) => i.type === 'folder' && onDropFolder(e, i.rec.id)}
                className={cx('relative rounded-lg border border-line bg-surface p-3 hover:border-brand', dragOver === i.rec.id && 'ring-2 ring-brand')}>
                <button onClick={() => openItem(i)} className="block w-full text-left">
                  <span className="mb-2 grid h-20 place-items-center rounded-md bg-surface-2"><I size={30} aria-hidden style={{ color: i.type === 'folder' ? (i.rec.data as unknown as Folder).colour : i.type === 'doc' ? '#0054C7' : undefined }} /></span>
                  <span className="block truncate text-[13px] font-medium">{i.name}</span><span className="block text-[11.5px] text-text-2">{fmtWhen(i.updated)}</span>
                </button>
                <span className="absolute right-1 top-1"><IconBtn icon={MoreHorizontal} label={`Actions for ${i.name}`} onClick={() => setMenu(menu === i.rec.id ? null : i.rec.id)} /></span>
                {menu === i.rec.id && menuFor(i)}
              </li>); })}</ul>
          )}
      </div>
      {preview && <Preview item={preview} onClose={() => setPreview(null)} />}
      {rename && <NameModal title={`Rename ${rename.type}`} label="Name" initial={rename.name} onClose={() => setRename(null)} onSave={async (v) => { if (await ws.save([patchItem(rename, rename.type === 'doc' ? { title: v } : { name: v })], [act('renamed', rename, `Renamed "${rename.name}" to "${v}"`)])) setRename(null); }} />}
      {newFolder && <NameModal title="New folder" label="Folder name" onClose={() => setNewFolder(false)} onSave={async (v) => { const c = ws.draft<Folder>('drive', 'folder', { name: v, parent_id: folder, colour: '#64748B' }); if (await ws.save([c], [{ app: 'drive', type: 'drive.folder_created', record_id: c.id, summary: `Folder "${v}" created` }])) setNewFolder(false); }} />}
      {move && <MoveModal item={move} folders={live.filter((i) => i.type === 'folder' && i.rec.id !== move.rec.id)} onClose={() => setMove(null)} onMove={async (t) => { await moveTo(move, t); setMove(null); }} />}
    </AppFrame>
  );
}

function downloadItem(i: Item) {
  const f = i.rec.data as unknown as DriveFile;
  if (f.content.startsWith('data:')) { const a = document.createElement('a'); a.href = f.content; a.download = f.name; a.click(); } else download(f.name, f.content, f.mime);
}

function MoveModal({ item, folders, onClose, onMove }: { item: Item; folders: Item[]; onClose: () => void; onMove: (t: string | null) => void }) {
  return (
    <Modal title={`Move "${item.name}"`} onClose={onClose}>
      <ul className="space-y-0.5">
        <li><RailItem icon={HardDrive} label="My Drive" active={item.folder === null} onClick={() => onMove(null)} /></li>
        {folders.map((f) => <li key={f.rec.id}><RailItem icon={FolderIcon} label={f.folder ? `${folders.find((x) => x.rec.id === f.folder)?.name ?? ''} / ${f.name}` : f.name} active={item.folder === f.rec.id} onClick={() => onMove(f.rec.id)} /></li>)}
      </ul>
    </Modal>
  );
}

function Preview({ item, onClose }: { item: Item; onClose: () => void }) {
  const f = item.rec.data as unknown as DriveFile;
  let body;
  if (f.mime.startsWith('image/') && f.content.startsWith('data:image/')) body = <img src={f.content} alt={f.name} className="mx-auto max-h-[60vh] rounded" />;
  else if (f.mime === 'text/csv' || f.name.endsWith('.csv')) {
    const rows = parseCsv(f.content);
    body = <div className="overflow-auto"><table className="w-full border-collapse text-[13px]">{rows.map((r, i) => <tr key={i}>{r.map((c, j) => i === 0 ? <th key={j} className="border border-line bg-surface-2 px-2 py-1 text-left">{c}</th> : <td key={j} className="border border-line px-2 py-1">{c}</td>)}</tr>)}</table></div>;
  } else if (f.mime === 'application/pdf' && f.content.startsWith('data:application/pdf')) body = <object data={f.content} type="application/pdf" className="h-[60vh] w-full" aria-label={f.name}>PDF preview is not available in this browser.</object>;
  else if (!f.content.startsWith('data:')) body = <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap rounded bg-surface-2 p-3 text-[12.5px]">{f.content}</pre>;
  else body = <p className="text-[13.5px] text-text-2">No preview for this file type. Download it to open it.</p>;
  return (
    <Modal title={f.name} wide onClose={onClose} footer={<><span className="mr-auto text-[12px] text-text-2">{bytes(f.size)} · {f.shared_by ? `Shared by ${displayName(f.shared_by)} (${f.permission})` : 'Owned by you'}</span><Button icon={Download} onClick={() => downloadItem(item)}>Download</Button></>}>
      {body}
    </Modal>
  );
}
export { sanitize as _sanitize };
