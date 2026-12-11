import { AppShell } from './design-system/shell/AppShell';
import { NAV } from './design-system/shell/Sidebar';
import { useHashRoute } from './prototype/router';
import { useLab } from './lab/LabContext';
import { Dashboard } from './prototype/pages/Dashboard';
import { LabHome } from './prototype/pages/LabHome';
import { LessonView } from './prototype/pages/LessonView';
import { LectureViewer } from './prototype/pages/LectureViewer';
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
  let title = LABELS[route] ?? 'JOVLIS';
  let page;
  if (route === '/dashboard') page = <Dashboard go={go} />;
  else if (route === '/lab') page = <LabHome go={go} />;
  else if (route.startsWith('/lab/lesson/')) { title = 'Lesson'; page = <LessonView id={decodeURIComponent(route.slice(12))} go={go} />; }
  else if (route.startsWith('/lab/lecture/')) { title = 'Lecture'; page = <LectureViewer lessonId={decodeURIComponent(route.slice(13))} go={go} />; }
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
