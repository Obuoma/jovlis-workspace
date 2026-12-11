import { AppShell } from './design-system/shell/AppShell';
import { NAV, activeNav } from './design-system/shell/Sidebar';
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
import { AdminDashboard } from './prototype/pages/AdminDashboard';
import { LearningPath } from './prototype/pages/LearningPath';
import { ProgrammesIndex, ProgrammeDashboard } from './prototype/pages/Programmes';
import { PROGRAMMES, programme, type ProgrammeCode } from './prototype/registry';
import { Card, EmptyState } from './design-system/components/ui';
import { Presentation } from 'lucide-react';

const isCode = (c: string): c is ProgrammeCode => PROGRAMMES.some((p) => p.code === c);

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
  const nav = activeNav(route);
  const section = nav && NAV.find((g) => g.items.includes(nav))?.section;
  const wantMode = section === 'Workplace' ? 'working' : section === 'Learning' ? 'learning' : null;
  useEffect(() => { if (wantMode && prefs.mode !== wantMode) setPref('mode', wantMode); }, [wantMode]); // eslint-disable-line react-hooks/exhaustive-deps
  let title = nav?.label ?? 'JOVLIS';
  const pm = /^\/programmes\/([A-Z]{2})$/.exec(route);
  const learn = /^\/learning(?:\/([A-Z]{2}))?$/.exec(route);
  const ach = /^\/achievements(?:\/([a-z]+))?$/.exec(route);
  let page;
  if (route === '/dashboard') page = <Dashboard go={go} />;
  else if (route === '/programmes') page = <ProgrammesIndex go={go} />;
  else if (pm && isCode(pm[1])) { title = programme(pm[1]).workspace; page = <ProgrammeDashboard code={pm[1]} go={go} />; }
  else if (learn) page = <LearningPath code={learn[1]} go={go} />;
  else if (route === '/lab') page = <LabHome go={go} />;
  else if (route === '/lectures') page = <LectureMaterials go={go} />;
  else if (lecture) { title = 'Lecture'; page = <LectureViewer lessonId={lecture} go={go} />; }
  else if (lesson) { title = 'Lesson'; page = <LessonView id={lesson} go={go} />; }
  else if (route.startsWith('/lab/practice/')) { title = 'CRM practice'; page = <CrmPractice exercise={decodeURIComponent(route.slice(14))} go={go} />; }
  else if (route === '/catalogue') page = <Catalogue />;
  else if (ach) page = <Achievements tab={ach[1] ?? ''} go={go} />;
  else if (route === '/certificates') { title = 'Achievements'; page = <Achievements tab="certificates" go={go} />; }
  else if (route === '/community') page = <Community />;
  else if (route === '/admin') { title = 'Administration'; page = <AdminDashboard go={go} />; }
  else if (route === '/admin/integrations') { title = 'Integration overview'; page = <AdminIntegrations />; }
  else if (route === '/admin/lecture-studio') { title = 'Lecture Design Studio'; page = <Card><EmptyState icon={Presentation} title="Lecture Design Studio" body="The studio is being built in the lecture presentations workstream and is reviewed there. It will be linked here once Joy approves a design." /></Card>; }
  else if (route === '/design-system') { title = 'Design system'; page = <DesignGallery />; }
  else page = <Placeholder title={title} />;
  const banner = api.kind === 'mock' && (
    <div role="note" className="mb-6 rounded-lg border border-[color-mix(in_srgb,var(--gold)_55%,transparent)] bg-[color-mix(in_srgb,var(--gold)_10%,transparent)] px-4 py-2.5 text-[13px] text-text">
      <strong className="font-semibold">Demonstration data.</strong> This preview runs offline with a fictional student. Progress, practice and test credentials are generated for review and are not real records.
    </div>
  );
  const footer = api.kind === 'mock'
    ? <div className="px-2.5 pb-1 text-[11px] text-text-2">Offline prototype data</div>
    : <div className="px-2.5 pb-1 text-[11px] text-text-2">Connected to development lab</div>;
  return (
    <AppShell route={route} go={go} title={title} footer={footer}
      actions={[
        { id: 'ds', label: 'Open design system gallery', group: 'Actions', run: () => go('/design-system') },
        { id: 'admin', label: 'Open administration dashboard', group: 'Actions', run: () => go('/admin') },
        { id: 'integrations', label: 'Open integration overview (administrators)', group: 'Actions', run: () => go('/admin/integrations') },
      ]}>
      {banner}
      {page}
    </AppShell>
  );
}
