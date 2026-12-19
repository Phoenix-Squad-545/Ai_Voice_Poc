import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Firestore} from '@google-cloud/firestore';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import dotenv from 'dotenv';
import express, {type Request, type Response} from 'express';
import multer from 'multer';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({path: path.resolve(__dirname, '.env'), override: false});
dotenv.config({path: path.resolve(__dirname, '.env.local'), override: false});

const PORT = Number(process.env.PORT || 5000);

type UiCallStatus =
  | 'idle'
  | 'pending'
  | 'dialing'
  | 'ringing'
  | 'in_call'
  | 'connected'
  | 'not_connected'
  | 'failed'
  | 'reschedule';

interface TranscriptMessage {
  role: 'agent' | 'user';
  text: string;
  en_text?: string | null;
  language_name?: string | null;
  turn_id?: number | null;
}

interface CallRecord {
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
  call_started_at?: string | null;
  call_ended_at?: string | null;
}

interface CampaignContact {
  index: number;
  name: string;
  phone: string;
  language: string;
  status: 'pending' | 'calling' | 'connected' | 'not_connected' | 'failed' | 'reschedule';
  note: string;
  call_id: string | null;
  attempt_id: string | null;
  input_variables: Record<string, unknown>;
}

interface CampaignStats {
  total: number;
  pending: number;
  calling: number;
  connected: number;
  not_connected: number;
  failed: number;
  reschedule: number;
}

interface CampaignRecord {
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

type AppointmentUiStatus = 'confirmed' | 'reschedule_requested' | 'not_interested' | 'pending_followup' | 'cancelled';

interface AppointmentRecord {
  id: string;
  call_id: string;
  attempt_id: string | null;
  interaction_id: string | null;
  school_name: string;
  city: string;
  program_name: string;
  user_name: string;
  customer_name: string;
  phone_number: string;
  preferred_language: string;
  purpose: string;
  call_summary: string;
  appointment_status: string;
  contact_person_name: string;
  contact_person_role: string;
  preferred_date: string;
  preferred_time: string;
  appointment_date: string | null;
  reschedule_requested: boolean;
  status: AppointmentUiStatus;
  notes: string;
  duration_seconds: number | null;
  csv_synced: boolean;
  created_at: string;
  updated_at: string;
}

interface AllCallSchoolDetails {
  school_name: string | null;
  address: string | null;
  city: string | null;
  email: string | null;
  phone: string | null;
  program_name: string | null;
}

interface AllCallAppointment {
  status: string;
  contact_person_name: string | null;
  contact_person_role: string | null;
  preferred_date: string | null;
  preferred_time: string | null;
  notes: string | null;
}

interface AllCallRecord {
  attempt_id: string;
  interaction_id: string | null;
  call_status: string;
  created_at: string;
  school_details: AllCallSchoolDetails;
  appointment: AllCallAppointment;
  raw_extracted_variables: Record<string, unknown>;
  transcript: unknown[];
  audio_gcs_uri: string | null;
  raw_duration_seconds: number | null;
}

const E164_REGEX = /^\+[1-9]\d{7,14}$/;
const REPLAY_WINDOW_SECONDS = 300;
const MAX_CSV_ROWS = 1000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const SAMPLE_CONTACTS_CSV = `school_name,city,phone,program_name,user_name,language
Green Valley Public School,Chennai,+919876543210,Digital Literacy,Ananya,English
Vidya Mandir Senior Secondary,Coimbatore,+919841000111,STEM Career Awareness,Ananya,Tamil
National Model High School,Madurai,+919003222333,Cyber Safety,Ananya,English
Bharathi Vidyalaya,Trichy,+919884555666,Environmental Sustainability,Ananya,Tamil
St. Xavier Matriculation,Salem,+919444777888,Digital Literacy,Ananya,English`;

const CSV_SHEET_HEADERS = [
  'Contact details',
  'Contact person',
  'Appointment slot',
  'Call summary',
  'Appointment status',
  'Note',
];

let firestoreClient: Firestore | null = null;
let firestoreActive = false;

class FirestoreBackedMap<T> extends Map<string, T> {
  private readonly collectionName: string;

  constructor(collectionName: string) {
    super();
    this.collectionName = collectionName;
  }

  hydrateEntry(key: string, value: T): this {
    return super.set(key, value);
  }

  override set(key: string, value: T): this {
    super.set(key, value);
    if (firestoreClient && firestoreActive) {
      try {
        const plain = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
        void firestoreClient
          .collection(this.collectionName)
          .doc(key)
          .set(plain)
          .catch((err) => {
            console.warn(`[Firestore] Failed writing ${this.collectionName}/${key}:`, err instanceof Error ? err.message : err);
          });
      } catch (err) {
        console.warn(`[Firestore] Failed serializing ${this.collectionName}/${key}:`, err instanceof Error ? err.message : err);
      }
    }
    return this;
  }

  override delete(key: string): boolean {
    const existed = super.delete(key);
    if (firestoreClient && firestoreActive) {
      void firestoreClient
        .collection(this.collectionName)
        .doc(key)
        .delete()
        .catch((err) => {
          console.warn(`[Firestore] Failed deleting ${this.collectionName}/${key}:`, err instanceof Error ? err.message : err);
        });
    }
    return existed;
  }
}

const callsStore = new FirestoreBackedMap<CallRecord>('calls');
const allCallRecordsStore = new FirestoreBackedMap<AllCallRecord>('AllCallRecords');

const campaignsStore = new FirestoreBackedMap<CampaignRecord>('campaigns');
const appointmentsStore = new FirestoreBackedMap<AppointmentRecord>('appointments');
const pendingContexts = new FirestoreBackedMap<{
  call_id: string;
  input_variables: Record<string, unknown>;
  created_at: string;
}>('pending_contexts');
const activeCampaignTimers = new Map<string, {cancelled: boolean}>();

async function initFirestorePersistence(): Promise<void> {
  const projectId = envStr('GCP_PROJECT_ID');
  if (!projectId) return;
  const databaseId = envStr('FIRESTORE_DATABASE', '(default)') || '(default)';
  try {

        initializeApp({
      credential: applicationDefault(),
      projectId: process.env.GOOGLE_CLOUD_PROJECT,
    });

    const client = getFirestore();
    // const client = new Firestore({
    //   projectId,
    //   databaseId,
    //   ignoreUndefinedProperties: true,
    // });
    const hydrateCollection = async <T>(store: FirestoreBackedMap<T>, colName: string) => {
      const snap = await client.collection(colName).limit(500).get();
      snap.forEach((doc) => {
        store.hydrateEntry(doc.id, doc.data() as T);
      });
    };
  await Promise.all([
  hydrateCollection(callsStore, 'calls'),
  hydrateCollection(campaignsStore, 'campaigns'),
  hydrateCollection(appointmentsStore, 'appointments'),
  hydrateCollection(pendingContexts, 'pending_contexts'),
  hydrateCollection(allCallRecordsStore, 'AllCallRecords'),   // <-- add this
]);
    firestoreClient = client;
    firestoreActive = true;
    console.info(
      `[Firestore] Connected project=${projectId} database=${databaseId} (calls=${callsStore.size}, appointments=${appointmentsStore.size}, campaigns=${campaignsStore.size})`,
    );
    console.info(
  `[Firestore] Connected project=${projectId} database=${databaseId} (calls=${callsStore.size}, appointments=${appointmentsStore.size}, campaigns=${campaignsStore.size}, allCallRecords=${allCallRecordsStore.size})`,
);
  } catch (err) {
    firestoreClient = null;
    firestoreActive = false;
    console.warn(
      '[Firestore] Unable to initialize directly; using in-memory store:',
      err instanceof Error ? err.message : err,
    );
  }
}

function envStr(key: string, fallback = ''): string {
  return (process.env[key] || fallback).trim();
}

function getConfig() {
  const sarvamApiBaseUrl = envStr('SARVAM_API_BASE_URL', 'https://apps.sarvam.ai').replace(/\/+$/, '');
  const sarvamApiKey = envStr('SARVAM_API_KEY');
  const sarvamOrgId = envStr('SARVAM_ORG_ID');
  const sarvamWorkspaceId = envStr('SARVAM_WORKSPACE_ID');
  const sarvamAppId = envStr('SARVAM_APP_ID');
  const sarvamAppVersion = Math.max(1, Number.parseInt(envStr('SARVAM_APP_VERSION', '1'), 10) || 1);
  const sarvamConnectionId = envStr('SARVAM_CONNECTION_ID');
  const sarvamAgentPhone = envStr('SARVAM_AGENT_PHONE_NUMBER');
  const sarvamWebhookId = envStr('SARVAM_WEBHOOK_ID');
  const sarvamWebhookUrl = envStr('SARVAM_WEBHOOK_URL');
  const sarvamWebhookSecret = envStr('SARVAM_WEBHOOK_SIGNING_SECRET');
  const sarvamOnStartToken = envStr('SARVAM_ON_START_TOKEN');
  const csvSheetPath = envStr('CSV_SHEET_PATH', 'data/appointments_sheet.csv');
  const googleSheetsWebhookUrl = envStr('GOOGLE_SHEETS_WEBHOOK_URL');
  const campaignDelayMs = Math.max(300, Math.round((Number.parseFloat(envStr('CAMPAIGN_CALL_DELAY_SECONDS', '1.2')) || 1.2) * 1000));
  const fastApiUrl = envStr('FASTAPI_BACKEND_URL').replace(/\/+$/, '');
  const allowSandboxMode = envStr('ALLOW_SANDBOX_MODE', 'true').toLowerCase() !== 'false';

  const sarvamConfigured = Boolean(
    sarvamApiKey &&
      sarvamOrgId &&
      sarvamWorkspaceId &&
      sarvamAppId &&
      sarvamConnectionId &&
      sarvamAgentPhone,
  );
  const sarvamAnalyticsConfigured = Boolean(sarvamApiKey && sarvamOrgId && sarvamWorkspaceId && sarvamAppId);

  return {
    sarvamApiBaseUrl,
    sarvamApiKey,
    sarvamOrgId,
    sarvamWorkspaceId,
    sarvamAppId,
    sarvamAppVersion,
    sarvamConnectionId,
    sarvamAgentPhone,
    sarvamWebhookId,
    sarvamWebhookUrl,
    sarvamWebhookSecret,
    sarvamOnStartToken,
    csvSheetPath,
    googleSheetsWebhookUrl,
    campaignDelayMs,
    fastApiUrl,
    allowSandboxMode,
    sarvamConfigured,
    sarvamAnalyticsConfigured,
  };
}

function maskPhone(phone: string): string {
  if (!phone) return 'Vobiz DID (linked in Sarvam)';
  if (phone.length <= 6) return phone;
  return `${phone.slice(0, 3)}••••${phone.slice(-4)}`;
}

function normalizeE164(raw: string): string {
  let cleaned = raw.trim().replace(/[\s\-()]+/g, '');
  if (/^\d{10}$/.test(cleaned)) cleaned = `+91${cleaned}`;
  else if (/^91\d{10}$/.test(cleaned)) cleaned = `+${cleaned}`;
  if (!E164_REGEX.test(cleaned)) {
    throw new Error('Phone number must be in valid E.164 format, e.g. +919876543210.');
  }
  return cleaned;
}

function sanitizePlainObject(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {};
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifySarvamSignature(
  secret: string,
  timestampHeader: string | undefined,
  signatureHeader: string | undefined,
  rawBody: Buffer,
): {ok: boolean; reason: string} {
  if (!timestampHeader || !signatureHeader) {
    return {ok: false, reason: 'Missing Sarvam-Signature or Sarvam-Timestamp header.'};
  }
  const ts = Number.parseInt(timestampHeader.trim(), 10);
  if (!Number.isFinite(ts)) {
    return {ok: false, reason: 'Invalid Sarvam-Timestamp header.'};
  }
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - ts) > REPLAY_WINDOW_SECONDS) {
    return {ok: false, reason: 'Webhook timestamp outside allowed 5-minute replay window.'};
  }
  const hmac = crypto.createHmac('sha256', Buffer.from(secret, 'utf8'));
  hmac.update(`${ts}.`, 'utf8');
  hmac.update(rawBody);
  const expected = `sha256=${hmac.digest('hex')}`;
  if (!safeEqual(expected, signatureHeader.trim())) {
    return {ok: false, reason: 'Invalid Sarvam-Signature digest.'};
  }
  return {ok: true, reason: 'verified'};
}

