/**
 * Demonstration student for the offline preview. Every figure it produces is DEMONSTRATION DATA and the
 * shell says so on every page. Progress is created by calling the same mock rules a real student would
 * go through (lesson completion, a practice submission), so the screens show consistent states.
 */
import { MockLabApi, FIXTURE } from './mockApi';
import { programmeLessons } from './curriculum';

export const DEMO_STUDENT = { name: 'Amara Nwosu', note: 'Demonstration student (fictional)' };

export async function seedDemo(api: MockLabApi): Promise<void> {
  // CRM: four modules of Level 1 done, the practical exercise passed.
  for (const l of FIXTURE.slice(0, 4)) await api.completeLesson(l.id);
  const s = await api.startPractice('crm.contact_types.v1', 'guided');
  if (s.ok) {
    const c = await api.createContact(s.session_id, { first: 'Tunde', last: 'Bakare', email: 'tunde@harbourline.example', stage: 'lead' });
    if (c.ok) await api.updateContact(c.contact.id, c.contact.version, { stage: 'prospect' });
    await api.submitPractice(s.session_id);
  }
  const crm = programmeLessons('CR').filter((l) => l.lv === 1).sort((a, b) => a.m - b.m || a.n - b.n);
  for (const l of crm.slice(0, 17)) await api.completeLesson(l.id);
  // Automation & AI: first module under way.
  const ai = programmeLessons('AI').filter((l) => l.lv === 1).sort((a, b) => a.m - b.m || a.n - b.n);
  for (const l of ai.slice(0, 3)) await api.completeLesson(l.id);
  await api.myCredentials();
  await api.myCommunities();
}

export function createDemoApi(): MockLabApi {
  return new MockLabApi({ signedIn: true, active: true, plan: 'expert', programmes: ['CR', 'AI', 'DM'], role: 'admin', name: DEMO_STUDENT.name });
}
