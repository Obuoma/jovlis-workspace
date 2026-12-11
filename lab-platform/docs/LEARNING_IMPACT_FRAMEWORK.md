# Learning impact framework

Status: **schema partly in place (Phase 1: `lab.assessment_attempts`, `lab.survey_responses`); reporting not
built.** No impact figures exist yet and none are shown.

## Instruments per level

Entry diagnostic, pre-level confidence survey, lesson knowledge checks, module assessments, practical
competency assessments (Simulation Lab, assessment mode), workplace projects, final level assessment,
post-level confidence survey, satisfaction survey, portfolio evidence, and an impact report. Optional graduate
follow-up surveys at 30, 90 and 180 days.

## Measures and source data

| Measure | Source |
|---|---|
| Knowledge improvement | diagnostic vs final assessment (`assessment_attempts`) |
| Practical skill improvement | first vs latest guided/assessment attempts per competency (`practice_sessions`) |
| Independent task completion | sandbox and workplace-mode submissions passed without guidance |
| Troubleshooting ability | tagged assessment items |
| Professional confidence | pre vs post survey (`survey_responses`) |
| Workplace readiness | workplace simulation results, portfolio items |
| Assessment performance, completion | assessments, `lesson_progress` |
| Lab participation | `domain_events` |
| Satisfaction | survey |

## Rules

- Targets are configuration (per programme and level), shown as **targets**, never as results.
- Reports show only measured data with sample size; nothing below a minimum cohort size is published.
- No invented statistics in production; development fixtures are labelled.