function normKey(key: string): string {
  return key.trim().toLowerCase().replace(/[\s_-]+/g, '');
}

function lookupVar(vars: Record<string, unknown>, ...keys: string[]): unknown {
  const normalized = new Map<string, unknown>();
  for (const [k, v] of Object.entries(vars)) normalized.set(normKey(k), v);
  for (const key of keys) {
    const nk = normKey(key);
    if (normalized.has(nk)) return normalized.get(nk);
  }
  return undefined;
}

function cleanText(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value).trim();
  if (['-', '–', 'null', 'None', 'N/A', 'n/a'].includes(text)) return '';
  return text;
}

function parseSarvamUtc(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;

  const raw = value.trim();

  // Sarvam timestamps without timezone are interpreted as UTC.
  const utcValue = /Z$|[+-]\d{2}:\d{2}$/.test(raw)
    ? raw
    : `${raw}Z`;

  const date = new Date(utcValue);

  return Number.isNaN(date.getTime())
    ? null
    : date.toISOString();
}

function parseBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string') return ['true', 'yes', '1'].includes(v.trim().toLowerCase());
  return Boolean(v);
}

function classifyAppointmentStatus(rawStatus: string, rescheduleFlag: boolean): AppointmentUiStatus {
  const norm = rawStatus.trim().toLowerCase().replace(/\s+/g, '_');
  if (rescheduleFlag || ['callback', 'call_back', 'call_later', 'reschedule'].some((t) => norm.includes(t))) {
    return 'reschedule_requested';
  }
  if (['confirm', 'booked', 'scheduled', 'agreed', 'yes'].some((t) => norm.includes(t))) {
    return 'confirmed';
  }
  if (['not_interested', 'declined', 'rejected', 'no_interest'].some((t) => norm.includes(t))) {
    return 'not_interested';
  }
  if (norm.includes('cancel')) {
    return 'cancelled';
  }
  return 'pending_followup';
}

function mapUiStatus(sarvamStatus: string, finalVars: Record<string, unknown>): UiCallStatus {
  const norm = sarvamStatus.trim().toLowerCase();
  if (['queued', 'initiated', 'dialing', 'calling', 'pending'].includes(norm)) return 'dialing';
  if (norm === 'ringing') return 'ringing';
  if (['in_progress', 'in_call', 'ongoing', 'answered'].includes(norm)) return 'in_call';
  const reschedule = parseBool(lookupVar(finalVars, 'reschedule_requested'));
  const apptStatus = cleanText(lookupVar(finalVars, 'Appointment status', 'appointment_status'));
  const classified = classifyAppointmentStatus(apptStatus, reschedule);
  if (norm === 'connected' || norm === 'completed') {
    return classified === 'reschedule_requested' ? 'reschedule' : 'connected';
  }
  if (['no_answer', 'busy', 'unanswered', 'not_connected'].includes(norm)) return 'not_connected';
  return 'failed';
}

function normalizeTranscript(turns: unknown): TranscriptMessage[] {
  if (!Array.isArray(turns)) return [];
  const out: TranscriptMessage[] = [];
  turns.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    const item = raw as Record<string, unknown>;
    const roleRaw = String(item.role || 'agent').toLowerCase();
    const content = typeof item.content === 'string' ? item.content : null;
    const enText = typeof item.en_text === 'string' ? item.en_text : null;
    const text = (content || enText || '').trim();
    if (!text) return;
    out.push({
      role: roleRaw === 'agent' || roleRaw === 'assistant' ? 'agent' : 'user',
      text,
      en_text: enText,
      language_name: typeof item.language_name === 'string' ? item.language_name : null,
      turn_id: typeof item.turn_id === 'number' ? item.turn_id : idx + 1,
    });
  });
  return out;
}

function computeStats(contacts: CampaignContact[]): CampaignStats {
  const stats: CampaignStats = {
    total: contacts.length,
    pending: 0,
    calling: 0,
    connected: 0,
    not_connected: 0,
    failed: 0,
    reschedule: 0,
  };
  for (const c of contacts) stats[c.status] += 1;
  return stats;
}

function parseCsvLine(line: string): string[] {
  const values: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      values.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  values.push(current.trim());
  return values;
}

function parseContactsCsv(csvText: string): CampaignContact[] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('CSV needs a header row and at least one contact row.');
  }
  const headers = parseCsvLine(lines[0]).map((h) => h.trim());
  const lowerHeaders = headers.map((h) => h.toLowerCase());
  const nameIdx = lowerHeaders.findIndex((h) => h === 'school_name' || h === 'name' || h === 'customer_name');
  const phoneIdx = lowerHeaders.findIndex((h) => h === 'phone' || h === 'phone_number' || h === 'user_phone_number');
  const langIdx = lowerHeaders.findIndex((h) => h === 'language' || h === 'preferred_language');

  if (nameIdx < 0 || phoneIdx < 0) {
    throw new Error('CSV needs "school_name" (or "name") and "phone" columns.');
  }

  const contacts: CampaignContact[] = [];
  for (let i = 1; i < lines.length && contacts.length < MAX_CSV_ROWS; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const name = (cols[nameIdx] || '').trim();
    const rawPhone = (cols[phoneIdx] || '').trim();
    if (!name || !rawPhone) continue;
    const phone = normalizeE164(rawPhone);
    const language = (langIdx >= 0 ? cols[langIdx] || '' : '').trim() || 'English';
    const extra: Record<string, unknown> = {school_name: name};
    headers.forEach((h, idx) => {
      if (idx === nameIdx || idx === phoneIdx || idx === langIdx || !h || FORBIDDEN_KEYS.has(h)) return;
      const val = (cols[idx] || '').trim();
      if (val) extra[h] = val;
    });
    contacts.push({
      index: contacts.length + 1,
      name,
      phone,
      language,
      status: 'pending',
      note: '',
      call_id: null,
      attempt_id: null,
      input_variables: extra,
    });
  }
  if (contacts.length === 0) {
    throw new Error('No valid contact rows with school_name/name and phone were found.');
  }
  return contacts;
}

function isPublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host !== 'localhost' && host !== '127.0.0.1' && host !== '::1';
  } catch {
    return false;
  }
}

function buildSarvamOutboundPayload(phone: string, callId: string, campaignId: string | null) {
  const cfg = getConfig();
  let agentPhone = cfg.sarvamAgentPhone || '<SARVAM_AGENT_PHONE_NUMBER>';
  if (cfg.sarvamAgentPhone) {
    try {
      agentPhone = normalizeE164(cfg.sarvamAgentPhone);
    } catch {
      agentPhone = cfg.sarvamAgentPhone;
    }
  }
  const payload: Record<string, unknown> = {
    app_config: {
      app_id: cfg.sarvamAppId || '<SARVAM_APP_ID>',
      app_version: cfg.sarvamAppVersion,
      connection_config: {
        connection_id: cfg.sarvamConnectionId || '<SARVAM_CONNECTION_ID>',
        agent_phone_number: agentPhone,
      },
    },
    user_config: {
      user_phone_number: phone,
    },
  };
  const metadata: Record<string, unknown> = {call_id: callId};
  if (campaignId) metadata.campaign_id = campaignId;
  if (cfg.sarvamWebhookId) {
    payload.webhook_config = {webhook_id: cfg.sarvamWebhookId, metadata};
  } else if (cfg.sarvamWebhookUrl && isPublicHttpsUrl(cfg.sarvamWebhookUrl)) {
    payload.webhook_config = {url: cfg.sarvamWebhookUrl, metadata};
  }
  return payload;
}

function syncCampaignFromCall(call: CallRecord) {
  if (!call.campaign_id) return;
  const campaign = campaignsStore.get(call.campaign_id);
  if (!campaign) return;
  let updated = false;
  for (const contact of campaign.contacts) {
    if (contact.call_id === call.id || (call.attempt_id && contact.attempt_id === call.attempt_id)) {
      if (
        call.status === 'connected' ||
        call.status === 'not_connected' ||
        call.status === 'failed' ||
        call.status === 'reschedule'
      ) {
        contact.status = call.status;
        contact.note = call.appointment_summary || call.failure_reason || '';
        updated = true;
      }
      break;
    }
  }
  if (updated) {
    campaign.stats = computeStats(campaign.contacts);
    if (campaign.status === 'running' && campaign.stats.pending === 0 && campaign.stats.calling === 0) {
      campaign.status = 'completed';
    }
    campaign.updated_at = new Date().toISOString();
    campaignsStore.set(campaign.id, campaign);
  }
}

