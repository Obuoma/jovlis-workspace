import { MockLabApi, FIXTURE } from '../lab/mockApi';
import type { Result } from '../lab/api';

function ok<T>(r: Result<T>) { if (!r.ok) throw new Error(`${r.error.reason}: ${r.error.message}`); return r; }

async function passPractice(api: MockLabApi) {
  for (const l of FIXTURE.slice(0, 4)) ok(await api.completeLesson(l.id));
  const s = ok(await api.startPractice('crm.contact_types.v1', 'guided'));
  const c = ok(await api.createContact(s.session_id, { first: 'Ada', last: 'Okafor', email: 'ada@harbourline.example', stage: 'lead' }));
  ok(await api.updateContact(c.contact.id, 1, { stage: 'prospect' }));
  ok(await api.submitPractice(s.session_id));
}

describe('credentials (demo A, offline mock)', () => {
  it('a paid plan alone earns nothing', async () => {
    const api = new MockLabApi({ signedIn: true, active: true, plan: 'mastery', programmes: [] });
    expect(ok(await api.myCredentials()).credentials).toHaveLength(0);
  });

  it('badge is queued after the competency and reads issued only after confirmation', async () => {
    const api = new MockLabApi();
    await passPractice(api);
    const first = ok(await api.myCredentials());
    expect(first.credentials[0].status).toBe('pending_issuance');
    ok(await api.myCredentials());
    expect(api.outbox.filter((r) => r.topic === 'ghl.credential.issue')).toHaveLength(1);

    api.deliverMockIntegration(false); // request accepted, no confirmation yet
    expect(ok(await api.myCredentials()).credentials[0].status).toBe('pending_issuance');

    api.badge.status = 'pending_issuance';
    api.outbox.forEach((r) => { r.status = 'pending'; });
    api.deliverMockIntegration(true);
    const done = ok(await api.myCredentials()).credentials[0];
    expect(done.status).toBe('issued');
    expect(done.verification).toBe('confirmed_by_webhook');
  });
});

describe('community (demo E, offline mock)', () => {
  it('grants general and own programme hub only, after delivery', async () => {
    const api = new MockLabApi();
    const before = ok(await api.myCommunities());
    expect(before.groups.find((g) => g.key === 'hub-cr')?.status).toBe('pending_grant');
    api.deliverMockIntegration();
    const after = ok(await api.myCommunities());
    const st = (k: string) => after.groups.find((g) => g.key === k)?.status;
    expect(st('hub-cr')).toBe('active');
    expect(st('student-community')).toBe('active');
    expect(st('hub-va')).toBe('not_member');
    expect(st('alumni')).toBe('not_member');
  });

  it('expired subscription ends programme hub access', async () => {
    const api = new MockLabApi();
    await api.myCommunities(); api.deliverMockIntegration();
    api.profile.active = false;
    const r = ok(await api.myCommunities());
    expect(r.groups.find((g) => g.key === 'hub-cr')?.status).toBe('revoked');
  });
});

describe('integration overview', () => {
  it('is refused for students and shown to admins', async () => {
    const student = await new MockLabApi().integrationOverview();
    expect(!student.ok && student.error.reason).toBe('forbidden');
    const admin = ok(await new MockLabApi({ signedIn: true, active: true, plan: 'starter', programmes: ['CR'], role: 'admin' }).integrationOverview());
    expect(admin.adapter).toBe('mock');
  });
});
