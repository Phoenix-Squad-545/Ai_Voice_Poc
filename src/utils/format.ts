import type {AppointmentRecord, AppointmentStatus, CallRecord, ContactStatus, UiCallStatus} from '../types/voice';

export type AnyStatus = UiCallStatus | ContactStatus | AppointmentStatus;

export function isActiveCallStatus(status: string): boolean {
  return status === 'dialing' || status === 'ringing' || status === 'in_call' || status === 'calling';
}

export function formatStatusLabel(status: AnyStatus | string): string {
  const map: Record<string, string> = {
    idle: 'Idle',
    pending: 'Pending',
    dialing: 'Dialing',
    ringing: 'Ringing',
    in_call: 'In call',
    calling: 'Calling',
    connected: 'Connected',
    not_connected: 'Not connected',
    no_answer: 'No answer',
    busy: 'Busy',
    failed: 'Failed',
    reschedule: 'Reschedule',
    confirmed: 'Confirmed',
    reschedule_requested: 'Callback / Reschedule',
    not_interested: 'Not interested',
    pending_followup: 'Pending follow-up',
    cancelled: 'Cancelled',
  };
  return map[status] || status;
}

export function statusTextClass(status: AnyStatus | string): string {
  switch (status) {
    case 'connected':
    case 'confirmed':
      return 'text-[#0f6e4e]';
    case 'in_call':
      return 'text-[#0f6e4e]';
    case 'dialing':
    case 'ringing':
    case 'calling':
    case 'reschedule':
    case 'reschedule_requested':
      return 'text-[#1d4ed8]';
    case 'not_connected':
    case 'no_answer':
    case 'busy':
    case 'pending_followup':
      return 'text-[#8f5700]';
    case 'failed':
    case 'cancelled':
      return 'text-[#b42318]';
    case 'not_interested':
    default:
      return 'text-[#596377]';
  }
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '–';
  const total = Math.max(0, Math.round(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '–';
  return date.toLocaleTimeString([], {hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true});
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '–';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function formatCallDateTimeParts(
  iso: string
): { date: string; time: string } {
  if (!iso) return { date: '–', time: '' };

  const d = new Date(iso);

  if (Number.isNaN(d.getTime())) {
    return { date: '–', time: '' };
  }

  return {
    date: d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    }),

    time: d.toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
    }),
  };
}

function escapeCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (text && ['=', '+', '-', '@', '\t', '\r'].includes(text[0])) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function exportCallsToCsv(calls: CallRecord[]): void {
  const header = ['Time', 'Name', 'Phone', 'Language', 'Purpose', 'Status', 'Duration (s)', 'Appointment', 'Attempt ID', 'Interaction ID'];
  const rows = calls.map((c) => [
    c.created_at,
    c.customer_name,
    c.phone_number,
    c.preferred_language,
    c.purpose,
    formatStatusLabel(c.status),
    c.duration_seconds ?? '',
    c.appointment_summary ?? '',
    c.attempt_id ?? '',
    c.interaction_id ?? '',
  ]);
  const csv = [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `voice-call-log-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportAppointmentsToCsv(appointments: AppointmentRecord[]): void {
  const header = [
    'Contact details',
    'Contact person',
    'Appointment slot',
    'Call summary',
    'Appointment status',
    'Note',
  ];
  const rows = appointments.map((appt) => {
    const contactDetailsCell = appt.phone_number || '-';
    const contactCell =
      appt.contact_person_name && appt.contact_person_role
        ? `${appt.contact_person_name} (${appt.contact_person_role})`
        : appt.contact_person_name || appt.contact_person_role || '-';
    const slotCell =
      [appt.preferred_date, appt.preferred_time].filter(Boolean).join(' · ') ||
      appt.appointment_date ||
      '-';
    const summaryCell = appt.call_summary || '-';
    const statusCell = appt.appointment_status || formatStatusLabel(appt.status);
    const noteCell = appt.notes || '-';
    return [contactDetailsCell, contactCell, slotCell, summaryCell, statusCell, noteCell];
  });
  const csv = `\uFEFF${[header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}\r\n`;
  const blob = new Blob([csv], {type: 'text/csv;charset=utf-8'});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `appointments_sheet-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function normalizeVarKey(key: string): string {
  return key.replace(/[\s_-]+/g, '').toLowerCase();
}

export function lookupOutputVar(vars: Record<string, unknown>, ...keys: string[]): unknown {
  const targets = new Set(keys.map(normalizeVarKey));
  for (const [k, v] of Object.entries(vars)) {
    if (targets.has(normalizeVarKey(k))) {
      return v;
    }
  }
  return undefined;
}
