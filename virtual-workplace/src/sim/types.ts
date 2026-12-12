/**
 * Shapes of the simulation engine's records. They live in the same shared workplace store as every
 * application's records (one store, one save path, one audit log), under these kinds:
 *
 *   app 'workplace': persona, sim_clock, sim_event, scenario_run, reply_eval, coaching
 *   app 'crm':       segment, email_template, workflow, wf_exec, campaign, sending_domain, mailbox, suppression
 *
 * Personas are the hidden behavioural profiles of fictional contacts; the CRM never lists them.
 */

// ------------------------------------------------------------------ contacts' behaviour
export type Seniority = 'staff' | 'manager' | 'director' | 'c_level';
export type Authority = 'none' | 'influencer' | 'decision_maker';
export type Personality = 'direct' | 'analytical' | 'friendly' | 'sceptical' | 'busy';
export type MailboxTruth = 'valid' | 'invalid' | 'role' | 'catch_all';
export type Objection = 'pricing' | 'existing_supplier' | 'timing' | 'authority';

export type Intent =
  | 'positive_interest' | 'info_request' | 'appointment_request' | 'pricing_objection' | 'supplier_objection'
  | 'not_interested' | 'wrong_contact' | 'referral' | 'out_of_office' | 'unsubscribe' | 'complaint'
  | 'invalid_mailbox' | 'temporary_failure' | 'no_response' | 'delayed_response' | 'future_interest'
  | 'meeting_accepted' | 'meeting_declined' | 'meeting_question' | 'thanks';

export interface ConvTurn { at: string; dir: 'in' | 'out'; intent?: Intent; email_id?: string; score?: number; campaign_id?: string | null; marketing?: boolean }

export interface PersonaState {
  status: 'new' | 'contacted' | 'engaged' | 'objection' | 'meeting_requested' | 'meeting_booked' | 'unsubscribed' | 'complained' | 'closed_lost' | 'referred' | 'future' | 'bounced' | 'ooo';
  satisfaction: number;           // 0-100, how they feel about us
  turns: number;                  // conversation turns so far
  last_intent: Intent | null;
  open_question: string | null;   // what they asked last, if anything
  awaiting_reply_since: string | null;
  sends: number;                  // marketing emails received
  last_sent_at: string | null;
  history: ConvTurn[];
  meeting_event_id: string | null;
  thread_id: string | null;
}

export interface Persona {
  lead_id: string;
  first: string; last: string;
  true_email: string;             // where they really receive mail
  aliases: string[];              // other addresses that reach the same person (duplicates)
  company: string; domain: string;
  industry: string; employees: number; country: string; tz: string;
  title: string; seniority: Seniority; authority: Authority;
  budget: 'low' | 'mid' | 'high';
  needs: string[];                // keys of NEEDS
  current_provider: string | null;
  intent: number;                 // 0-1 purchase intent
  preference: 'email' | 'phone' | 'video';
  availability: { days: number[]; from: string; to: string };   // their local time; days 1=Mon
  responsiveness: number;         // 0-1
  personality: Personality;
  objections: Objection[];
  ooo_until: string | null;       // ISO (virtual time)
  do_not_contact: boolean;        // had opted out before the import
  mailbox: MailboxTruth;
  wrong_contact: boolean;
  referral: { first: string; last: string; email: string; title: string } | null;
  icp_fit: number;                // 0-1 against the scenario's ideal customer profile
  issues: string[];               // the data-quality problems seeded into this lead's CSV row
  state: PersonaState;
}

// ------------------------------------------------------------------ CRM extensions
export type RuleOp = 'equals' | 'not_equals' | 'contains' | 'in' | 'not_in' | 'gte' | 'lte' | 'is_empty' | 'not_empty' | 'has_tag' | 'not_tag';
export interface SegmentRule { field: string; op: RuleOp; value?: string }
export interface Segment { name: string; match: 'all' | 'any'; rules: SegmentRule[]; description?: string }

export interface TemplateVariant { key: string; subject: string; preview: string; body: string }
export interface EmailTemplate {
  name: string; purpose: 'outreach' | 'follow_up' | 'reply';
  format: 'plain' | 'rich';
  variants: TemplateVariant[];    // A/B variants; one is fine
  ab_split: boolean;
}

export type StepType =
  | 'check_email_valid' | 'check_suppression' | 'condition' | 'send_email' | 'wait' | 'wait_for_reply' | 'branch_on_response'
  | 'update_field' | 'add_tag' | 'create_task' | 'create_deal' | 'notify' | 'webhook' | 'stop';
