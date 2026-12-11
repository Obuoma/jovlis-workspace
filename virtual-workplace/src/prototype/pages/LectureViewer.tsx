import { useCallback, useEffect, useRef, useState } from 'react';
import type { TouchEvent as ReactTouchEvent } from 'react';
import {
  Bookmark, BookmarkCheck, Bot, CheckCircle2, ChevronLeft, ChevronRight, Circle, FlaskConical, HelpCircle, LayoutGrid, Lock,
  Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, PlayCircle, ShieldCheck, StickyNote, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useLab } from '../../lab/LabContext';
import type { Curriculum, CurriculumLesson, LabError, LectureOpen, Lesson } from '../../lab/api';
import { levelName } from '../../lab/curriculum';
import { BRAND } from '../../design-system/brand';
import { Button, Card, Kbd, StatusTag, cx } from '../../design-system/components/ui';
import { ErrorNotice, Skeleton } from './common';

const SESSION_ENDED = new Set(['session_expired', 'session_revoked', 'invalid_session']);
const STOPPING = new Set(['not_entitled', 'not_published', 'not_signed_in']);
const ZOOMS = [1, 1.25, 1.5, 2];
const release = (url: string) => { if (url.startsWith('blob:')) URL.revokeObjectURL?.(url); };

/**
 * Secure student lecture viewer (Lecture Content Protection Policy, 2026-12-11).
 * Shows one server-watermarked slide image at a time. It never receives a file URL: each slide is
 * requested with the view session, and the server re-checks entitlement on every request.
 * Blocking right-click, dragging, copying and printing here is a convenience only; the real
 * protection is server-side (auth, entitlement, rate limits, logging, burned-in watermark).
 */