function escapeCsvValue(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (text && ['=', '+', '-', '@', '\t', '\r'].includes(text[0])) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function appointmentToSheetRow(appt: AppointmentRecord): Record<string, string> {
  const contactDetailsCell = appt.phone_number || '-';
  const contactCell =
    appt.contact_person_name && appt.contact_person_role
      ? `${appt.contact_person_name} (${appt.contact_person_role})`
      : appt.contact_person_name || appt.contact_person_role || '-';
  const slotCell =
    [appt.preferred_date, appt.preferred_time].filter(Boolean).join(' · ') ||
    appt.appointment_date ||
    '-';
  return {
    'Contact details': contactDetailsCell,
    'Contact person': contactCell,
    'Appointment slot': slotCell,
    'Call summary': appt.call_summary || '-',
    'Appointment status': appt.appointment_status || appt.status,
    Note: appt.notes || '-',
  };
}

function syncCsvSheetToDisk(): string {
  const items = Array.from(appointmentsStore.values()).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const lines = [CSV_SHEET_HEADERS.map(escapeCsvValue).join(',')];
  for (const appt of items) {
    const row = appointmentToSheetRow(appt);
    lines.push(CSV_SHEET_HEADERS.map((h) => escapeCsvValue(row[h])).join(','));
  }
  const csvText = `${lines.join('\r\n')}\r\n`;
  try {
    const targetPath = path.resolve(__dirname, getConfig().csvSheetPath);
    fs.mkdirSync(path.dirname(targetPath), {recursive: true});
    fs.writeFileSync(targetPath, csvText, 'utf8');
  } catch {
    // Non-fatal in read-only filesystems
  }
  return csvText;
}

async function pushGoogleSheetWebhook(appt: AppointmentRecord): Promise<void> {
  const url = getConfig().googleSheetsWebhookUrl;
  if (!url || !(url.startsWith('https://') || url.startsWith('http://'))) return;
  try {
    await fetch(url, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(appointmentToSheetRow(appt)),
    });
  } catch {
    // Non-fatal if webhook unreachable
  }
}

function summarizeCall(
  sarvamStatus: string,
  uiStatus: UiCallStatus,
  finalVars: Record<string, unknown>,
  failureReason: string | null,
): string {
  const apptStatus = cleanText(lookupVar(finalVars, 'Appointment status', 'appointment_status'));
  const prefDate = cleanText(lookupVar(finalVars, 'Preferred date', 'preferred_date', 'appointment_date'));
  const prefTime = cleanText(lookupVar(finalVars, 'Preferred time', 'preferred_time'));
  const callSummary = cleanText(lookupVar(finalVars, 'Call summary', 'call_summary'));

  if (sarvamStatus === 'connected') {
    const classified = classifyAppointmentStatus(apptStatus, uiStatus === 'reschedule');
    if (classified === 'confirmed' && (prefDate || prefTime)) {
      return `Booked: ${[prefDate, prefTime].filter(Boolean).join(' ')}`;
    }
    if (classified === 'reschedule_requested') {
      const slot = [prefDate, prefTime].filter(Boolean).join(' ');
      return slot ? `Callback: ${slot}` : callSummary || 'Callback requested';
    }
    if (classified === 'not_interested') return 'Not interested';
    return callSummary || apptStatus || 'Connected';
  }
  if (uiStatus === 'not_connected') return sarvamStatus === 'busy' ? 'Line busy' : 'No answer';
  return failureReason || 'Carrier error';
}

function finalizeConnectedRecord(call: CallRecord, finalVars: Record<string, unknown>) {
  const now = new Date().toISOString();
  const existing = Array.from(appointmentsStore.values()).find((a) => a.call_id === call.id);
  const id = existing ? existing.id : crypto.randomUUID();
  const callSummary = cleanText(lookupVar(finalVars, 'Call summary', 'call_summary'));
  const rawApptStatus = cleanText(lookupVar(finalVars, 'Appointment status', 'appointment_status'));
  const contactName = cleanText(lookupVar(finalVars, 'Contact person name', 'contact_person_name'));
  const contactRole = cleanText(lookupVar(finalVars, 'Contact person role', 'contact_person_role'));
  const prefDate = cleanText(lookupVar(finalVars, 'Preferred date', 'preferred_date', 'appointment_date'));
  const prefTime = cleanText(lookupVar(finalVars, 'Preferred time', 'preferred_time'));
  const notes = cleanText(lookupVar(finalVars, 'Notes', 'notes'));
  const reschedule = parseBool(lookupVar(finalVars, 'reschedule_requested'));

  const status = classifyAppointmentStatus(rawApptStatus, reschedule);
  const combinedSlot = [prefDate, prefTime].filter(Boolean).join(' · ') || null;
  const schoolName = cleanText(call.input_variables.school_name) || call.customer_name;
  const city = cleanText(call.input_variables.city);
  const programName = cleanText(call.input_variables.program_name) || call.purpose;
  const userName = cleanText(call.input_variables.user_name);

  const appt: AppointmentRecord = {
    id,
    call_id: call.id,
    attempt_id: call.attempt_id,
    interaction_id: call.interaction_id,
    school_name: schoolName,
    city,
    program_name: programName,
    user_name: userName,
    customer_name: call.customer_name,
    phone_number: call.phone_number,
    preferred_language: call.preferred_language,
    purpose: call.purpose,
    call_summary: callSummary || call.appointment_summary || '',
    appointment_status: rawApptStatus || status,
    contact_person_name: contactName,
    contact_person_role: contactRole,
    preferred_date: prefDate,
    preferred_time: prefTime,
    appointment_date: combinedSlot,
    reschedule_requested: status === 'reschedule_requested',
    status,
    notes,
    duration_seconds: call.duration_seconds,
    csv_synced: true,
    created_at: existing ? existing.created_at : now,
    updated_at: now,
  };
  appointmentsStore.set(id, appt);
  syncCsvSheetToDisk();
  void pushGoogleSheetWebhook(appt);
}

function processOutboundWebhook(payload: Record<string, unknown>): CallRecord | null {
  const attemptId = String(payload.attempt_id || '');
  const status = String(payload.status || '');
  if (!attemptId || !['connected', 'no_answer', 'busy', 'failed'].includes(status)) {
    throw new Error('Webhook payload must include attempt_id and a valid status.');
  }

  let record: CallRecord | undefined;
  const webhookConfig = sanitizePlainObject(payload.webhook_config);
  const metadata = sanitizePlainObject(webhookConfig.metadata);
  if (typeof metadata.call_id === 'string') {
    record = callsStore.get(metadata.call_id);
  }
  if (!record) {
    record = Array.from(callsStore.values()).find((c) => c.attempt_id === attemptId);
  }
  if (!record) return null;

  const finalVars = sanitizePlainObject(payload.final_agent_variables);

  // Inside processOutboundWebhook(), after finalVars is computed:
if (record.attempt_id) {
  allCallRecordsStore.set(record.attempt_id, {
    attempt_id: record.attempt_id,
    interaction_id: record.interaction_id,
    call_status: record.sarvam_status || record.status,
    created_at: new Date().toISOString(),
    school_details: {
      school_name: (lookupVar(record.input_variables, 'school_name') as string) ?? null,
      address: (lookupVar(record.input_variables, 'address') as string) ?? null,
      city: (lookupVar(record.input_variables, 'city') as string) ?? null,
      email: (lookupVar(record.input_variables, 'email') as string) ?? null,
      phone: record.phone_number,
      program_name: (lookupVar(record.input_variables, 'program_name') as string) ?? null,
    },
    appointment: {
      status: String(lookupVar(finalVars, 'Appointment status', 'appointment_status') || 'unknown'),
      contact_person_name: (lookupVar(finalVars, 'Contact person name', 'contact_person_name') as string) ?? null,
      contact_person_role: (lookupVar(finalVars, 'Contact person role', 'contact_person_role') as string) ?? null,
      preferred_date: (lookupVar(finalVars, 'Preferred date', 'preferred_date') as string) ?? null,
      preferred_time: (lookupVar(finalVars, 'Preferred time', 'preferred_time') as string) ?? null,
      notes: (lookupVar(finalVars, 'Notes', 'notes') as string) ?? null,
    },
    raw_extracted_variables: finalVars,
    transcript: record.transcript,
    audio_gcs_uri: record.recording_gcs_uri,
    raw_duration_seconds: record.duration_seconds,
  });
}
  const uiStatus = mapUiStatus(status, finalVars);

  const parsedTranscript = normalizeTranscript(payload.interaction_transcript);
  record.sarvam_status = status;
  record.status = uiStatus;
  record.duration_seconds = typeof payload.duration === 'number' ? payload.duration : null;
  record.interaction_id = typeof payload.interaction_id === 'string' ? payload.interaction_id : record.interaction_id;
  record.failure_reason = typeof payload.failure_reason === 'string' ? payload.failure_reason : null;
  record.final_agent_variables = finalVars;
  record.channel_info = sanitizePlainObject(payload.channel_info);
  record.transcript = parsedTranscript.length > 0 ? parsedTranscript : record.transcript;
  record.appointment_summary = summarizeCall(status, uiStatus, finalVars, record.failure_reason);
  record.has_recording = Boolean(record.interaction_id && record.mode === 'live');
  record.updated_at = new Date().toISOString();

  callsStore.set(record.id, record);
  if (status === 'connected' || Object.keys(finalVars).length > 0) {
    finalizeConnectedRecord(record, finalVars);
  }
  syncCampaignFromCall(record);
  return record;
}

