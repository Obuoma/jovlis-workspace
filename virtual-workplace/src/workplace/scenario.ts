/**
 * The executive meeting scenario (Joy's section 17). The same checks run on the server
 * (public.lab_ws_scenario_check) for the hosted Lab; this copy serves the offline build and tests.
 */
import type { Activity, Rec, ScenarioResult } from './store';
import { partsIn, type CalEvent, type Doc, type Email, type Task } from './model';

export const SCENARIO = {
  key: 'va.exec_meeting',
  title: 'Schedule a meeting for the Managing Director',
  brief: 'Amara Okafor, Managing Director, has emailed you asking for a meeting with Daniel Reyes of Northwind Logistics. Handle the request end to end.',
  steps: [
    { key: 'calendar', label: 'Read the request in Mail, then check the calendar for next Tuesday and Wednesday afternoons.', app: 'mail' },
    { key: 'meeting', label: 'Schedule a 45-minute meeting with Daniel from the email (Mail: "Schedule meeting") in a free slot inside the window.', app: 'calendar' },
    { key: 'conflict', label: 'Make sure it does not clash with anything already in the calendar.', app: 'calendar' },
    { key: 'agenda', label: 'Create the agenda from the meeting (Calendar: "Create agenda") and write at least a few lines.', app: 'documents' },
    { key: 'drive', label: 'Keep the agenda in Drive under Meetings.', app: 'drive' },
    { key: 'confirm', label: 'Reply on the same thread to Daniel, copying Amara, to confirm the time (simulated; nothing leaves the Lab).', app: 'mail' },
    { key: 'tasks', label: 'Create at least two follow-up tasks with due dates on the Northwind Partnership project.', app: 'projects' },
  ],
  hints: {
    calendar: 'Open Calendar and switch to next week. Look for the purple and teal blocks on Tuesday and Wednesday.',
    meeting: 'Tuesday 15:30 to 16:15 and Wednesday 14:00 to 14:45 are both free. 16:00 to 16:30 on Wednesday is too short.',
    conflict: 'The red conflict banner in the event editor tells you when a time overlaps another event.',
    agenda: 'Open the meeting in Calendar and choose "Create agenda". The meeting agenda template is filled in for you.',
    drive: 'Documents created from a meeting are saved to Drive / Meetings. If you moved it, move it back from Drive.',
    confirm: 'Open the original email, choose Reply all or Reply, and make sure Daniel is in To and Amara in To or Cc.',
    tasks: 'Use "Create follow-up tasks" on the meeting, or add tasks in Projects / Northwind Partnership with due dates.',
  } as Record<string, string>,
};

export function evaluateScenario(records: Rec[], activity: Activity[]): ScenarioResult {
  const live = records.filter((r) => !r.deleted);
  const req = live.find((r) => r.seed_key === 'va.mail.request') as Rec<Email> | undefined;
  const proj = live.find((r) => r.seed_key === 'va.project.northwind');
  const folder = live.find((r) => r.seed_key === 'va.folder.meetings');
  if (!req || !req.data.scenario) return { started: false, meeting_id: null, checks: [] };
  const w = req.data.scenario;
  const lower = (x: string) => x.toLowerCase();
  const seededAt = activity.filter((a) => a.type === 'workplace.seeded').map((a) => a.at).sort().pop() ?? '';
  const viewed = activity.some((a) => a.type === 'calendar.viewed' && a.at >= seededAt);
  const meeting = (live.filter((r) => r.kind === 'event' && !r.seed_key && (r.data as unknown as CalEvent).source_record === req.id) as Rec<CalEvent>[])
    .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  let cMeeting = false, cFree = false, cAgenda = false, cDrive = false, cConfirm = false, cTasks = 0;
  if (meeting) {
    const m = meeting.data;
    const s = partsIn(m.start, w.tz), e = partsIn(m.end, w.tz);
    const mins = (new Date(m.end).getTime() - new Date(m.start).getTime()) / 60000;
    const hm = (x: { hour: number; minute: number }) => `${String(x.hour).padStart(2, '0')}:${String(x.minute).padStart(2, '0')}`;
    cMeeting = m.attendees.map(lower).includes(lower(w.guest_email)) && mins === w.minutes && w.dates.includes(s.date) && hm(s) >= w.from && hm(e) <= w.to && e.date === s.date;
    cFree = !live.some((o) => o.kind === 'event' && o.id !== meeting.id && ((o.data as unknown as CalEvent).busy ?? true)
      && new Date((o.data as unknown as CalEvent).start) < new Date(m.end) && new Date((o.data as unknown as CalEvent).end) > new Date(m.start));
    const docs = live.filter((r) => r.kind === 'doc' && (r.data as unknown as Doc).event_id === meeting.id) as Rec<Doc>[];
    cAgenda = docs.some((d) => (d.data.text ?? '').length >= 80);
    cDrive = !!folder && docs.some((d) => d.data.folder_id === folder.id);
    cConfirm = live.some((r) => {
      if (r.kind !== 'email') return false;
      const em = r.data as unknown as Email;
      const to = [...em.to, ...em.cc].map(lower);
      return em.folder === 'sent' && em.thread_id === req.data.thread_id && to.includes(lower(w.guest_email)) && to.includes(lower(w.exec_email));
    });
    cTasks = live.filter((r) => r.kind === 'task' && !r.seed_key && proj && (r.data as unknown as Task).project_id === proj.id && !!(r.data as unknown as Task).due).length;
  }
  return {
    started: true, meeting_id: meeting?.id ?? null,
    checks: [
      { key: 'calendar', label: 'Checked the calendar before scheduling', passed: viewed },
      { key: 'meeting', label: 'Meeting scheduled from the request: right guest, length and time window', passed: cMeeting },
      { key: 'conflict', label: 'No clash with anything else in the calendar', passed: cMeeting && cFree },
      { key: 'agenda', label: 'Agenda document created for the meeting', passed: cAgenda },
      { key: 'drive', label: 'Agenda saved in Drive under Meetings', passed: cDrive },
      { key: 'confirm', label: 'Confirmation sent to the executive and the guest in the same thread', passed: cConfirm },
      { key: 'tasks', label: 'At least two dated follow-up tasks on the Northwind project', passed: cTasks >= 2, observed: cTasks },
    ],
  };
}