export function LectureViewer({ lessonId, go }: { lessonId: string; go: (to: string) => void }) {
  const api = useLab();
  const [lec, setLec] = useState<LectureOpen | null>(null);
  const [fatal, setFatal] = useState<LabError | null>(null);
  const [slideErr, setSlideErr] = useState<LabError | null>(null);
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(0);
  const [thumbs, setThumbs] = useState(false);
  const [full, setFull] = useState(false);
  const [bookmarks, setBookmarks] = useState<number[]>([]);
  const [notes, setNotes] = useState<LectureOpen['notes']>([]);
  const [draft, setDraft] = useState('');
  const [noteErr, setNoteErr] = useState<LabError | null>(null);
  const [images, setImages] = useState<Record<string, string>>({});
  const frame = useRef<HTMLDivElement>(null);
  const session = useRef<string | null>(null);
  const cache = useRef<Map<string, string>>(new Map());
  const inflight = useRef<Set<string>>(new Set());
  const touchX = useRef<number | null>(null);
  const [meta, setMeta] = useState<Lesson | null>(null);
  const [course, setCourse] = useState<Curriculum | null>(null);
  const [outline, setOutline] = useState(() => localStorage.getItem('jovlis.viewerOutline') !== 'closed');
  const [side, setSide] = useState<'notes' | 'check' | 'tutor'>('notes');

  // Where this lecture sits in the programme: used for the outline and previous/next lesson.
  useEffect(() => {
    let live = true;
    setMeta(null); setCourse(null);
    api.lesson(lessonId).then(async (r) => {
      if (!live || !r.ok) return;
      setMeta(r);
      const c = await api.curriculum(r.programme);
      if (live && c.ok) setCourse(c);
    });
    return () => { live = false; };
  }, [api, lessonId]);
  useEffect(() => { localStorage.setItem('jovlis.viewerOutline', outline ? 'open' : 'closed'); }, [outline]);

  // ---------------------------------------------------------------- open (and resume)
  const open = useCallback(async () => {
    const r = await api.openLecture(lessonId);
    if (!r.ok) { setFatal(r.error); return null; }
    session.current = r.view_session;
    return r;
  }, [api, lessonId]);

  useEffect(() => {
    let live = true;
    const store = cache.current;
    setLec(null); setFatal(null);
    open().then((r) => {
      if (!live || !r) return;
      setLec(r);
      setPage(Math.min(Math.max(1, r.last_page), Math.max(1, r.slide_count)));
      setBookmarks(r.bookmarks);
      setNotes(r.notes);
    });
    return () => { live = false; store.forEach(release); store.clear(); };
  }, [open]);

  // ---------------------------------------------------------------- slide loading
  const load = useCallback(async (n: number, thumb = false, retried = false): Promise<void> => {
    const key = `${thumb ? 't' : 's'}${n}`;
    if (!session.current || cache.current.has(key) || inflight.current.has(key)) return;
    inflight.current.add(key);
    const r = await api.lectureSlide(session.current, n, thumb);
    inflight.current.delete(key);
    if (r.ok) {
      cache.current.set(key, r.url);
      setImages((m) => ({ ...m, [key]: r.url }));
      if (!thumb) setSlideErr(null);
      return;
    }
    if (SESSION_ENDED.has(String(r.error.reason)) && !retried) {
      const again = await open();           // the session timed out: start a new one and retry once
      if (again) return load(n, thumb, true);
      return;
    }
    if (STOPPING.has(String(r.error.reason))) { setFatal(r.error); return; }
    if (!thumb) setSlideErr(r.error);
  }, [api, open]);

  useEffect(() => {
    if (!lec) return;
    void load(page);
    if (page < lec.slide_count) void load(page + 1);   // prefetch the next slide only
  }, [lec, page, load]);

  useEffect(() => {
    if (!lec || !thumbs) return;
    let stop = false;
    (async () => { for (let n = 1; n <= lec.slide_count && !stop; n++) await load(n, true); })();
    return () => { stop = true; };
  }, [lec, thumbs, load]);

  // keep only the slides near the current one in memory
  useEffect(() => {
    cache.current.forEach((url, key) => {
      if (key.startsWith('s') && Math.abs(Number(key.slice(1)) - page) > 2) {
        release(url); cache.current.delete(key);
        setImages((m) => { const c = { ...m }; delete c[key]; return c; });
      }
    });
  }, [page]);

  // ---------------------------------------------------------------- reading state (resume, bookmarks)
  useEffect(() => {
    if (!lec) return;
    const t = setTimeout(() => { void api.saveLectureState(lec.document_id, page, bookmarks); }, 600);
    return () => clearTimeout(t);
  }, [api, lec, page, bookmarks]);

  const total = lec?.slide_count ?? 0;
  const goto = useCallback((n: number) => setPage((p) => (total ? Math.min(Math.max(1, n), total) : p)), [total]);
  const toggleBookmark = useCallback(() => setBookmarks((b) => (b.includes(page) ? b.filter((x) => x !== page) : [...b, page].sort((x, y) => x - y))), [page]);
  const toggleFull = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen?.();
    else void frame.current?.requestFullscreen?.();
  }, []);

  useEffect(() => {
    const onFs = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if ((e.ctrlKey || e.metaKey) && ['p', 's'].includes(e.key.toLowerCase())) { e.preventDefault(); return; } // no print/save shortcuts
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      switch (e.key) {
        case 'ArrowRight': case 'PageDown': case ' ': e.preventDefault(); goto(page + 1); break;
        case 'ArrowLeft': case 'PageUp': e.preventDefault(); goto(page - 1); break;
        case 'Home': e.preventDefault(); goto(1); break;
        case 'End': e.preventDefault(); goto(total); break;
        case 'f': case 'F': toggleFull(); break;
        case 'b': case 'B': toggleBookmark(); break;
        case 't': case 'T': setThumbs((v) => !v); break;
        case '+': case '=': setZoom((z) => Math.min(z + 1, ZOOMS.length - 1)); break;
        case '-': setZoom((z) => Math.max(z - 1, 0)); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goto, page, total, toggleFull, toggleBookmark]);

  // ---------------------------------------------------------------- mobile swipe
  const onTouchStart = (e: ReactTouchEvent) => { touchX.current = e.touches[0]?.clientX ?? null; };
  const onTouchEnd = (e: ReactTouchEvent) => {
    if (touchX.current === null || zoom > 0) return;
    const dx = (e.changedTouches[0]?.clientX ?? touchX.current) - touchX.current;
    if (Math.abs(dx) > 50) goto(page + (dx < 0 ? 1 : -1));
    touchX.current = null;
  };

  const addNote = async () => {
    if (!lec || !draft.trim()) return;
    setNoteErr(null);
    const r = await api.addLectureNote(lec.document_id, page, draft);
    if (!r.ok) { setNoteErr(r.error); return; }
    setNotes((ns) => [...ns, { id: r.id, page, body: draft.trim() }]);
    setDraft('');
  };

  if (fatal) {
    return (
      <div className="mx-auto max-w-3xl space-y-3">
        <ErrorNotice error={fatal} />
        <Button onClick={() => go(`/lectures/${lessonId}`)}>Back to the lesson</Button>
      </div>
    );
  }
  if (!lec) return <Card><Skeleton lines={4} /></Card>;

  const src = images[`s${page}`];
  const marked = bookmarks.includes(page);
  const pageNotes = notes.filter((n) => n.page === page);
  const block = (e: { preventDefault: () => void }) => e.preventDefault();

  return (
    <div className={cx('lecture-protected mx-auto grid max-w-[1560px] gap-5', outline ? 'xl:grid-cols-[264px_minmax(0,1fr)_320px] lg:grid-cols-[minmax(0,1fr)_320px]' : 'lg:grid-cols-[minmax(0,1fr)_320px]')} onCopy={block} onCut={block}>
      {outline && <Outline course={course} meta={meta} current={lessonId} go={go} onClose={() => setOutline(false)} />}
      <div className="min-w-0 space-y-3">
        <LectureHeader meta={meta} course={course} current={lessonId} go={go} outline={outline} onOutline={() => setOutline((v) => !v)} />
        <div ref={frame} className={cx('rounded-[10px] border border-line bg-surface shadow-card', full && 'flex h-full flex-col justify-center bg-black')}>
          {/* toolbar */}
          <div className={cx('flex flex-wrap items-center gap-1 border-b border-line px-2 py-2 sm:gap-1.5 sm:px-3', full && 'border-white/10 text-white')}>
            <Button size="sm" variant="ghost" icon={ChevronLeft} onClick={() => goto(page - 1)} disabled={page <= 1} aria-label="Previous slide" />
            <span className="min-w-[64px] text-center text-[13px] tabular-nums" aria-live="polite">Slide {page} of {total}</span>
            <Button size="sm" variant="ghost" icon={ChevronRight} onClick={() => goto(page + 1)} disabled={page >= total} aria-label="Next slide" />
            <div className="mx-1 hidden h-5 w-px bg-line sm:block" aria-hidden />
            <Button size="sm" variant="ghost" icon={ZoomOut} onClick={() => setZoom((z) => Math.max(z - 1, 0))} disabled={zoom === 0} aria-label="Zoom out" />
            <span className="hidden w-11 text-center text-[12px] tabular-nums text-text-2 sm:inline">{Math.round(ZOOMS[zoom] * 100)}%</span>
            <Button size="sm" variant="ghost" icon={ZoomIn} onClick={() => setZoom((z) => Math.min(z + 1, ZOOMS.length - 1))} disabled={zoom === ZOOMS.length - 1} aria-label="Zoom in" />
            <div className="hidden flex-1 sm:block" />
            <Button size="sm" variant="ghost" icon={marked ? BookmarkCheck : Bookmark} onClick={toggleBookmark} aria-pressed={marked} aria-label={marked ? 'Bookmarked' : 'Bookmark'}><span className="hidden sm:inline">{marked ? 'Bookmarked' : 'Bookmark'}</span></Button>
            <Button size="sm" variant="ghost" icon={LayoutGrid} onClick={() => setThumbs((v) => !v)} aria-pressed={thumbs} aria-label="Slides"><span className="hidden sm:inline">Slides</span></Button>
            <Button size="sm" variant="ghost" icon={full ? Minimize2 : Maximize2} onClick={toggleFull} aria-label={full ? 'Exit full screen' : 'Full screen'}><span className="hidden sm:inline">{full ? 'Exit full screen' : 'Full screen'}</span></Button>
          </div>

          {/* stage */}
          <div
            className="relative overflow-auto bg-[#0b1220] select-none"
            style={{ touchAction: zoom > 0 ? 'pan-x pan-y' : 'pan-y' }}
            onContextMenu={block} onDragStart={block} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}
          >
            <div className="relative mx-auto" style={{ width: `${ZOOMS[zoom] * 100}%`, aspectRatio: '16 / 9' }}>
              {src
                ? <img src={src} alt={`Lecture slide ${page} of ${total}`} draggable={false} className="pointer-events-none h-full w-full object-contain" />
                : <div className="flex h-full items-center justify-center text-[13px] text-white/70">{slideErr ? '' : 'Loading slide…'}</div>}
              <img src={BRAND.lectureWatermark.src} alt="" aria-hidden draggable={false}
                className="pointer-events-none absolute right-[2%] top-[3%] w-[9%] opacity-40" />
            </div>
          </div>
          {slideErr && <div className="p-3"><ErrorNotice error={slideErr} onRetry={() => { setSlideErr(null); void load(page); }} /></div>}

          {/* progress */}
          <div className="h-1 bg-surface-2" role="progressbar" aria-label="Reading progress" aria-valuemin={1} aria-valuemax={total} aria-valuenow={page}>
            <div className="h-1 bg-brand transition-[width]" style={{ width: `${total ? (page / total) * 100 : 0}%` }} />
          </div>

          {thumbs && (
            <div className="flex gap-2 overflow-x-auto border-t border-line p-2" role="listbox" aria-label="Slides">
              {Array.from({ length: total }, (_, i) => i + 1).map((n) => (
                <button key={n} role="option" aria-selected={n === page} onClick={() => goto(n)} onContextMenu={block}
                  className={cx('relative w-28 shrink-0 overflow-hidden rounded-md border-2 bg-surface-2', n === page ? 'border-brand' : 'border-transparent')}>
                  <div style={{ aspectRatio: '16 / 9' }}>
                    {images[`t${n}`] && <img src={images[`t${n}`]} alt="" draggable={false} className="pointer-events-none h-full w-full object-cover" />}
                  </div>
                  <span className="absolute bottom-0.5 left-1 rounded bg-black/60 px-1 text-[10px] text-white">{n}{bookmarks.includes(n) ? ' ★' : ''}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <p className="flex items-start gap-2 text-[12px] text-text-2">
          <ShieldCheck size={14} className="mt-0.5 shrink-0" aria-hidden />
          <span>Each slide carries your name and student ID. Lectures are for viewing here only and cannot be downloaded or printed.
            No website can fully stop screenshots or screen recording, so please respect the licence: sharing lecture content is not permitted.</span>
        </p>
        <div className="hidden text-[12px] text-text-2 md:block">
          Keys: <Kbd>←</Kbd> <Kbd>→</Kbd> slides · <Kbd>F</Kbd> full screen · <Kbd>B</Kbd> bookmark · <Kbd>T</Kbd> slide strip · <Kbd>+</Kbd> <Kbd>−</Kbd> zoom
        </div>
      </div>

      {/* side panel */}
      <aside className="space-y-4">
        <div role="tablist" aria-label="Lecture tools" className="flex rounded-lg border border-line bg-surface p-1">
          {([['notes', 'Notes', StickyNote], ['check', 'Check', HelpCircle], ['tutor', 'AI Tutor', Bot]] as const).map(([k, label, Icon]) => (
            <button key={k} role="tab" aria-selected={side === k} onClick={() => setSide(k)}
              className={cx('flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-[13px]', side === k ? 'bg-surface-2 font-semibold text-text' : 'text-text-2 hover:text-text')}>
              <Icon size={14} aria-hidden />{label}
            </button>
          ))}
        </div>

        {side === 'notes' && (
          <Card title={`Notes on slide ${page}`}>
            {pageNotes.length === 0 && <p className="text-[13px] text-text-2">No notes on this slide yet. Notes are private to you.</p>}
            <ul className="space-y-2">
              {pageNotes.map((n) => <li key={n.id} className="rounded-md bg-surface-2 px-2 py-1.5 text-[13px] whitespace-pre-wrap">{n.body}</li>)}
            </ul>
            <label className="mt-3 block text-[12px] text-text-2">
              Add a note
              <textarea value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={4000}
                className="mt-1 h-20 w-full rounded-md border border-line bg-surface px-2 py-1 text-[13px] text-text" />
            </label>
            {noteErr && <div className="mt-2"><ErrorNotice error={noteErr} /></div>}
            <Button size="sm" className="mt-2" onClick={addNote} disabled={!draft.trim()}>Save note</Button>
            {bookmarks.length > 0 && (
              <div className="mt-5 border-t border-line pt-4">
                <div className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-text-2">Bookmarks</div>
                <div className="flex flex-wrap gap-1.5">
                  {bookmarks.map((b) => <Button key={b} size="sm" variant={b === page ? 'primary' : 'secondary'} onClick={() => goto(b)}>Slide {b}</Button>)}
                </div>
              </div>
            )}
          </Card>
        )}

        {side === 'check' && (
          <Card title="Knowledge check">
            <p className="text-[13px] text-text-2">No knowledge check has been approved for this lecture yet. Questions appear here once an academic reviewer approves them.</p>
            <div className="mt-3"><StatusTag status="approval" /></div>
          </Card>
        )}

        {side === 'tutor' && (
          <Card title="AI Tutor">
            <p className="text-[13px] text-text-2">
              When it is connected, the tutor will answer questions about slide {page}{meta ? ` of "${meta.title}"` : ''}, using only approved course material.
              It is not connected in this preview, so nothing you type here is sent anywhere.
            </p>
            <div className="mt-3"><StatusTag status="planned" /></div>
          </Card>
        )}

        {lec.exercises.length > 0 && (
          <Card title={<span className="inline-flex items-center gap-1.5"><FlaskConical size={15} aria-hidden />Practise in Simulation Lab</span>}>
            <ul className="space-y-2">
              {lec.exercises.map((e) => (
                <li key={e.key} className="flex items-center gap-2 text-[13px]">
                  <span className="flex-1">{e.title}</span>
                  <Button size="sm" variant="go" onClick={() => go(`/lab/practice/${e.key}`)}>Open</Button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Button variant="ghost" onClick={() => go(`/lectures/${lessonId}`)}>Back to the lesson</Button>
      </aside>
      <div className="lecture-print-note hidden">Lecture content cannot be printed. Open the lecture in the JOVLIS portal to view it.</div>
    </div>
  );
}

const flat = (c: Curriculum | null) => (c ? c.levels.flatMap((lv) => lv.modules.flatMap((m) => m.lessons)) : []);
const lessonHref = (l: CurriculumLesson) => (l.lecture_published ? `/lectures/${l.lesson_id}/view` : `/lectures/${l.lesson_id}`);

function LectureHeader({ meta, course, current, go, outline, onOutline }: {
  meta: Lesson | null; course: Curriculum | null; current: string; go: (to: string) => void; outline: boolean; onOutline: () => void;
}) {
  const all = flat(course);
  const i = all.findIndex((l) => l.lesson_id === current);
  const prev = i > 0 ? all[i - 1] : null;
  const next = i >= 0 && i < all.length - 1 ? all[i + 1] : null;
  const usable = (l: CurriculumLesson | null) => !!l && l.state !== 'locked';
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button size="sm" variant="ghost" icon={outline ? PanelLeftClose : PanelLeftOpen} onClick={onOutline} aria-pressed={outline} aria-label={outline ? 'Hide course outline' : 'Show course outline'} />
      <div className="min-w-0 flex-1">
        {meta && <div className="text-[12px] font-semibold uppercase tracking-[0.1em] text-brand-text">Level {meta.level} · {levelName(meta.level)} · Module {meta.module}</div>}
        <h1 className="truncate font-display text-[20px] font-semibold text-text">{meta?.title ?? 'Lecture'}</h1>
      </div>
      <Button size="sm" variant="secondary" icon={ChevronLeft} disabled={!usable(prev)} onClick={() => prev && go(lessonHref(prev))}
        title={prev ? prev.title : undefined}>Previous lesson</Button>
      <Button size="sm" variant="secondary" disabled={!usable(next)} onClick={() => next && go(lessonHref(next))}
        title={next ? (next.state === 'locked' ? 'Locked until this lesson is complete' : next.title) : undefined}>Next lesson<ChevronRight size={15} aria-hidden /></Button>
    </div>
  );
}

function Outline({ course, meta, current, go, onClose }: {
  course: Curriculum | null; meta: Lesson | null; current: string; go: (to: string) => void; onClose: () => void;
}) {
  const level = course?.levels.find((lv) => lv.level === meta?.level);
  const [open, setOpen] = useState<number | null>(null);
  const shown = open ?? meta?.module ?? 1;
  return (
    <nav aria-label="Course outline" className="hidden max-h-[calc(100vh-140px)] overflow-y-auto rounded-[10px] border border-line bg-surface xl:block scroll-thin">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-2">Course outline</div>
          <div className="truncate text-[13px] font-semibold text-text">{level ? `Level ${level.level} · ${level.name}` : 'Loading…'}</div>
        </div>
        <Button size="sm" variant="ghost" icon={PanelLeftClose} onClick={onClose} aria-label="Hide course outline" />
      </div>
      {level?.modules.map((m) => {
        const done = m.lessons.filter((l) => l.state === 'completed').length;
        const isOpen = shown === m.module;
        return (
          <div key={m.module} className="border-b border-line last:border-0">
            <button aria-expanded={isOpen} onClick={() => setOpen(isOpen ? -1 : m.module)} className="flex w-full items-start gap-2 px-4 py-2.5 text-left hover:bg-surface-2">
              <ChevronRight size={14} aria-hidden className={cx('mt-0.5 shrink-0 text-text-2 transition-transform', isOpen && 'rotate-90')} />
              <span className="min-w-0 flex-1 text-[13px]">
                <span className="block font-medium text-text">Module {m.module}{m.title ? `: ${m.title}` : ''}</span>
                <span className="text-[12px] text-text-2">{done} of {m.lessons.length} complete</span>
              </span>
            </button>
            {isOpen && (
              <ul className="pb-2">
                {m.lessons.map((l) => {
                  const here = l.lesson_id === current;
                  const Icon = l.state === 'completed' ? CheckCircle2 : l.state === 'locked' ? Lock : here ? PlayCircle : Circle;
                  return (
                    <li key={l.lesson_id}>
                      <button disabled={l.state === 'locked'} aria-current={here ? 'page' : undefined} onClick={() => go(lessonHref(l))}
                        className={cx('flex w-full items-start gap-2 py-1.5 pl-9 pr-3 text-left text-[13px]', here ? 'bg-[color-mix(in_srgb,var(--brand)_10%,transparent)] font-semibold text-text' : 'text-text-2 hover:text-text disabled:cursor-not-allowed disabled:opacity-60')}>
                        <Icon size={14} aria-hidden className={cx('mt-0.5 shrink-0', l.state === 'completed' && 'text-green-text')} />
                        <span className="min-w-0 flex-1">{l.title}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
    </nav>
  );
}