function simulateSandboxWebhook(callId: string, outcome: 'connected' | 'reschedule' | 'no_answer' | 'busy' | 'failed'): CallRecord | null {
  const record = callsStore.get(callId);
  if (!record) return null;
  const cfg = getConfig();
  const userName = String(record.input_variables.user_name || 'Ananya');
  const program = String(record.input_variables.program_name || 'Digital Literacy');
  const school = String(record.input_variables.school_name || record.customer_name);
  const city = String(record.input_variables.city || 'Chennai');
  const datePrefix = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const interactionId = `${datePrefix}/${crypto.randomUUID()}`;

  if (outcome === 'connected') {
    return processOutboundWebhook({
      attempt_id: record.attempt_id,
      status: 'connected',
      channel_info: {channel_type: 'v2v', channel_provider: 'vobiz', agent_phone_number: record.from_number},
      app_id: cfg.sarvamAppId || 'sandbox_app',
      app_version: cfg.sarvamAppVersion,
      duration: 54,
      interaction_id: interactionId,
      failure_reason: null,
      final_agent_variables: {
        'Call summary': `Spoke with the Principal's office at ${school} in ${city} and booked a 15-minute in-person visit for the ${program} awareness program.`,
        'Appointment status': 'confirmed',
        'Contact person name': 'Dr. Meenakshi Sundaram',
        'Contact person role': 'Principal',
        'Preferred date': '2026-12-21',
        'Preferred time': '11:00 AM',
        Notes: '15-minute in-person presentation confirmed at main office.',
      },
      webhook_config: {metadata: {call_id: record.id, campaign_id: record.campaign_id}},
      interaction_transcript: [
        {role: 'agent', en_text: `Hi, I am ${userName} calling on behalf of a ${program} initiative for schools. Is this ${school} located in ${city}?`},
        {role: 'user', en_text: 'Yes, I am Dr. Meenakshi, the Principal.'},
        {role: 'agent', en_text: `We would like to schedule a brief 15-minute in-person meeting to share full details of the ${program} program. Would Monday December 21 at 11:00 AM work?`},
        {role: 'user', en_text: 'Yes, Monday 11 AM is fine.'},
        {role: 'agent', en_text: 'Confirmed for December 21 at 11:00 AM. Thank you warmly for your time.'},
      ],
    });
  }
  if (outcome === 'reschedule') {
    return processOutboundWebhook({
      attempt_id: record.attempt_id,
      status: 'connected',
      channel_info: {channel_type: 'v2v', channel_provider: 'vobiz', agent_phone_number: record.from_number},
      app_id: cfg.sarvamAppId || 'sandbox_app',
      app_version: cfg.sarvamAppVersion,
      duration: 38,
      interaction_id: interactionId,
      failure_reason: null,
      final_agent_variables: {
        'Call summary': `Reached ${school} office; the coordinator is busy and requested a callback tomorrow afternoon.`,
        'Appointment status': 'callback_requested',
        'Contact person name': 'Suresh Babu',
        'Contact person role': 'Program Coordinator',
        'Preferred date': '2026-12-17',
        'Preferred time': '02:30 PM',
        Notes: 'Requested callback tomorrow at 2:30 PM.',
      },
      webhook_config: {metadata: {call_id: record.id, campaign_id: record.campaign_id}},
      interaction_transcript: [
        {role: 'agent', en_text: `Hi, I am ${userName} calling on behalf of a ${program} initiative for schools. Is this ${school} located in ${city}?`},
        {role: 'user', en_text: 'Yes, I am Suresh the coordinator, I am in class right now. Please call back tomorrow at 2:30 PM.'},
        {role: 'agent', en_text: 'Of course, I will call back tomorrow at 2:30 PM. Thank you for your time.'},
      ],
    });
  }
  if (outcome === 'no_answer' || outcome === 'busy') {
    return processOutboundWebhook({
      attempt_id: record.attempt_id,
      status: outcome,
      channel_info: {channel_type: 'v2v', channel_provider: 'vobiz', agent_phone_number: record.from_number},
      app_id: cfg.sarvamAppId || 'sandbox_app',
      app_version: cfg.sarvamAppVersion,
      duration: null,
      interaction_id: null,
      failure_reason: null,
      final_agent_variables: {
        'Call summary': 'The agent attempted to contact the school, but the call ended without any meaningful interaction or response from the recipient.',
        'Appointment status': 'no_interaction',
        'Contact person name': '-',
        'Contact person role': '-',
        'Preferred date': '-',
        'Preferred time': '-',
        Notes: '',
      },
      webhook_config: {metadata: {call_id: record.id, campaign_id: record.campaign_id}},
      interaction_transcript: null,
    });
  }
  return processOutboundWebhook({
    attempt_id: record.attempt_id,
    status: 'failed',
    channel_info: {channel_type: 'v2v', channel_provider: 'vobiz', agent_phone_number: record.from_number},
    app_id: cfg.sarvamAppId || 'sandbox_app',
    app_version: cfg.sarvamAppVersion,
    duration: null,
    interaction_id: null,
    failure_reason: 'vobiz: Carrier error',
    final_agent_variables: null,
    webhook_config: {metadata: {call_id: record.id, campaign_id: record.campaign_id}},
    interaction_transcript: null,
  });
}

function scheduleSandboxSingleCall(callId: string) {
  const varsFor = (c: CallRecord) => ({
    userName: String(c.input_variables.user_name || 'Ananya'),
    program: String(c.input_variables.program_name || 'Digital Literacy'),
    school: String(c.input_variables.school_name || c.customer_name),
    city: String(c.input_variables.city || 'Chennai'),
  });

  setTimeout(() => {
    const c = callsStore.get(callId);
    if (!c || c.status !== 'dialing') return;
    c.status = 'ringing';
    c.updated_at = new Date().toISOString();
    callsStore.set(callId, c);
  }, 650);

  setTimeout(() => {
    const c = callsStore.get(callId);
    if (!c || (c.status !== 'ringing' && c.status !== 'dialing')) return;
    const v = varsFor(c);
    c.status = 'in_call';
    c.transcript = [
      {
        role: 'agent',
        text: `Hi, I am ${v.userName} calling on behalf of a ${v.program} initiative for schools. Is this ${v.school} located in ${v.city}?`,
        turn_id: 1,
      },
    ];
    c.updated_at = new Date().toISOString();
    callsStore.set(callId, c);
  }, 1500);

  setTimeout(() => {
    const c = callsStore.get(callId);
    if (!c || c.status !== 'in_call') return;
    const v = varsFor(c);
    c.transcript = [
      ...c.transcript,
      {role: 'user', text: 'Yes, this is the school office speaking.', turn_id: 2},
      {
        role: 'agent',
        text: `We are conducting a student awareness program on ${v.program} for schools in ${v.city} and would like a brief 15-minute in-person meeting with the Principal or coordinator. Would you be open to scheduling that?`,
        turn_id: 3,
      },
    ];
    c.updated_at = new Date().toISOString();
    callsStore.set(callId, c);
  }, 2600);

  setTimeout(() => {
    const c = callsStore.get(callId);
    if (!c || c.status !== 'in_call') return;
    simulateSandboxWebhook(callId, 'connected');
  }, 3900);
}

async function initiateCall(params: {
  customer_name: string;
  phone_number: string;
  purpose: string;
  preferred_language: string;
  input_variables: Record<string, unknown>;
  campaign_id?: string | null;
  autoSimulate?: boolean;
}): Promise<CallRecord> {
  const cfg = getConfig();
  if (!cfg.sarvamConfigured && !cfg.allowSandboxMode) {
    const missing: string[] = [];
    if (!cfg.sarvamApiKey) missing.push('SARVAM_API_KEY');
    if (!cfg.sarvamOrgId) missing.push('SARVAM_ORG_ID');
    if (!cfg.sarvamWorkspaceId) missing.push('SARVAM_WORKSPACE_ID');
    if (!cfg.sarvamAppId) missing.push('SARVAM_APP_ID');
    if (!cfg.sarvamConnectionId) missing.push('SARVAM_CONNECTION_ID');
    if (!cfg.sarvamAgentPhone) missing.push('SARVAM_AGENT_PHONE_NUMBER');
    const err = new Error(
      `Sandbox mode is disabled. Configure ${missing.join(', ')} in Secrets or .env to place live calls.`,
    ) as Error & {status?: number};
    err.status = 503;
    throw err;
  }

  if (cfg.sarvamAnalyticsConfigured && !cfg.sarvamConfigured) {
    const missing: string[] = [];
    if (!cfg.sarvamConnectionId) missing.push('SARVAM_CONNECTION_ID');
    if (!cfg.sarvamAgentPhone) missing.push('SARVAM_AGENT_PHONE_NUMBER');
    const err = new Error(
      `Sarvam API keys are set, but ${missing.join(' and ')} must also be configured to place live outbound calls.`,
    ) as Error & {status?: number};
    err.status = 400;
    throw err;
  }

  const phone = normalizeE164(params.phone_number);
  const name = params.customer_name.trim();
  if (!name) throw new Error('Customer or school name is required.');

  const now = new Date().toISOString();
  const callId = crypto.randomUUID();
  const campaignId = params.campaign_id || null;
  const mergedVars: Record<string, unknown> = {
    school_name: name,
    customer_name: name,
    purpose: params.purpose,
    preferred_language: params.preferred_language,
    ...sanitizePlainObject(params.input_variables),
  };

  pendingContexts.set(phone, {call_id: callId, input_variables: mergedVars, created_at: now});
  const payload = buildSarvamOutboundPayload(phone, callId, campaignId);

  let attemptId: string;
  let mode: 'live' | 'sandbox';
  if (cfg.sarvamConfigured) {
    const url = `${cfg.sarvamApiBaseUrl}/api/outbounds/v1/orgs/${encodeURIComponent(cfg.sarvamOrgId)}/workspaces/${encodeURIComponent(cfg.sarvamWorkspaceId)}/outbounds`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'X-API-Key': cfg.sarvamApiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      console.error(`[Sarvam Outbound] HTTP ${res.status}: ${text.slice(0, 260)}`);
      const err = new Error(`Sarvam API error (${res.status}): ${text.slice(0, 260) || res.statusText}`) as Error & {status?: number};
      err.status = res.status >= 500 ? 502 : res.status;
      throw err;
    }
    const data = (await res.json()) as {attempt_id?: string};
    if (!data.attempt_id) throw new Error('Sarvam API response missing attempt_id.');
    attemptId = data.attempt_id;
    mode = 'live';
    console.info(`[Sarvam Outbound] Dispatched attempt_id=${attemptId} to=${maskPhone(phone)}`);
  } else {
    attemptId = `sbx_${crypto.randomBytes(8).toString('hex')}`;
    mode = 'sandbox';
  }


  const record: CallRecord = {
    id: callId,
    attempt_id: attemptId,
    interaction_id: null,
    campaign_id: campaignId,
    customer_name: name,
    phone_number: phone,
    purpose: params.purpose,
    preferred_language: params.preferred_language,
    from_number: maskPhone(cfg.sarvamAgentPhone),
    mode,
    status: 'dialing',
    sarvam_status: null,
    duration_seconds: null,
    failure_reason: null,
    appointment_summary: null,
    input_variables: mergedVars,
    final_agent_variables: {},
    transcript: [],
    channel_info: null,
    has_recording: false,
    recording_gcs_uri: null,
    sarvam_request_payload: payload,
    created_at: now,
    updated_at: now,
     call_started_at: null,
  call_ended_at: null,
  };
  callsStore.set(callId, record);

  if (mode === 'sandbox' && params.autoSimulate !== false) {
    scheduleSandboxSingleCall(callId);
  }
  return record;
}

