import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { PreferencesProvider } from '../design-system/theme';
import { LabProvider } from '../lab/LabContext';
import { MockLabApi } from '../lab/mockApi';
import { LectureViewer } from '../prototype/pages/LectureViewer';
import type { PreferenceStore } from '../design-system/preferences';
import { DEFAULT_PREFERENCES } from '../design-system/preferences';

const memStore: PreferenceStore = { load: () => ({ ...DEFAULT_PREFERENCES }), save: () => undefined };
const wrap = (api: MockLabApi) => render(
  <PreferencesProvider store={memStore}><LabProvider api={api}><LectureViewer lessonId="crm-operations-m1-l4" go={() => undefined} /></LabProvider></PreferencesProvider>,
);
const LESSON = 'crm-operations-m1-l4';

describe('lecture protection rules (offline mock mirrors the server)', () => {
  it('open returns a view session and watermark but never a file location', async () => {
    const r = await new MockLabApi().openLecture(LESSON);
    if (!r.ok) throw new Error('should open');
    expect(r.download_allowed).toBe(false);
    expect(Object.keys(r)).not.toContain('path');
    expect(Object.keys(r)).not.toContain('bucket');
    expect(Object.keys(r)).not.toContain('url');
    expect(r.watermark.student_id).toMatch(/^JV-/);
  });

  it('every slide image carries the personal watermark', async () => {
    const api = new MockLabApi();
    const r = await api.openLecture(LESSON);
    if (!r.ok) throw new Error('should open');
    const s = await api.lectureSlide(r.view_session, 1);
    if (!s.ok) throw new Error('slide should load');
    const svg = decodeURIComponent(s.url);
    expect(svg).toContain('Licensed to: Prototype Student');
    expect(svg).toContain('JV-PROTOTYPE');
    expect(svg).toContain('Personal educational use only');
  });

  it('refuses made-up sessions and slides outside the deck', async () => {
    const api = new MockLabApi();
    const r = await api.openLecture(LESSON);
    if (!r.ok) throw new Error('should open');
    const fake = await api.lectureSlide('00000000-0000-4000-8000-ffffffffffff', 1);
    expect(fake.ok ? '' : fake.error.reason).toBe('invalid_session');
    const out = await api.lectureSlide(r.view_session, 99);
    expect(out.ok ? '' : out.error.reason).toBe('no_such_slide');
  });

  it('a student outside the programme cannot open it', async () => {
    const r = await new MockLabApi({ signedIn: true, active: true, plan: 'starter', programmes: ['VA'] }).openLecture(LESSON);
    expect(r.ok ? '' : r.error.reason).toBe('not_entitled');
  });

  it('expiry cuts off the next slide and revokes the session', async () => {
    const api = new MockLabApi();
    const r = await api.openLecture(LESSON);
    if (!r.ok) throw new Error('should open');
    api.profile.active = false;
    const s = await api.lectureSlide(r.view_session, 2);
    expect(s.ok ? '' : s.error.reason).toBe('not_entitled');
    api.profile.active = true;
    const again = await api.lectureSlide(r.view_session, 2);
    expect(again.ok ? '' : again.error.reason).toBe('session_revoked');
  });

  it('rapid bulk requests are rate limited', async () => {
    const api = new MockLabApi();
    api.slidesPerMinute = 5;
    const r = await api.openLecture(LESSON);
    if (!r.ok) throw new Error('should open');
    for (let n = 1; n <= 5; n++) await api.lectureSlide(r.view_session, n);
    const s = await api.lectureSlide(r.view_session, 6);
    expect(s.ok ? '' : s.error.reason).toBe('rate_limited');
  });

  it('resume position, bookmarks and private notes are kept', async () => {
    const api = new MockLabApi();
    const r = await api.openLecture(LESSON);
    if (!r.ok) throw new Error('should open');
    await api.saveLectureState(r.document_id, 3, [2, 3]);
    await api.addLectureNote(r.document_id, 3, 'Revisit this');
    const back = await api.openLecture(LESSON);
    if (!back.ok) throw new Error('should open');
    expect(back.last_page).toBe(3);
    expect(back.bookmarks).toEqual([2, 3]);
    expect(back.notes.map((n) => n.body)).toEqual(['Revisit this']);
  });
});

describe('secure lecture viewer', () => {
  it('shows a slide, navigates with keys and offers no download or print', async () => {
    wrap(new MockLabApi());
    expect(await screen.findByAltText('Lecture slide 1 of 8')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(await screen.findByAltText('Lecture slide 2 of 8')).toBeTruthy();
    expect(screen.getByText('Slide 2 of 8')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /download|print|export/i })).toBeNull();
    expect(screen.queryByRole('link', { name: /download/i })).toBeNull();
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('blocks the context menu on the slide', async () => {
    wrap(new MockLabApi());
    const img = await screen.findByAltText('Lecture slide 1 of 8');
    const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    img.parentElement!.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });

  it('bookmarks a slide and saves a private note', async () => {
    const api = new MockLabApi();
    wrap(api);
    await screen.findByAltText('Lecture slide 1 of 8');
    fireEvent.click(screen.getByRole('button', { name: 'Bookmark' }));
    expect(screen.getByRole('button', { name: 'Bookmarked' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Add a note'), { target: { value: 'Key definition here' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    expect(await screen.findByText('Key definition here')).toBeTruthy();
    await waitFor(() => expect([...api.lectureState.values()][0]?.bookmarks).toEqual([1]), { timeout: 2000 });
  });

  it('shows the honest limitation and no invented knowledge check', async () => {
    wrap(new MockLabApi());
    await screen.findByAltText('Lecture slide 1 of 8');
    expect(screen.getByText(/No website can fully stop screenshots/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /Check/ }));
    expect(screen.getByText(/No knowledge check has been approved/)).toBeTruthy();
    fireEvent.click(screen.getByRole('tab', { name: /AI Tutor/ }));
    expect(screen.getByText(/not connected in this preview/)).toBeTruthy();
  });

  it('explains when the plan does not include the lecture', async () => {
    render(<PreferencesProvider store={memStore}><LabProvider api={new MockLabApi({ signedIn: true, active: true, plan: 'starter', programmes: ['VA'] })}>
      <LectureViewer lessonId={LESSON} go={() => undefined} /></LabProvider></PreferencesProvider>);
    expect(await screen.findByText('Not included in your plan')).toBeTruthy();
  });
});

describe('lectures live in the Learning area', () => {
  it('Lecture Materials lists the lessons with View lecture and a Simulation Lab link where practice exists', async () => {
    const { LectureMaterials } = await import('../prototype/pages/LectureMaterials');
    const seen: string[] = [];
    render(<PreferencesProvider store={memStore}><LabProvider api={new MockLabApi()}><LectureMaterials go={(to) => seen.push(to)} /></LabProvider></PreferencesProvider>);
    const buttons = await screen.findAllByRole('button', { name: 'View lecture' });
    expect(buttons.length).toBe(5);
    fireEvent.click(buttons[3]);
    expect(seen.pop()).toBe('/lectures/crm-operations-m1-l4/view');
    expect(screen.getAllByRole('button', { name: 'Practise in Simulation Lab' }).length).toBe(1);
  });

  it('a student outside the programme sees no lessons', async () => {
    const r = await new MockLabApi({ signedIn: true, active: true, plan: 'starter', programmes: ['VA'] }).myLessons();
    expect(r.ok && r.lessons.length).toBe(0);
  });
});