export type ResponseGroup = 'interested' | 'objection' | 'out_of_office' | 'unsubscribed' | 'invalid' | 'no_response' | 'not_interested' | 'other';
export interface WfStep {
  id: string; type: StepType;
  template_id?: string; days?: number; hours?: number;
  field?: string; op?: RuleOp; value?: string; tag?: string; title?: string; message?: string;
  url?: string; credential?: string; deal_stage?: string;
  branches?: Partial<Record<ResponseGroup, WfStep[]>>;
}
export interface WfTrigger { type: 'campaign_enrolled' | 'contact_created' | 'tag_added' | 'field_updated'; value?: string; field?: string }
export interface Workflow { name: string; status: 'draft' | 'active' | 'paused'; trigger: WfTrigger; steps: WfStep[]; description?: string }

export interface RunLog { at: string; step: string; type: StepType | 'trigger' | 'error' | 'limit'; message: string; level: 'info' | 'warn' | 'error' }
export interface WfRun {
  contact_id: string; email: string;
  status: 'running' | 'waiting' | 'completed' | 'stopped' | 'failed';
  path: number[];                 // position: [stepIndex] or [stepIndex, branchIndex(encoded), subIndex]
  branch: ResponseGroup | null;
  wait_until: string | null;
  steps_executed: number;
  sent_at: string | null;
  log: RunLog[];
}
export interface WfExec { workflow_id: string; campaign_id: string | null; started_at: string; status: 'running' | 'completed' | 'stopped' | 'failed'; runs: WfRun[]; errors: string[]; trigger_fires: number }

export type DeliveryOutcome = 'inbox' | 'spam' | 'bounce_hard' | 'bounce_soft' | 'throttled' | 'blocked_suppressed' | 'blocked_restricted' | 'blocked_invalid';
export interface Delivery { contact_id: string; email: string; at: string; outcome: DeliveryOutcome; variant: string; step: string; response?: Intent | null; marketing: boolean }
export interface Factor { key: string; label: string; impact: number; detail: string; severity: 'ok' | 'warn' | 'bad' }
export interface Campaign {
  name: string; segment_id: string | null; workflow_id: string | null; template_id: string | null; mailbox_id: string | null;
  daily_limit: number;
  status: 'draft' | 'running' | 'paused' | 'restricted' | 'completed';
  launched_at: string | null; paused_at?: string | null;
  deliveries: Delivery[];
  diagnostics: Factor[];
  restricted_reason?: string | null;
  notes?: string;
}

export interface DnsRecord { type: 'TXT' | 'CNAME' | 'MX'; host: string; value: string }
export interface SendingDomain {
  domain: string; registered_at: string;
  records: DnsRecord[];
  reputation: number;             // 0-100
  history: { at: string; score: number; reason: string }[];
  restricted: boolean; restricted_reason: string | null; restricted_at: string | null;
}
export interface Mailbox { address: string; domain_id: string; created_at: string; daily_limit: number; sent_by_day: Record<string, number>; reputation: number; warmup: boolean }
export interface SuppressionEntry { email: string; reason: 'unsubscribed' | 'complaint' | 'bounced' | 'do_not_contact' | 'manual'; at: string; source?: string }
export interface Suppression { entries: SuppressionEntry[] }

// ------------------------------------------------------------------ engine state
export interface SimClock { offset_ms: number; started_at: string; log: { at: string; real_at: string; label: string }[] }
export type SimEventType = 'persona_reply' | 'workflow_resume' | 'meeting_response' | 'reputation_tick' | 'business_event' | 'ooo_return';
export interface SimEvent { due: string; type: SimEventType; payload: Record<string, unknown>; status: 'pending' | 'done' | 'cancelled'; created_at: string; done_at?: string | null; label: string }

export type Mode = 'guided' | 'free' | 'workplace' | 'assessment';
export interface ScenarioRun {
  scenario_key: string; seed: string; mode: Mode;
  started_at: string; started_real?: string; completed_at: string | null;
  submitted: boolean;
  assessment: AssessmentResult | null;
  recovery: { assigned_at: string; reason: string } | null;
  notes: string[];
}

export interface Criterion { key: string; label: string; score: number; max: number; feedback: string }
export interface ReplyEval {
  email_id: string; persona_id: string; contact_email: string; intent: Intent; at: string;
  score: number; criteria: Criterion[];
  strengths: string[]; mistakes: string[]; consequences: string[]; improvements: string[];
  example: string; attempt: number; source: 'rules' | 'ai';
}

export interface Coaching { at: string; key: string; severity: 'info' | 'warn' | 'critical'; app: string; message: string; deferred: boolean; resolved: boolean; record_id?: string | null }

export interface AssessmentResult {
  score: number; passed: boolean; remediation: boolean;
  categories: { key: string; label: string; weight: number; applicable?: boolean; score: number; checks: { label: string; passed: boolean; na?: boolean; detail?: string }[] }[];
  violations: string[];
  strengths: string[]; improvements: string[];
  at: string;
}