async function runCampaignLoop(campaignId: string) {
  const token = {cancelled: false};
  activeCampaignTimers.set(campaignId, token);
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const cfg = getConfig();

  try {
    while (!token.cancelled) {
      const campaign = campaignsStore.get(campaignId);
      if (!campaign || campaign.status !== 'running') break;
      const next = campaign.contacts.find((c) => c.status === 'pending');
      if (!next) {
        campaign.stats = computeStats(campaign.contacts);
        if (campaign.stats.calling === 0) {
          campaign.status = 'completed';
        }
        campaign.updated_at = new Date().toISOString();
        campaignsStore.set(campaignId, campaign);
        break;
      }

      next.status = 'calling';
      campaign.stats = computeStats(campaign.contacts);
      campaign.updated_at = new Date().toISOString();
      campaignsStore.set(campaignId, campaign);

      try {
        const call = await initiateCall({
          customer_name: next.name,
          phone_number: next.phone,
          purpose: campaign.purpose,
          preferred_language: next.language,
          input_variables: next.input_variables,
          campaign_id: campaign.id,
          autoSimulate: false,
        });
        next.call_id = call.id;
        next.attempt_id = call.attempt_id;
        campaignsStore.set(campaignId, campaign);

        if (call.mode === 'sandbox') {
          await sleep(750);
          if (token.cancelled) break;
          const r = Math.random();
          const outcome = r < 0.45 ? 'connected' : r < 0.65 ? 'reschedule' : r < 0.85 ? 'no_answer' : 'failed';
          simulateSandboxWebhook(call.id, outcome);
        }
      } catch (err) {
        next.status = 'failed';
        next.note = err instanceof Error ? err.message.slice(0, 140) : 'Dispatch failed';
        campaign.stats = computeStats(campaign.contacts);
        campaign.updated_at = new Date().toISOString();
        campaignsStore.set(campaignId, campaign);
      }

      if (token.cancelled) break;
      await sleep(cfg.campaignDelayMs);
    }
  } finally {
    activeCampaignTimers.delete(campaignId);
  }
}

function defaultAnalyticsWindow(startParam?: string, endParam?: string, lookbackDays = 7): {start: string; end: string} {
  const now = new Date();
  const end = (endParam || '').trim() || now.toISOString().replace(/\.\d{3}Z$/, 'Z');
  const startDate = new Date(now.getTime() - lookbackDays * 24 * 60 * 60 * 1000);
  const start = (startParam || '').trim() || startDate.toISOString().replace(/\.\d{3}Z$/, 'Z');
  return {start, end};
}

