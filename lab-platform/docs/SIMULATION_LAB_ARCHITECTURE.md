# Simulation Lab architecture

System-wide view: ARCHITECTURE.md.

## Shape

```
Browser (portal /lab, React)            Supabase (one project per environment)
  LabApi interface  ── HTTPS RPC ──▶   public.lab_*  (SECURITY DEFINER, search_path='')
  ├─ SupabaseLabApi (real)                 │  every call: auth.uid() → lab_private.gate(...)
  └─ MockLabApi (offline/tests)            ▼
                                       lab_private  (authorize, entitlements, validators, billing)
                                       lab_registry (curriculum, apps, features, plans)
                                       lab          (student data, events, audit)
```

- **One identity.** Students use the existing Supabase Auth users. There is no second login system.
- **Server decides access.** The browser only renders `{ ok, error: { reason, message } }` envelopes. Hiding a button is never the control.
- **Not exposed to the Data API.** The `lab_registry`, `lab` and `lab_private` schemas are not in the exposed schema list. RLS is enabled with no policies, so direct table access is denied by default.
- **Denials are recorded.** Protected RPCs return an error envelope rather than raising, so the audit row written by `gate` is committed.
- **Events.** Every state change emits a `lab.domain_events` row (lesson.completed, practice.started/submitted/reset, contact.created/updated, competency.achieved, billing.*). Validators read events, for example "a lifecycle stage actually changed".
- **Curriculum versions.** Students only see the single `published` version. Imported content stays `draft` until it is reviewed. Dev has a separate published **test fixture** flagged `is_test_fixture`.

## Frontend

`virtual-workplace/` is Vite + React + TypeScript + Tailwind 4. It contains a hash router and an app shell (sidebar, top bar, right context panel, Ctrl/Cmd+K palette), with pages for the dashboard, lab home, lesson, CRM practice, the 39-app catalogue and the design gallery. `createLabApi()` uses Supabase when `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are set, and the offline mock otherwise.

The production target is the existing portal (Next.js, source not yet located). The plan is to move the `design-system` and `lab` folders into the portal as a route group, not to run a separate app. See ADR 0003.

## Decisions

See `adr/`.
