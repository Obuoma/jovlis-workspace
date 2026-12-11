import { AppShell } from './design-system/shell/AppShell';
import { NAV } from './design-system/shell/Sidebar';
import { useHashRoute } from './prototype/router';
import { useLab } from './lab/LabContext';
import { Dashboard } from './prototype/pages/Dashboard';
import { LabHome } from './prototype/pages/LabHome';
import { LessonView } from './prototype/pages/LessonView';
import { LectureViewer } from './prototype/pages/LectureViewer';
import { LectureMaterials } from './prototype/pages/LectureMaterials';
import { useEffect } from 'react';
import { usePreferences } from './design-system/theme';
import { CrmPractice } from './prototype/pages/CrmPractice';
import { Catalogue } from './prototype/pages/Catalogue';
import { DesignGallery } from './prototype/pages/DesignGallery';
import { Placeholder } from './prototype/pages/Placeholder';
import { Achievements } from './prototype/pages/Achievements';
import { Community } from './prototype/pages/Community';
import { AdminIntegrations } from './prototype/pages/AdminIntegrations';

const LABELS = Object.fromEntries(NAV.flatMap((g) => g.items.map((i) => [i.to, i.label])));

export function App() {
  const [route, go] = useHashRoute();
  const api = useLab();
  const { prefs, setPref } = usePreferences();
  // Lessons and lectures live in the Learning area; old /lab/lesson and /lab/lecture links still resolve.
  const lm = /^\/(?:lectures|lab\/lesson|lab\/lecture)\/([^/]+)(\/view)?$/.exec(route);
  const lessonParam = lm ? decodeURIComponent(lm[1]) : null;
  const lecture = lessonParam && (lm![2] || route.startsWith('/lab/lecture/')) ? lessonParam : null;
  const lesson = lessonParam && !lecture ? lessonParam : null;
  // Learning pages switch the top bar to Learning mode; Simulation Lab and workplace pages to Working mode.
  const section = NAV.find((g) => g.items.some((i) => route === i.to || route.startsWith(i.to + '/')))?.section;
  const wantMode = section === 'Workplace' ? 'working' : section === 'Learning' ? 'learning' : null;
  useEffect(() => { if (wantMode && prefs.mode !== wantMode) setPref('mode', wantMode); }, [wantMode]); // eslint-disable-line react-hooks/exhaustive-deps
  let title = LABELS[route] ?? 'JOVLIS';
  let page;
  if (route === '/dashboard') page = <Dashboard go={go} />;
  else if (route === '/lab') page = <LabHome go={go} />;
  else if (route === '/lectures') page = <LectureMaterials go={go} />;
  else if (lecture) { title = 'Lecture'; page = <LectureViewer lessonId={lecture} go={go} />; }
  else if (lesson) { title = 'Lesson'; page = <LessonView id={lesson} go={go} />; }
  else if (route.startsWith('/lab/practice/')) { title = 'CRM practice'; page = <CrmPractice exercise={decodeURIComponent(route.slice(14))} go={go} />; }
  else if (route === '/catalogue') page = <Catalogue />;
  else if (route === '/certificates') page = <Achievements />;
  else if (route === '/community') page = <Community />;
  else if (route === '/admin/integrations') { title = 'Integration overview'; page = <AdminIntegrations />; }
  else if (route === '/design-system') { title = 'Design system'; page = <DesignGallery />; }
  else page = <Placeholder title={title} />;
  const footer = api.kind === 'mock'
    ? <div className="px-2.5 pb-1 text-[11px] text-text-2">Offline prototype data</div>
    : <div className="px-2.5 pb-1 text-[11px] text-text-2">Connected to development lab</div>;
  return (
    <AppShell route={route} go={go} title={title} footer={footer}
      actions={[
        { id: 'ds', label: 'Open design system gallery', group: 'Actions', run: () => go('/design-system') },
        { id: 'integrations', label: 'Open integration overview (administrators)', group: 'Actions', run: () => go('/admin/integrations') },
      ]}>
      {page}
    </AppShell>
  );
}