async function sarvamAnalyticsFetch(subPath: string, query?: URLSearchParams): Promise<globalThis.Response> {
  const cfg = getConfig();
  const base = `${cfg.sarvamApiBaseUrl}/api/analytics/v1/${encodeURIComponent(cfg.sarvamOrgId)}/${encodeURIComponent(cfg.sarvamWorkspaceId)}/${encodeURIComponent(cfg.sarvamAppId)}`;
  const qs = query && Array.from(query.keys()).length > 0 ? `?${query.toString()}` : '';
  return fetch(`${base}${subPath}${qs}`, {
    headers: {'X-API-Key': cfg.sarvamApiKey},
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173' ).split(',').map((v) => v.trim());
  app.use((req: Request, res: Response, next: express.NextFunction) => {
    const origin = req.headers.origin;
    if (origin && (allowedOrigins.includes('*') || allowedOrigins.includes(origin))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-On-Start-Token');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {fileSize: 5 * 1024 * 1024},
  });

  // Optional direct proxy to external Python FastAPI service (server-side env URL only)
  const initialFastApi = getConfig().fastApiUrl;
  let validatedFastApiOrigin = '';
  if (initialFastApi) {
    try {
      const parsed = new URL(initialFastApi);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        validatedFastApiOrigin = parsed.origin + parsed.pathname.replace(/\/+$/, '');
      }
    } catch {
      validatedFastApiOrigin = '';
    }
  }

  if (!validatedFastApiOrigin) {
    await initFirestorePersistence();
  }

  if (validatedFastApiOrigin) {
    app.use('/api', express.raw({type: '*/*', limit: '6mb'}), async (req: Request, res: Response) => {
      try {
        const target = `${validatedFastApiOrigin}${req.originalUrl}`;
        const forwardHeaders: Record<string, string> = {};
        for (const name of ['content-type', 'sarvam-signature', 'sarvam-timestamp', 'x-on-start-token']) {
          const val = req.headers[name];
          if (typeof val === 'string') forwardHeaders[name] = val;
        }
        const upstream = await fetch(target, {
          method: req.method,
          headers: forwardHeaders,
          body:
            req.method === 'GET' || req.method === 'HEAD' || !Buffer.isBuffer(req.body)
              ? undefined
              : new Uint8Array(req.body),
        });
        const ct = upstream.headers.get('content-type');
        if (ct) res.setHeader('content-type', ct);
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.status(upstream.status).send(buf);
      } catch (err) {
        res.status(502).json({detail: err instanceof Error ? err.message : 'Unable to reach FastAPI backend.'});
      }
    });
  } else {
    // Raw body capture for Sarvam HMAC-SHA256 webhook verification BEFORE JSON parsing
    app.post(
      '/api/webhooks/sarvam/outbound',
      express.raw({type: 'application/json', limit: '2mb'}),
      (req: Request, res: Response) => {
        const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(req.body || '');
        const secret = getConfig().sarvamWebhookSecret;
        if (secret) {
          const check = verifySarvamSignature(
            secret,
            typeof req.headers['sarvam-timestamp'] === 'string' ? req.headers['sarvam-timestamp'] : undefined,
            typeof req.headers['sarvam-signature'] === 'string' ? req.headers['sarvam-signature'] : undefined,
            rawBody,
          );
          if (!check.ok) {
            res.status(401).json({detail: check.reason});
            return;
          }
        }
        try {
          const parsed = JSON.parse(rawBody.toString('utf8')) as Record<string, unknown>;
          const record = processOutboundWebhook(parsed);
          res.json({
            received: true,
            attempt_id: String(parsed.attempt_id || ''),
            matched_call_id: record ? record.id : null,
          });
        } catch (err) {
          res.status(400).json({detail: err instanceof Error ? err.message : 'Invalid webhook payload.'});
        }
      },
    );

    app.use(express.json({limit: '1mb'}));

    app.get('/health', (_req: Request, res: Response) => {
      res.json({status: 'ok'});
    });

    app.get('/api/config/status', (req: Request, res: Response) => {
      const cfg = getConfig();
      const base = (envStr('APP_URL') || `${req.protocol}://${req.get('host') || `localhost:${PORT}`}`).replace(/\/+$/, '');
      res.json({
        mode: cfg.sarvamConfigured ? 'live' : 'sandbox',
        backend: 'express-preview',
        sarvam_configured: cfg.sarvamConfigured,
        sarvam_analytics_configured: cfg.sarvamAnalyticsConfigured,
        from_number_display: maskPhone(cfg.sarvamAgentPhone),
        app_version: cfg.sarvamAppVersion,
        database_backend: firestoreActive
          ? 'firestore'
          : envStr('GCP_PROJECT_ID')
            ? 'firestore (fallback: memory)'
            : 'memory',
        storage_backend: envStr('GCS_BUCKET_NAME') ? 'gcs (via FastAPI)' : 'memory',
        webhook_mode: cfg.sarvamWebhookId ? 'stored_webhook_id' : cfg.sarvamWebhookUrl ? 'inline_url' : 'unconfigured',
        webhook_signature_enabled: Boolean(cfg.sarvamWebhookSecret),
        on_start_token_enabled: Boolean(cfg.sarvamOnStartToken),
        campaign_delay_seconds: Number((cfg.campaignDelayMs / 1000).toFixed(1)),
        endpoints: {
          outbound_webhook_url: `${base}/api/webhooks/sarvam/outbound`,
          on_start_hook_url: `${base}/api/webhooks/sarvam/on-start`,
        },
        env_checks: [
          {key: 'SARVAM_API_KEY', configured: Boolean(cfg.sarvamApiKey), required_for_live: true},
          {key: 'SARVAM_ORG_ID', configured: Boolean(cfg.sarvamOrgId), required_for_live: true},
          {key: 'SARVAM_WORKSPACE_ID', configured: Boolean(cfg.sarvamWorkspaceId), required_for_live: true},
          {key: 'SARVAM_APP_ID', configured: Boolean(cfg.sarvamAppId), required_for_live: true},
          {key: 'SARVAM_CONNECTION_ID', configured: Boolean(cfg.sarvamConnectionId), required_for_live: true},
          {key: 'SARVAM_AGENT_PHONE_NUMBER', configured: Boolean(cfg.sarvamAgentPhone), required_for_live: true},
          {key: 'SARVAM_WEBHOOK_ID', configured: Boolean(cfg.sarvamWebhookId), required_for_live: false},
          {key: 'SARVAM_WEBHOOK_SIGNING_SECRET', configured: Boolean(cfg.sarvamWebhookSecret), required_for_live: false},
          {key: 'GCP_PROJECT_ID', configured: Boolean(envStr('GCP_PROJECT_ID')), required_for_live: false},
          {key: 'GCS_BUCKET_NAME', configured: Boolean(envStr('GCS_BUCKET_NAME')), required_for_live: false},
        ],
      });
    });

    

    const handleOnStart = (req: Request, res: Response) => {
      const expected = getConfig().sarvamOnStartToken;
      const provided = typeof req.headers['x-on-start-token'] === 'string' ? req.headers['x-on-start-token'] : '';
      if (expected && (!provided || !safeEqual(expected, provided.trim()))) {
        res.status(401).json({detail: 'Invalid X-On-Start-Token header.'});
        return;
      }
      const source = req.method === 'POST' ? sanitizePlainObject(req.body) : sanitizePlainObject(req.query);
      const nestedUserCfg = sanitizePlainObject(source.user_config);
      const nestedData = sanitizePlainObject(source.data);
      const callId = typeof source.call_id === 'string' ? source.call_id : undefined;
      const rawPhoneCandidate = [
        source.user_phone_number,
        source.user_contact,
        source.user_identifier,
        source.phone_number,
        source.to_number,
        nestedUserCfg.user_phone_number,
        nestedData.user_phone_number,
      ].find((v) => typeof v === 'string' && v.trim());
      const rawPhone = typeof rawPhoneCandidate === 'string' ? rawPhoneCandidate : undefined;
      let vars: Record<string, unknown> = {};
      if (callId && callsStore.has(callId)) {
        vars = callsStore.get(callId)!.input_variables;
      } else if (rawPhone) {
        let key = rawPhone.trim();
        try {
          key = normalizeE164(rawPhone);
        } catch {
          // keep raw key
        }
        vars = pendingContexts.get(key)?.input_variables || {};
      } else if (pendingContexts.size > 0) {
        const latest = Array.from(pendingContexts.values()).pop();
        if (latest) vars = latest.input_variables;
      }
      const flat: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(vars)) {
        if (k !== 'found' && k !== 'variables') flat[k] = v;
      }
      res.json({...flat, found: Object.keys(vars).length > 0, variables: vars});
    };
    app.post('/api/webhooks/sarvam/on-start', handleOnStart);
    app.get('/api/webhooks/sarvam/on-start', handleOnStart);

    app.post('/api/calls/outbound', async (req: Request, res: Response) => {
      try {
        const body = sanitizePlainObject(req.body);
        const record = await initiateCall({
          customer_name: String(body.customer_name || ''),
          phone_number: String(body.phone_number || ''),
          purpose: String(body.purpose || 'Book appointment'),
          preferred_language: String(body.preferred_language || 'Tamil'),
          input_variables: sanitizePlainObject(body.input_variables),
        });
        res.status(201).json(record);
      } catch (err) {
        const status = (err as {status?: number})?.status || 400;
        res.status(status).json({detail: err instanceof Error ? err.message : 'Unable to start call.'});
      }
    });

    let inflightSync: Promise<{synced: number; source: string}> | null = null;

    async function syncRecentLiveCalls(): Promise<{synced: number; source: string}> {
      const cfg = getConfig();
      if (!cfg.sarvamAnalyticsConfigured) {
        syncCsvSheetToDisk();
        return {synced: 0, source: 'sandbox_local'};
      }
      if (inflightSync) return inflightSync;
      inflightSync = (async () => {
        const {start, end} = defaultAnalyticsWindow(undefined, undefined, 90);
        const attemptsQs = new URLSearchParams({start_datetime: start, end_datetime: end, limit: '200'});
        const interactionsQs = new URLSearchParams({
          start_datetime: start,
          end_datetime: end,
          limit: '200',
          include_transcript: 'true',
        });
        const [attemptsRes, interactionsRes] = await Promise.all([
          sarvamAnalyticsFetch('/attempts', attemptsQs),
          sarvamAnalyticsFetch('/interactions', interactionsQs),
        ]);
        if (!attemptsRes.ok && !interactionsRes.ok) {
          const text = await attemptsRes.text().catch(() => '');
          const err = new Error(text || 'Failed to list Sarvam attempts.') as Error & {status?: number};
          err.status = attemptsRes.status >= 500 ? 502 : attemptsRes.status;
          throw err;
        }
        const attemptsData = attemptsRes.ok
          ? ((await attemptsRes.json()) as {items?: Array<Record<string, unknown>>})
          : {items: []};
        const interactionsData = interactionsRes.ok
          ? ((await interactionsRes.json()) as {items?: Array<Record<string, unknown>>})
          : {items: []};

        const interactionMap = new Map<string, Record<string, unknown>>();
        const interactionByJob = new Map<string, Record<string, unknown>>();
        for (const item of interactionsData.items || []) {
          if (typeof item.interaction_id === 'string' && item.interaction_id) {
            interactionMap.set(item.interaction_id, item);
          }
          if (typeof item.job_id === 'string' && item.job_id) {
            interactionByJob.set(item.job_id, item);
          }
        }

        const upsertSyncedRecord = (
          attempt: Record<string, unknown> | null,
          inter: Record<string, unknown> | undefined,
        ) => {
          const attemptId =
            (attempt && typeof attempt.attempt_id === 'string' && attempt.attempt_id) ||
            (inter && typeof inter.job_id === 'string' && inter.job_id) ||
            '';
          const interactionId =
            (attempt && typeof attempt.interaction_id === 'string' && attempt.interaction_id) ||
            (inter && typeof inter.interaction_id === 'string' && inter.interaction_id) ||
            null;
          if (!attemptId && !interactionId) return;

          let record =
            (attemptId ? Array.from(callsStore.values()).find((c) => c.attempt_id === attemptId) : undefined) ||
            (interactionId ? Array.from(callsStore.values()).find((c) => c.interaction_id === interactionId) : undefined);

          const rawInitVars = inter?.initial_agent_variables;
          const initVars = rawInitVars && typeof rawInitVars === 'object' ? sanitizePlainObject(rawInitVars) : {};
          const rawVars = inter?.agent_variables || inter?.final_agent_variables;
          const finalVars = rawVars && typeof rawVars === 'object' ? sanitizePlainObject(rawVars) : {};
          const combinedForName = {...initVars, ...finalVars};

          const rawConnStatus = attempt && typeof attempt.connectivity_status === 'string' ? attempt.connectivity_status : '';
          const connStatus = rawConnStatus || (inter ? 'connected' : '');
// Extract actual call timestamps from Sarvam Analytics
const callStartedAt = parseSarvamUtc(
  inter?.start_datetime || attempt?.start_datetime
);

const callEndedAt = parseSarvamUtc(
  inter?.end_datetime || attempt?.end_datetime
);

          if (!record) {
            const tsCandidate =
              (inter && (inter.started_at || inter.interaction_start_time || inter.created_at)) ||
              (attempt && (attempt.attempted_at || attempt.created_at));
            const createdIso =
              typeof tsCandidate === 'string' && !Number.isNaN(Date.parse(tsCandidate))
                ? new Date(tsCandidate).toISOString()
                : new Date().toISOString();
            const phone = String(
              attempt?.user_contact ||
                inter?.user_contact ||
                attempt?.user_contact_masked ||
                inter?.user_contact_masked ||
                'Unknown',
            );
            const resolvedName =
              cleanText(lookupVar(combinedForName, 'school_name', 'School Name', 'customer_name', 'Contact person name')) ||
              phone;

            record = {
              id: crypto.randomUUID(),
              attempt_id: attemptId || null,
              interaction_id: interactionId,
              campaign_id: null,
              customer_name: resolvedName,
              phone_number: phone,
              purpose: cleanText(initVars.purpose) || 'School awareness appointment',
              preferred_language: cleanText(initVars.preferred_language) || 'English',
              from_number: maskPhone(cfg.sarvamAgentPhone),
              mode: 'live',
              status: 'dialing',
              sarvam_status: connStatus || null,
              duration_seconds: null,
              failure_reason: null,
              appointment_summary: null,
              input_variables: initVars,
              final_agent_variables: {},
              transcript: [],
              channel_info: null,
              has_recording: Boolean(interactionId),
              recording_gcs_uri: null,
              sarvam_request_payload: null,
             created_at: createdIso,
updated_at: createdIso,
call_started_at: callStartedAt,
call_ended_at: callEndedAt,
            };
          } else if (Object.keys(initVars).length > 0) {
            record.input_variables = {...initVars, ...record.input_variables};
          }
          // Update actual call start/end timestamps without overwriting valid values
if (callStartedAt) {
  record.call_started_at = callStartedAt;
}

if (callEndedAt) {
  record.call_ended_at = callEndedAt;
}

          if (interactionId) {
            record.interaction_id = interactionId;
            record.has_recording = true;
          }
          if (inter && typeof inter.duration_in_seconds === 'number') {
            record.duration_seconds = inter.duration_in_seconds;
          }
          if (Object.keys(finalVars).length > 0) {
            record.final_agent_variables = finalVars;
          }
          if (inter && Array.isArray(inter.transcript)) {
            const normalized = normalizeTranscript(inter.transcript);
            if (normalized.length > 0) record.transcript = normalized;
          }
          if (connStatus) {
            record.sarvam_status = connStatus;
            record.status = mapUiStatus(connStatus, record.final_agent_variables);
          }
          record.appointment_summary = summarizeCall(
            record.sarvam_status || 'connected',
            record.status,
            record.final_agent_variables,
            record.failure_reason,
          );
          record.updated_at = new Date().toISOString();
          callsStore.set(record.id, record);
          syncCampaignFromCall(record);

          const normSarvam = (record.sarvam_status || '').trim().toLowerCase();
          if (
            ['connected', 'completed'].includes(normSarvam) ||
            Boolean(inter) ||
            Object.keys(record.final_agent_variables).length > 0
          ) {
            finalizeConnectedRecord(record, record.final_agent_variables);
          }
        };

        const seenInteractionIds = new Set<string>();
        const seenAttemptIds = new Set<string>();
        let synced = 0;
        for (const attempt of attemptsData.items || []) {
          const attemptId = typeof attempt.attempt_id === 'string' ? attempt.attempt_id : '';
          if (attemptId) seenAttemptIds.add(attemptId);
          const interactionId = typeof attempt.interaction_id === 'string' ? attempt.interaction_id : '';
          const inter =
            (interactionId ? interactionMap.get(interactionId) : undefined) ||
            (attemptId ? interactionByJob.get(attemptId) : undefined);
          if (inter && typeof inter.interaction_id === 'string' && inter.interaction_id) {
            seenInteractionIds.add(inter.interaction_id);
          } else if (interactionId) {
            seenInteractionIds.add(interactionId);
          }
          upsertSyncedRecord(attempt, inter);
          synced += 1;
        }
        for (const inter of interactionsData.items || []) {
          const interactionId = typeof inter.interaction_id === 'string' ? inter.interaction_id : '';
          const jobId = typeof inter.job_id === 'string' ? inter.job_id : '';
          if ((interactionId && seenInteractionIds.has(interactionId)) || (jobId && seenAttemptIds.has(jobId))) {
            continue;
          }
          upsertSyncedRecord(null, inter);
          synced += 1;
        }
        return {synced, source: 'sarvam_live'};
      })().finally(() => {
        inflightSync = null;
      });
      return inflightSync;
    }

    app.get('/api/calls', async (req: Request, res: Response) => {
      if (getConfig().sarvamAnalyticsConfigured && callsStore.size === 0) {
        try {
          await syncRecentLiveCalls();
        } catch {
          // Non-fatal on transient Sarvam fetch failure
        }
      }
      const status = typeof req.query.status === 'string' ? req.query.status : '';
      const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
      let items = Array.from(callsStore.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));

      
      if (status && status !== 'all') items = items.filter((c) => c.status === status);
      if (search) {
        items = items.filter(
          (c) =>
            c.customer_name.toLowerCase().includes(search) ||
            c.phone_number.toLowerCase().includes(search) ||
            (c.attempt_id || '').toLowerCase().includes(search) ||
            (c.appointment_summary || '').toLowerCase().includes(search),
        );
      }
      res.json({items, total: items.length});
    });

    app.post('/api/calls/sync-recent', async (_req: Request, res: Response) => {
      const cfg = getConfig();
      if (!cfg.sarvamAnalyticsConfigured) {
        const csvText = syncCsvSheetToDisk();
        const rows = Math.max(0, csvText.trim().split(/\r?\n/).length - 1);
        res.json({synced: 0, csv_rows: rows, source: 'sandbox_local'});
        return;
      }
      try {
        const result = await syncRecentLiveCalls();
        res.json(result);
      } catch (err) {
        const status = (err as {status?: number})?.status || 502;
        res.status(status).json({detail: err instanceof Error ? err.message : 'Unable to sync from Sarvam.'});
      }
    });

    app.get('/api/calls/:callId', (req: Request, res: Response) => {
      const record = callsStore.get(String(req.params.callId));
      if (!record) {
        res.status(404).json({detail: 'Call not found.'});
        return;
      }
      res.json(record);
    });

    app.post('/api/calls/:callId/sync', async (req: Request, res: Response) => {
      const record = callsStore.get(String(req.params.callId));
      if (!record) {
        res.status(404).json({detail: 'Call not found.'});
        return;
      }
      const cfg = getConfig();
      if (!cfg.sarvamAnalyticsConfigured || record.mode !== 'live') {
        res.json(record);
        return;
      }
      try {
        const {start, end} = defaultAnalyticsWindow(undefined, undefined, 90);
        const windowQs = new URLSearchParams({start_datetime: start, end_datetime: end, limit: '200'});
        let interactionId = record.interaction_id;
        if (!interactionId && record.attempt_id) {
          const attemptsRes = await sarvamAnalyticsFetch('/attempts', windowQs);
          if (attemptsRes.ok) {
            const attemptsData = (await attemptsRes.json()) as {items?: Array<Record<string, unknown>>};
            const match = (attemptsData.items || []).find((i) => i.attempt_id === record.attempt_id);
            if (match) {
              if (typeof match.interaction_id === 'string') interactionId = match.interaction_id;
              if (typeof match.connectivity_status === 'string') {
                record.sarvam_status = match.connectivity_status;
                record.status = mapUiStatus(match.connectivity_status, record.final_agent_variables);
              }
            }
          }
        }
        if (interactionId) {
          record.interaction_id = interactionId;
          const trRes = await sarvamAnalyticsFetch(`/transcripts/${encodeURIComponent(interactionId)}`);
          if (trRes.ok) {
            const trData = (await trRes.json()) as {messages?: unknown[]};
            const normalized = normalizeTranscript(trData.messages);
            if (normalized.length > 0) record.transcript = normalized;
          }
          const intQs = new URLSearchParams({start_datetime: start, end_datetime: end, limit: '200', include_transcript: 'true'});
          const intRes = await sarvamAnalyticsFetch('/interactions', intQs);
          if (intRes.ok) {
            const intData = (await intRes.json()) as {items?: Array<Record<string, unknown>>};
            const match = (intData.items || []).find((i) => i.interaction_id === interactionId);
            if (match) {
              if (typeof match.duration_in_seconds === 'number') record.duration_seconds = match.duration_in_seconds;
              if (match.initial_agent_variables && typeof match.initial_agent_variables === 'object') {
                record.input_variables = {...sanitizePlainObject(match.initial_agent_variables), ...record.input_variables};
              }
              const rawVars = match.agent_variables || match.final_agent_variables;
              if (rawVars && typeof rawVars === 'object') {
                record.final_agent_variables = sanitizePlainObject(rawVars);
              }
              if (record.transcript.length === 0 && Array.isArray(match.transcript)) {
                record.transcript = normalizeTranscript(match.transcript);
              }
            }
          }
          record.sarvam_status = record.sarvam_status || 'connected';
          record.status = mapUiStatus(record.sarvam_status, record.final_agent_variables);
          record.appointment_summary = summarizeCall(
            record.sarvam_status,
            record.status,
            record.final_agent_variables,
            record.failure_reason,
          );
          record.has_recording = true;
        }
        if (!record.appointment_summary && record.sarvam_status) {
          record.appointment_summary = summarizeCall(
            record.sarvam_status,
            record.status,
            record.final_agent_variables,
            record.failure_reason,
          );
        }
        record.updated_at = new Date().toISOString();
        callsStore.set(record.id, record);
        syncCampaignFromCall(record);
        const normSarvam = (record.sarvam_status || '').trim().toLowerCase();
        if (['connected', 'completed'].includes(normSarvam) || Boolean(record.interaction_id) || Object.keys(record.final_agent_variables).length > 0) {
          finalizeConnectedRecord(record, record.final_agent_variables);
        }
        res.json(record);
      } catch (err) {
        res.status(502).json({detail: err instanceof Error ? err.message : 'Analytics sync failed.'});
      }
    });

    app.get('/api/calls/:callId/recording', async (req: Request, res: Response) => {
      const record = callsStore.get(String(req.params.callId));
      if (!record) {
        res.status(404).json({detail: 'Call not found.'});
        return;
      }
      if (record.mode !== 'live' || !record.interaction_id || !getConfig().sarvamAnalyticsConfigured) {
        res.status(404).json({detail: 'Recording not available for this call.'});
        return;
      }
      try {
        const audioRes = await sarvamAnalyticsFetch(`/recordings/${encodeURIComponent(record.interaction_id)}`);
        if (!audioRes.ok) {
          res.status(audioRes.status === 404 ? 404 : 502).json({detail: 'Recording not available from Sarvam.'});
          return;
        }
        const buf = Buffer.from(await audioRes.arrayBuffer());
        res.setHeader('Content-Type', 'audio/wav');
        res.send(buf);
      } catch (err) {
        res.status(502).json({detail: err instanceof Error ? err.message : 'Unable to fetch recording.'});
      }
    });

    app.post('/api/calls/:callId/simulate-webhook', (req: Request, res: Response) => {
      if (!getConfig().allowSandboxMode) {
        res.status(403).json({detail: 'Sandbox simulation is disabled.'});
        return;
      }
      const body = sanitizePlainObject(req.body);
      const outcome = String(body.outcome || 'connected');
      if (!['connected', 'reschedule', 'no_answer', 'busy', 'failed'].includes(outcome)) {
        res.status(400).json({detail: 'Invalid outcome.'});
        return;
      }
      const record = simulateSandboxWebhook(
        String(req.params.callId),
        outcome as 'connected' | 'reschedule' | 'no_answer' | 'busy' | 'failed',
      );
      if (!record) {
        res.status(404).json({detail: 'Call not found.'});
        return;
      }
      res.json(record);
    });

    app.post('/api/campaigns/upload', upload.single('file'), (req: Request, res: Response) => {
      try {
        if (!req.file) {
          res.status(400).json({detail: 'Please attach a CSV file.'});
          return;
        }
        const filename = req.file.originalname || 'contacts.csv';
        if (!filename.toLowerCase().endsWith('.csv')) {
          res.status(400).json({detail: 'Please upload a .csv file.'});
          return;
        }
        const text = req.file.buffer.toString('utf8');
        const contacts = parseContactsCsv(text);
        const now = new Date().toISOString();
        const id = crypto.randomUUID();
        const purpose = typeof req.body?.purpose === 'string' && req.body.purpose.trim() ? req.body.purpose.trim() : 'Book appointment';
        const campaign: CampaignRecord = {
          id,
          name: (typeof req.body?.name === 'string' && req.body.name.trim()) || filename.replace(/\.csv$/i, ''),
          source_filename: filename,
          csv_gcs_uri: `memory://campaigns/${id}/${filename.replace(/[^a-zA-Z0-9._-]+/g, '_')}`,
          purpose,
          status: 'ready',
          mode: getConfig().sarvamConfigured ? 'live' : 'sandbox',
          contacts,
          stats: computeStats(contacts),
          created_at: now,
          updated_at: now,
        };
        campaignsStore.set(id, campaign);
        res.status(201).json(campaign);
      } catch (err) {
        res.status(400).json({detail: err instanceof Error ? err.message : 'Unable to parse CSV file.'});
      }
    });

    app.post('/api/campaigns/sample', (_req: Request, res: Response) => {
      const contacts = parseContactsCsv(SAMPLE_CONTACTS_CSV);
      const now = new Date().toISOString();
      const id = crypto.randomUUID();
      const campaign: CampaignRecord = {
        id,
        name: 'Sample clinic outreach',
        source_filename: 'sample_contacts.csv',
        csv_gcs_uri: `memory://campaigns/${id}/sample_contacts.csv`,
        purpose: 'Book appointment',
        status: 'ready',
        mode: getConfig().sarvamConfigured ? 'live' : 'sandbox',
        contacts,
        stats: computeStats(contacts),
        created_at: now,
        updated_at: now,
      };
      campaignsStore.set(id, campaign);
      res.status(201).json(campaign);
    });

    app.get('/api/campaigns', (_req: Request, res: Response) => {
      const items = Array.from(campaignsStore.values()).sort((a, b) => b.created_at.localeCompare(a.created_at));
      res.json({items, total: items.length});
    });

    const campaignSyncAt = new Map<string, number>();

    app.get('/api/campaigns/:campaignId', async (req: Request, res: Response) => {
      const campaignId = String(req.params.campaignId);
      const campaign = campaignsStore.get(campaignId);
      if (!campaign) {
        res.status(404).json({detail: 'Campaign not found.'});
        return;
      }
      if (campaign.contacts.some((c) => c.status === 'calling')) {
        for (const c of campaign.contacts) {
          if (c.status === 'calling' && c.call_id) {
            const call = callsStore.get(c.call_id);
            if (call) syncCampaignFromCall(call);
          }
        }
        const stillCalling = campaign.contacts.some((c) => c.status === 'calling');
        if (stillCalling && getConfig().sarvamAnalyticsConfigured) {
          const lastSync = campaignSyncAt.get(campaignId) || 0;
          if (Date.now() - lastSync >= 2500) {
            campaignSyncAt.set(campaignId, Date.now());
            try {
              await syncRecentLiveCalls();
            } catch {
              // Non-fatal on transient Sarvam analytics error
            }
          }
        }
      }
      res.json(campaignsStore.get(campaignId) || campaign);
    });

    app.post('/api/campaigns/:campaignId/start', (req: Request, res: Response) => {
      const campaign = campaignsStore.get(String(req.params.campaignId));
      if (!campaign) {
        res.status(404).json({detail: 'Campaign not found.'});
        return;
      }
      if (campaign.status !== 'running') {
        campaign.status = 'running';
        campaign.updated_at = new Date().toISOString();
        campaignsStore.set(campaign.id, campaign);
        void runCampaignLoop(campaign.id);
      }
      res.json(campaign);
    });

    app.post('/api/campaigns/:campaignId/stop', (req: Request, res: Response) => {
      const campaign = campaignsStore.get(String(req.params.campaignId));
      if (!campaign) {
        res.status(404).json({detail: 'Campaign not found.'});
        return;
      }
      const token = activeCampaignTimers.get(campaign.id);
      if (token) token.cancelled = true;
      for (const c of campaign.contacts) {
        if (c.status === 'calling' && !c.attempt_id) c.status = 'pending';
      }
      campaign.status = 'stopped';
      campaign.stats = computeStats(campaign.contacts);
      campaign.updated_at = new Date().toISOString();
      campaignsStore.set(campaign.id, campaign);
      res.json(campaign);
    });

    app.delete('/api/campaigns/:campaignId', (req: Request, res: Response) => {
      const campaignId = String(req.params.campaignId);
      const campaign = campaignsStore.get(campaignId);
      if (!campaign) {
        res.status(404).json({detail: 'Campaign not found.'});
        return;
      }
      const token = activeCampaignTimers.get(campaignId);
      if (token) token.cancelled = true;
      activeCampaignTimers.delete(campaignId);
      campaignSyncAt.delete(campaignId);
      campaignsStore.delete(campaignId);
      res.json({deleted: true, id: campaignId});
    });

    app.get('/api/appointments', async (req: Request, res: Response) => {
      if (getConfig().sarvamAnalyticsConfigured && (appointmentsStore.size === 0 || req.query.sync === 'true')) {
        try {
          await syncRecentLiveCalls();
        } catch {
          // Non-fatal if Sarvam analytics momentarily unreachable
        }
      }
      const status = typeof req.query.status === 'string' ? req.query.status : '';
      let items = Array.from(appointmentsStore.values()).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
      if (status && status !== 'all') items = items.filter((a) => a.status === status);
      res.json({items, total: items.length});
    });

    app.get('/api/appointments/csv', (_req: Request, res: Response) => {
      const csvText = syncCsvSheetToDisk();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="appointments_sheet.csv"');
      res.send(csvText);
    });

    app.patch('/api/appointments/:appointmentId', (req: Request, res: Response) => {
      const appt = appointmentsStore.get(String(req.params.appointmentId));
      if (!appt) {
        res.status(404).json({detail: 'Appointment not found.'});
        return;
      }
      const body = sanitizePlainObject(req.body);
      if (
        typeof body.status === 'string' &&
        ['confirmed', 'reschedule_requested', 'not_interested', 'pending_followup', 'cancelled'].includes(body.status)
      ) {
        appt.status = body.status as AppointmentRecord['status'];
        appt.reschedule_requested = appt.status === 'reschedule_requested';
      }
      if (typeof body.appointment_date === 'string') {
        appt.appointment_date = body.appointment_date.trim() || null;
      }
      if (typeof body.preferred_date === 'string') appt.preferred_date = body.preferred_date.trim();
      if (typeof body.preferred_time === 'string') appt.preferred_time = body.preferred_time.trim();
      if (typeof body.contact_person_name === 'string') appt.contact_person_name = body.contact_person_name.trim();
      if (typeof body.contact_person_role === 'string') appt.contact_person_role = body.contact_person_role.trim();
      if (typeof body.notes === 'string') {
        appt.notes = body.notes.trim();
      }
      appt.updated_at = new Date().toISOString();
      appointmentsStore.set(appt.id, appt);
      syncCsvSheetToDisk();
      res.json(appt);
    });

    app.get('/api/analytics/overview', (_req: Request, res: Response) => {
      const calls = Array.from(callsStore.values());
      const total = calls.length;
      const connected = calls.filter((c) => c.status === 'connected').length;
      const reschedule = calls.filter((c) => c.status === 'reschedule').length;
      const notConnected = calls.filter((c) => c.status === 'not_connected').length;
      const failed = calls.filter((c) => c.status === 'failed').length;
      const active = calls.filter((c) => ['pending', 'dialing', 'ringing', 'in_call'].includes(c.status)).length;
      const durations = calls.map((c) => c.duration_seconds).filter((d): d is number => typeof d === 'number');
      const avgDuration = durations.length ? Number((durations.reduce((a, b) => a + b, 0) / durations.length).toFixed(1)) : 0;
      const connectRate = total ? Number((((connected + reschedule) / total) * 100).toFixed(1)) : 0;
      const langMap = new Map<string, number>();
      for (const c of calls) langMap.set(c.preferred_language, (langMap.get(c.preferred_language) || 0) + 1);
      const confirmedAppts = Array.from(appointmentsStore.values()).filter((a) => a.status === 'confirmed').length;

      res.json({
        source: getConfig().sarvamAnalyticsConfigured ? 'sarvam_live' : 'sandbox_local',
        total_calls: total,
        connected,
        reschedule,
        not_connected: notConnected,
        failed,
        active,
        connect_rate_pct: connectRate,
        avg_duration_seconds: avgDuration,
        confirmed_appointments: confirmedAppts,
        by_language: Array.from(langMap.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([language, count]) => ({language, count})),
      });
    });

    app.get('/api/analytics/attempts', async (req: Request, res: Response) => {
      const {start, end} = defaultAnalyticsWindow(
        typeof req.query.start_datetime === 'string' ? req.query.start_datetime : undefined,
        typeof req.query.end_datetime === 'string' ? req.query.end_datetime : undefined,
      );
      if (!getConfig().sarvamAnalyticsConfigured) {
        const items = Array.from(callsStore.values())
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((c) => ({
            attempt_id: c.attempt_id,
            interaction_id: c.interaction_id,
            user_identifier: c.id,
            user_contact: c.phone_number,
            connectivity_status: c.sarvam_status || c.status,
          }));
        res.json({source: 'sandbox_local', start_datetime: start, end_datetime: end, items});
        return;
      }
      try {
        const qs = new URLSearchParams({start_datetime: start, end_datetime: end, limit: '100'});
        const upstream = await sarvamAnalyticsFetch('/attempts', qs);
        const data = (await upstream.json()) as Record<string, unknown>;
        res.status(upstream.status).json({
          source: 'sarvam_live',
          start_datetime: start,
          end_datetime: end,
          ...data,
        });
      } catch (err) {
        res.status(502).json({detail: err instanceof Error ? err.message : 'Unable to fetch attempts.'});
      }
    });

    app.get('/api/analytics/interactions', async (req: Request, res: Response) => {
      const {start, end} = defaultAnalyticsWindow(
        typeof req.query.start_datetime === 'string' ? req.query.start_datetime : undefined,
        typeof req.query.end_datetime === 'string' ? req.query.end_datetime : undefined,
      );
      if (!getConfig().sarvamAnalyticsConfigured) {
        const items = Array.from(callsStore.values())
          .filter((c) => Boolean(c.interaction_id))
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .map((c) => ({
            interaction_id: c.interaction_id,
            job_id: c.attempt_id,
            user_identifier: c.id,
            user_contact: c.phone_number,
            duration_in_seconds: c.duration_seconds,
            agent_variables: c.final_agent_variables,
          }));
        res.json({source: 'sandbox_local', start_datetime: start, end_datetime: end, items});
        return;
      }
      try {
        const qs = new URLSearchParams({start_datetime: start, end_datetime: end, limit: '100'});
        if (req.query.include_transcript === 'true') qs.set('include_transcript', 'true');
        const upstream = await sarvamAnalyticsFetch('/interactions', qs);
        const data = (await upstream.json()) as Record<string, unknown>;
        res.status(upstream.status).json({
          source: 'sarvam_live',
          start_datetime: start,
          end_datetime: end,
          ...data,
        });
      } catch (err) {
        res.status(502).json({detail: err instanceof Error ? err.message : 'Unable to fetch interactions.'});
      }
    });
  }

  // Multer / unexpected API error handler
  app.use('/api', (err: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
    const errObj = err as {code?: string; status?: number; statusCode?: number; message?: string};
    const message = errObj?.message || 'Internal server error.';
    const status =
      errObj?.code === 'LIMIT_FILE_SIZE'
        ? 413
        : typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status < 600
          ? errObj.status
          : 500;
    res.status(status).json({detail: status === 413 ? 'CSV file exceeds the 5 MB limit.' : message});
  });




  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
