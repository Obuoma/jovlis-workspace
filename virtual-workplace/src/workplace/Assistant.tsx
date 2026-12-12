/**
 * Workplace assistant without AI: contextual instructions, a small knowledge base, predefined hints,
 * troubleshooting and the assignment's next step. Deterministic; nothing is sent to an AI provider.
 * The provider-independent AI gateway (src/workplace/aiGateway.ts) is prepared but switched off.
 */
import { useMemo, useState } from 'react';
import { BookOpen, Bot, Lightbulb, Sparkles, Wrench, X } from 'lucide-react';
import { Button } from '../design-system/components/ui';
import { useWorkplace } from './context';
import { SCENARIO } from './scenario';
import { useScenario } from './VaWorkspace';
import { openApp } from './nav';
import { AI_GATEWAY } from './aiGateway';
import { AcademyTab, PlaybookTab, WatchBuildTab, useAssessmentLock } from '../learn/LearnPanel';

const APP_TIPS: Record<string, string[]> = {
  mail: ['Use Reply all to keep everyone on the same thread.', 'Templates insert placeholders such as {{name}} and {{date}}; check them before sending.', '"Schedule meeting" links the new event to this email, so the request and the meeting stay connected.', 'Mail only reaches fictional .example addresses; real addresses are refused.'],
  calendar: ['Switch the time zone in the left panel to see a guest\'s working day.', 'A red banner in the editor means the time clashes with another busy event.', 'Open a meeting to create its agenda or its follow-up tasks.'],
  documents: ['Changes save automatically a second after you stop typing.', 'Use "Save version" before large edits so you can restore later.', 'Choose a Drive folder from the toolbar to file the document.'],
  drive: ['Drag a file onto a folder to move it.', 'Items shared with you as view only cannot be renamed or moved; make a copy instead.', 'Trash keeps items until you delete them forever.'],
  projects: ['Drag cards between columns to change status.', 'A task with unfinished dependencies cannot be marked done.', 'Every follow-up needs a due date and an owner.'],
  crm: ['Search covers names, emails, companies and custom fields.', 'Review Duplicates before importing more contacts.', 'Notes, emails, meetings and tasks all appear in a contact\'s activity history.'],
};
const KB: { q: string; a: string; tags: string }[] = [
  { q: 'How do I schedule a meeting from an email?', a: 'Open the email in Mail and choose "Schedule meeting". The meeting is linked to that email; check for conflicts before saving.', tags: 'meeting schedule email calendar book' },
  { q: 'How do I check someone\'s local time?', a: 'In the event editor, guests in other time zones show their local start and end time under the guest list. You can also change the calendar\'s display time zone.', tags: 'time zone london local' },
  { q: 'Where is my agenda saved?', a: 'Agendas created from a meeting go to Drive / Meetings. You can change the folder from the Documents toolbar.', tags: 'agenda drive folder saved' },
  { q: 'How do I confirm a meeting by email?', a: 'Reply on the original thread (Reply all keeps the executive copied), add the guest, and use the "Meeting confirmation" template if you like.', tags: 'confirm confirmation reply thread' },
  { q: 'How do I create follow-up tasks?', a: 'From the meeting choose "Create follow-up tasks", pick the project and give each task a due date and owner. Or add tasks directly in Projects.', tags: 'task follow up project' },
  { q: 'Why can\'t I send to my real email?', a: 'The Simulation Lab never sends real email. Only fictional addresses ending in .example are accepted, and replies are scripted.', tags: 'send real email gmail blocked' },
  { q: 'My change was undone. Why?', a: 'If the server refuses or you are offline, the change is rolled back so nothing is half-saved. The message at the top explains what happened; try again.', tags: 'error undone failed offline save' },
  { q: 'How do I merge duplicate contacts?', a: 'CRM / Duplicates lists likely matches. Choose the record to keep and select "Merge into selected"; notes, deals and tasks move to it.', tags: 'duplicate merge contact crm' },
  { q: 'How do I import contacts?', a: 'CRM / Contacts / Import. Map the columns; rows with invalid or existing emails are skipped and listed.', tags: 'import csv contacts' },
  { q: 'How do I start again?', a: 'Use Reset on the assignment card. Your Kestrel & Vine records return to the start; the activity history stays.', tags: 'reset start again restart' },
];

const TABS = [['assistant', 'Assistant'], ['academy', 'Academy'], ['playbook', 'Playbook'], ['build', 'Watch & Build']] as const;
type Tab = typeof TABS[number][0];

