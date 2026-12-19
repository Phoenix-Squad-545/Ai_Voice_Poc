export type UiCallStatus =
  | 'idle'
  | 'pending'
  | 'dialing'
  | 'ringing'
  | 'in_call'
  | 'connected'
  | 'not_connected'
  | 'failed'
  | 'reschedule';

export type ContactStatus =
  | 'pending'
  | 'calling'
  | 'connected'
  | 'not_connected'
  | 'failed'
  | 'reschedule';

export type AppointmentStatus =
  | 'confirmed'
  | 'reschedule_requested'
  | 'not_interested'
  | 'pending_followup'
  | 'cancelled';

export interface EnvCheckItem {
  key: string;
  configured: boolean;
  required_for_live: boolean;
}

export interface ConfigStatus {
  mode: 'live' | 'sandbox';
  backend: string;
  sarvam_configured: boolean;
  sarvam_analytics_configured: boolean;
  from_number_display: string;
  app_version: number;
  database_backend: string;
  storage_backend: string;
  webhook_mode: 'stored_webhook_id' | 'inline_url' | 'unconfigured';
  webhook_signature_enabled: boolean;
  on_start_token_enabled: boolean;
  campaign_delay_seconds: number;
  endpoints: {
    outbound_webhook_url: string;
    on_start_hook_url: string;
  };
  env_checks: EnvCheckItem[];
}

export interface TranscriptMessage {
  role: 'agent' | 'user';
  text: string;
  en_text?: string | null;
  language_name?: string | null;
  turn_id?: number | null;
}

export interface CallRecord {
  id: string;
  attempt_id: string | null;
  interaction_id: string | null;
  campaign_id: string | null;
  customer_name: string;
  phone_number: string;
  purpose: string;
  preferred_language: string;
  from_number: string;
  mode: 'live' | 'sandbox';
  status: UiCallStatus;
  sarvam_status: string | null;
  duration_seconds: number | null;
  failure_reason: string | null;
  appointment_summary: string | null;
  input_variables: Record<string, unknown>;
  final_agent_variables: Record<string, unknown>;
  transcript: TranscriptMessage[];
  channel_info: Record<string, unknown> | null;
  has_recording: boolean;
  recording_gcs_uri: string | null;
  sarvam_request_payload: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  call_started_at: string | null;
  call_ended_at: string | null;

}

export interface SingleCallCreatePayload {
  customer_name: string;
  phone_number: string;
  purpose: string;
  preferred_language: string;
  input_variables: Record<string, unknown>;
}

export interface CampaignContact {
  index: number;
  name: string;
  phone: string;
  language: string;
  status: ContactStatus;
  note: string;
  call_id: string | null;
  attempt_id: string | null;
  input_variables: Record<string, unknown>;
}

export interface CampaignStats {
  total: number;
  pending: number;
  calling: number;
  connected: number;
  not_connected: number;
  failed: number;
  reschedule: number;
}

export interface CampaignRecord {
  id: string;
  name: string;
  source_filename: string;
  csv_gcs_uri: string | null;
  purpose: string;
  status: 'ready' | 'running' | 'stopped' | 'completed';
  mode: 'live' | 'sandbox';
  contacts: CampaignContact[];
  stats: CampaignStats;
  created_at: string;
  updated_at: string;
}

export interface AppointmentRecord {
  id: string;
  call_id: string;
  attempt_id?: string | null;
  interaction_id?: string | null;
  school_name?: string;
  city?: string;
  program_name?: string;
  user_name?: string;
  customer_name: string;
  phone_number: string;
  preferred_language: string;
  purpose: string;
  call_summary?: string;
  appointment_status?: string;
  contact_person_name?: string;
  contact_person_role?: string;
  preferred_date?: string;
  preferred_time?: string;
  appointment_date: string | null;
  reschedule_requested: boolean;
  status: AppointmentStatus;
  notes: string;
  duration_seconds?: number | null;
  csv_synced?: boolean;
  created_at: string;
  updated_at: string;
}

export interface AnalyticsOverview {
  source: 'sarvam_live' | 'sandbox_local';
  total_calls: number;
  connected: number;
  reschedule: number;
  not_connected: number;
  failed: number;
  active: number;
  connect_rate_pct: number;
  avg_duration_seconds: number;
  confirmed_appointments: number;
  by_language: Array<{language: string; count: number}>;
}

export interface SarvamAttemptItem {
  attempt_id?: string | null;
  interaction_id?: string | null;
  user_identifier?: string | null;
  user_contact?: string | null;
  user_contact_masked?: string | null;
  connectivity_status?: string | null;
}

export interface SarvamInteractionItem {
  interaction_id?: string | null;
  job_id?: string | null;
  user_identifier?: string | null;
  user_contact?: string | null;
  user_contact_masked?: string | null;
  duration_in_seconds?: number | null;
  agent_variables?: Record<string, unknown> | null;
}

export type TabId = 'single' | 'bulk' | 'log' | 'appointments' | 'analytics';
