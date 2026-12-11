# Application registry

There is one shared set of **39 applications** for all programmes. It is stored in `lab_registry.applications`, and the UI mirrors it in `virtual-workplace/src/prototype/registry.ts`. The keys match the curriculum after alias normalisation.

| Group | Applications |
|---|---|
| Communication | mail, calendar, meetings, voice, booking, connect |
| Sales and customers | crm, prospect, enrich, verify, outreach, helpdesk |
| Marketing and commerce | ads, social, seo, email_marketing, funnel, website_builder, creative, pixel, tag_manager, forms, commerce |
| Data and research | analytics, sheets, database_studio, research, finance |
| Automation and AI | ai_studio, agent_studio, automation, automate, flow, api_console, developer_studio |
| Workplace | workspace, projects, documents, drive |

## Status
- **crm: In development.** Phase 1 builds contacts and lifecycle stage only.
- **All other apps: Planned.** The catalogue shows them as "Not available yet".
- Every app's lock state comes from the server.

## Usage
The CRM is used in 113 lessons, the most of any app, which is why it was chosen for Phase 1. The next most used are analytics (57) and projects (50).

## Safety rules for every application
These are enforced in the database or the edge layer.
- No real email, SMS or calls. Anything that "sends" is written to an internal outbox.
- No arbitrary outbound webhooks or URLs.
- Emails are synthetic `.example` addresses only.
- Phone numbers use `SIM-` ids.
