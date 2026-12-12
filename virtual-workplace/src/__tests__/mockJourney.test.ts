import { MockLabApi, FIXTURE } from '../lab/mockApi';
import type { Result } from '../lab/api';

function ok<T>(r: Result<T>) { if (!r.ok) throw new Error(`${r.error.reason}: ${r.error.message}`); return r; }

describe('Phase 1F journey (offline mock mirrors the server rules)', () => {
  it('beginner CRM student: lesson → practice → create → update → submit → competency', async () => {
    const api = new MockLabApi();
    const locked = await api.startPractice('crm.contact_types.v1', 'guided');
    expect(locked.ok).toBe(false);
    if (!locked.ok) { expect(locked.error.reason).toBe('lesson_incomplete'); expect(locked.error.required_lesson?.id).toBe('crm-operations-m1-l4'); }
    expect(api.audit.length).toBe(1);

    const skip = await api.completeLesson('crm-operations-m1-l4');
    expect(!skip.ok && skip.error.reason).toBe('prerequisites_missing');
    for (const l of FIXTURE.slice(0, 4)) ok(await api.completeLesson(l.id));

    const s = ok(await api.startPractice('crm.contact_types.v1', 'guided'));
    const bad = await api.createContact(s.session_id, { first: 'Ada', last: 'Okafor', email: 'ada@gmail.com', stage: 'lead' });
    expect(!bad.ok && bad.error.reason).toBe('invalid_email');
    const c = ok(await api.createContact(s.session_id, { first: 'Ada', last: 'Okafor', email: 'ada@harbourline.example', stage: 'lead' }));
    const dup = await api.createContact(s.session_id, { first: 'A', last: 'O', email: 'ADA@harbourline.example', stage: 'lead' });
    expect(!dup.ok && dup.error.reason).toBe('duplicate_email');

    const u = ok(await api.updateContact(c.contact.id, 1, { stage: 'prospect' }));
    expect(u.contact.version).toBe(2);
    const stale = await api.updateContact(c.contact.id, 1, { stage: 'customer' });
    expect(!stale.ok && stale.error.reason).toBe('version_conflict');

    const sub = ok(await api.submitPractice(s.session_id));
    expect(sub.passed).toBe(true);
    expect(sub.checks.every((x) => x.passed)).toBe(true);
    expect(sub.competency?.newly_achieved).toBe(true);
    expect(sub.competency?.provisional).toBe(true);
    const again = await api.submitPractice(s.session_id);
    expect(!again.ok && again.error.reason).toBe('session_closed');

    const d = ok(await api.dashboard());
    expect(d.completed_lessons).toHaveLength(4);
    expect(d.competencies).toHaveLength(1);
  });

  it('never auto-completes lessons and free practice never grants competencies', async () => {
    const api = new MockLabApi();
    for (const l of FIXTURE.slice(0, 4)) ok(await api.completeLesson(l.id));
    expect(api.completed.has('crm-operations-m1-l5')).toBe(false);
    const s = ok(await api.startPractice('crm.contact_types.v1', 'free'));
    const c = ok(await api.createContact(s.session_id, { first: 'B', last: 'C', email: 'b@kestrel.example', stage: 'lead' }));
    ok(await api.updateContact(c.contact.id, 1, { stage: 'customer' }));
    const sub = ok(await api.submitPractice(s.session_id));
    expect(sub.passed).toBe(true);
    expect(sub.competency).toBeNull();
    expect(api.competencies.size).toBe(0);
  });

  it('denies inactive, unenrolled and signed-out students', async () => {
    expect(new MockLabApi({ signedIn: true, active: false, plan: 'starter', programmes: ['CR'] }).authorize('crm.contacts')).toMatchObject({ allowed: false, reason: 'subscription_inactive' });
    expect(new MockLabApi({ signedIn: true, active: true, plan: 'starter', programmes: ['VA'] }).authorize('crm.contacts')).toMatchObject({ allowed: false, reason: 'not_enrolled' });
    expect(new MockLabApi({ signedIn: false, active: true, plan: 'starter', programmes: ['CR'] }).authorize('crm.contacts')).toMatchObject({ allowed: false, reason: 'not_signed_in' });
    expect(new MockLabApi().authorize('mail.compose')).toMatchObject({ allowed: false, reason: 'feature_not_mapped' });
  });

  it('Mastery does not auto-unlock features', async () => {
    const api = new MockLabApi({ signedIn: true, active: true, plan: 'mastery', programmes: [] });
    expect(api.authorize('crm.contacts')).toMatchObject({ allowed: false, reason: 'lesson_incomplete' });
  });

  it('reset removes only that attempt\'s contacts', async () => {
    const api = new MockLabApi();
    for (const l of FIXTURE.slice(0, 4)) ok(await api.completeLesson(l.id));
    const a = ok(await api.startPractice('crm.contact_types.v1', 'guided'));
    const b = ok(await api.startPractice('crm.contact_types.v1', 'guided'));
    ok(await api.createContact(a.session_id, { first: 'A', last: 'A', email: 'a@x.example', stage: 'lead' }));
    ok(await api.createContact(b.session_id, { first: 'B', last: 'B', email: 'b@x.example', stage: 'lead' }));
    expect(ok(await api.resetPractice(a.session_id)).removed_contacts).toBe(1);
    expect(ok(await api.listContacts()).contacts).toHaveLength(1);
  });
});