export function WorkplaceAssistant({ appKey, onClose, assessment: routeAssessment, reviewer = false }: { appKey: string | null; onClose: () => void; assessment?: boolean; reviewer?: boolean }) {
  const ws = useWorkplace();
  // closed for an Assessment page and for any Assessment-mode scenario that is not yet submitted (BUG-17)
  const runLocked = useAssessmentLock();
  const assessment = routeAssessment || runLocked;
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem('jovlis.labPanelTab') as Tab) || 'assistant');
  const choose = (t: Tab) => { setTab(t); localStorage.setItem('jovlis.labPanelTab', t); };
  const scenario = useScenario();
  const [q, setQ] = useState('');
  const next = scenario?.checks.find((c) => !c.passed);
  const step = next ? SCENARIO.steps.find((s) => s.key === next.key) : undefined;
  const hits = useMemo(() => { const w = q.toLowerCase().split(/\W+/).filter((x) => x.length > 2); return w.length ? KB.map((k) => ({ k, s: w.filter((x) => (k.q + ' ' + k.tags).toLowerCase().includes(x)).length })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 3).map((x) => x.k) : []; }, [q]);
  return (
    <aside aria-label="Workplace assistant" data-learn-panel className="hidden w-[330px] shrink-0 flex-col border-l border-line bg-surface lg:flex">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <Sparkles size={16} aria-hidden style={{ color: 'var(--ws)' }} />
        <div className="flex-1 text-[14px] font-semibold">Workplace assistant</div>
        <Button size="sm" variant="ghost" icon={X} onClick={onClose} aria-label="Close assistant" />
      </div>
      <nav className="flex gap-1 overflow-x-auto border-b border-line px-2" aria-label="Panel sections">{TABS.map(([k, label]) => <button key={k} onClick={() => choose(k)} aria-pressed={tab === k} className={`-mb-px shrink-0 border-b-2 px-2 py-1.5 text-[12.5px] ${tab === k ? 'border-brand font-semibold' : 'border-transparent text-text-2'}`}>{label}</button>)}</nav>
      <div className="scroll-thin flex-1 space-y-4 overflow-y-auto p-4 text-[13px]">
        {tab === 'academy' ? (assessment ? <p className="rounded-lg border border-line p-3 text-text-2">Assessment mode: the Academy is closed until you submit, because its step-by-step guides show how graded tasks are done.</p> : <AcademyTab appKey={appKey} reviewer={reviewer} />)
        : tab === 'playbook' ? <PlaybookTab appKey={appKey} reviewer={reviewer} />
        : tab === 'build' ? <WatchBuildTab reviewer={reviewer} />
        : assessment ? <p className="rounded-lg border border-line p-3 text-text-2">Assessment Mode: hints and the knowledge base are switched off. Work from the instructions only.</p> : <>
          {step && ws.status === 'ready' && (
            <section className="rounded-lg bg-[color-mix(in_srgb,var(--gold)_12%,transparent)] p-3">
              <div className="mb-1 flex items-center gap-1.5 font-semibold"><Lightbulb size={14} aria-hidden />Next step in your assignment</div>
              <p>{step.label}</p>
              <p className="mt-1 text-text-2">{SCENARIO.hints[step.key]}</p>
              <Button size="sm" className="mt-2" onClick={() => openApp(step.app === 'mail' && next?.key === 'calendar' ? 'calendar' : step.app)}>Go to {step.app}</Button>
            </section>
          )}
          {appKey && APP_TIPS[appKey] && (
            <section><div className="mb-1 flex items-center gap-1.5 font-semibold"><Wrench size={14} aria-hidden />Tips for this application</div><ul className="list-disc space-y-1 pl-5 text-text-2">{APP_TIPS[appKey].map((t) => <li key={t}>{t}</li>)}</ul></section>
          )}
          <section>
            <div className="mb-1 flex items-center gap-1.5 font-semibold"><BookOpen size={14} aria-hidden />Knowledge base</div>
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search help, e.g. confirm meeting" aria-label="Search the knowledge base" className="h-9 w-full rounded-md border border-line bg-surface-2 px-3 text-[13px] outline-none focus:border-brand" />
            <ul className="mt-2 space-y-2">{(hits.length ? hits : q ? [] : KB.slice(0, 4)).map((k) => <li key={k.q} className="rounded-md border border-line p-2.5"><div className="font-medium">{k.q}</div><p className="mt-0.5 text-text-2">{k.a}</p></li>)}</ul>
            {q && hits.length === 0 && <p className="mt-2 text-text-2">No article matches. Try other words, or ask your fictional manager by email.</p>}
          </section>
        </>}
        {tab === 'assistant' && <section className="rounded-lg border border-dashed border-line p-3 text-text-2">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-text"><Bot size={14} aria-hidden />AI help: {AI_GATEWAY.enabled ? 'on' : 'not connected yet'}</div>
          This guidance is scripted. Live AI help will use a provider-independent gateway with a cap of ${AI_GATEWAY.monthlyCapUsd} per student per month, and will never complete graded work for you.
        </section>}
      </div>
    </aside>
  );
}
