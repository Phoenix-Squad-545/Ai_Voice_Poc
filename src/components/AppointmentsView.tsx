import {ArrowUpDown, Download, RefreshCw} from 'lucide-react';
import {useMemo, useState} from 'react';
import {getApiErrorMessage} from '../api/client';
import {syncRecentCalls, updateAppointment} from '../api/voiceApi';
import type {AppointmentRecord, AppointmentStatus} from '../types/voice';
import {exportAppointmentsToCsv} from '../utils/format';
import {StatusText} from './StatusText';

interface AppointmentsViewProps {
  appointments: AppointmentRecord[];
  onUpdated: (appt: AppointmentRecord) => void;
  onSynced: () => void;
  onSelectCallId: (callId: string) => void;
  onStartNewCall: () => void;
}

type AppointmentSortMode =
  | 'updated_desc'
  | 'status_confirmed'
  | 'status_rescheduled'
  | 'status_pending'
  | 'slot_asc'
  | 'contact_asc';

const FILTERS: Array<{id: 'all' | AppointmentStatus; label: string}> = [
  {id: 'all', label: 'All'},
  {id: 'confirmed', label: 'Confirmed'},
  {id: 'reschedule_requested', label: 'Rescheduled'},
  {id: 'pending_followup', label: 'Pending'},
  {id: 'not_interested', label: 'Not interested'},
  {id: 'cancelled', label: 'Cancelled'},
];

const STATUS_ORDERS: Record<'status_confirmed' | 'status_rescheduled' | 'status_pending', Record<AppointmentStatus, number>> = {
  status_confirmed: {
    confirmed: 0,
    reschedule_requested: 1,
    pending_followup: 2,
    not_interested: 3,
    cancelled: 4,
  },
  status_rescheduled: {
    reschedule_requested: 0,
    confirmed: 1,
    pending_followup: 2,
    not_interested: 3,
    cancelled: 4,
  },
  status_pending: {
    pending_followup: 0,
    reschedule_requested: 1,
    confirmed: 2,
    not_interested: 3,
    cancelled: 4,
  },
};

export function AppointmentsView({
  appointments,
  onUpdated,
  onSynced,
  onSelectCallId,
  onStartNewCall,
}: AppointmentsViewProps) {
  const [filter, setFilter] = useState<'all' | AppointmentStatus>('all');
  const [sortBy, setSortBy] = useState<AppointmentSortMode>('slot_asc');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);


  
  const counts = useMemo(() => {
    const map: Record<string, number> = {all: appointments.length};
    for (const appt of appointments) {
      map[appt.status] = (map[appt.status] || 0) + 1;
    }
    return map;
  }, [appointments]);

  const filtered = useMemo(() => {
    const base = filter === 'all' ? [...appointments] : appointments.filter((a) => a.status === filter);
    base.sort((a, b) => {
      if (sortBy === 'status_confirmed' || sortBy === 'status_rescheduled' || sortBy === 'status_pending') {
        const order = STATUS_ORDERS[sortBy];
        const diff = (order[a.status] ?? 9) - (order[b.status] ?? 9);
        if (diff !== 0) return diff;
        return b.updated_at.localeCompare(a.updated_at);
      }
      if (sortBy === 'slot_asc') {
        const slotA = [a.preferred_date, a.preferred_time].filter(Boolean).join(' ') || a.appointment_date || 'zzz';
        const slotB = [b.preferred_date, b.preferred_time].filter(Boolean).join(' ') || b.appointment_date || 'zzz';
        return slotA.localeCompare(slotB);
      }
      if (sortBy === 'contact_asc') {
        const nameA = (a.phone_number || '').toLowerCase();
        const nameB = (b.phone_number || '').toLowerCase();
        return nameA.localeCompare(nameB);
      }
      return b.updated_at.localeCompare(a.updated_at);
    });
    return base;
  }, [appointments, filter, sortBy]);

  const handleStatusChange = async (id: string, status: AppointmentStatus) => {
    setSavingId(id);
    setError(null);
    try {
      const updated = await updateAppointment(id, {status});
      onUpdated(updated);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to update appointment.'));
    } finally {
      setSavingId(null);
    }
  };

  const handleSyncRecent = async () => {
    setSyncing(true);
    setError(null);
    setSyncNotice(null);
    try {
      const result = await syncRecentCalls();
      setSyncNotice(
        result.source === 'sarvam_live'
          ? `Synced ${result.synced} recent Agent Tina call${result.synced === 1 ? '' : 's'} to CSV sheet.`
          : 'Refreshed sandbox appointments and CSV sheet.',
      );
      onSynced();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to sync recent calls from Agent Tina.'));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="bg-white border border-[#e2e6ec] rounded-xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#161a23]">Appointments &amp; CSV Sheet</h2>
          <p className="mt-0.5 text-[13px] text-[#596377]">
            Captures connected call output variables into <code className="font-mono text-xs text-[#161a23]">appointments_sheet.csv</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSyncRecent()}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] disabled:opacity-50 text-xs font-medium text-[#161a23] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{syncing ? 'Syncing…' : 'Sync from Agent Tina'}</span>
          </button>
          <button
            type="button"
            onClick={() => exportAppointmentsToCsv(filtered.length > 0 ? filtered : appointments)}
            disabled={appointments.length === 0}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#4338ca] hover:bg-[#3730a3] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Download CSV Sheet</span>
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#f1f3f7] rounded-lg overflow-x-auto">
          {FILTERS.map((item) => {
            const count = counts[item.id] || 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  filter === item.id ? 'bg-white text-[#161a23]' : 'text-[#596377] hover:text-[#161a23]'
                }`}
              >
                {item.label}
                {count > 0 ? ` (${count})` : ''}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="appointment-sort" className="inline-flex items-center gap-1.5 text-xs text-[#596377]">
            <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Sort</span>
          </label>
          <select
            id="appointment-sort"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as AppointmentSortMode)}
            className="h-9 px-2.5 rounded-lg border border-[#dce1e8] bg-[#f8f9fb] text-xs font-medium text-[#161a23] focus:bg-white focus:border-[#4338ca] cursor-pointer"
          >
            <option value="updated_desc">Newest updated</option>
            <option value="status_confirmed">Status: Confirmed first</option>
            <option value="status_rescheduled">Status: Rescheduled first</option>
            <option value="status_pending">Status: Pending first</option>
            <option value="slot_asc">Appointment slot</option>
            <option value="contact_asc">Contact details (A–Z)</option>
          </select>
        </div>
      </div>

      {syncNotice && <p className="mt-2.5 text-xs font-medium text-[#0f6e4e]">{syncNotice}</p>}

      {error && (
        <p role="alert" className="mt-3 text-[13px] font-medium text-[#b42318]">
          {error}
        </p>
      )}

      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b border-[#e2e6ec] text-left text-xs font-medium text-[#596377]">
              <th className="py-2.5 pr-4">Contact details</th>
              <th className="py-2.5 pr-4">Contact person</th>
              <th className="py-2.5 pr-4">Appointment slot</th>
              <th className="py-2.5 pr-4">Call summary</th>
              <th className="py-2.5 pr-4">Appointment status</th>
              <th className="py-2.5 pr-4">Notes</th>
              <th className="py-2.5 text-right">Call</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#eceff4]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-10 text-center">
                  <p className="text-sm text-[#596377]">
                    {appointments.length === 0
                      ? 'No appointments recorded yet.'
                      : 'No appointments match this status.'}
                  </p>
                  {appointments.length === 0 && (
                    <button
                      type="button"
                      onClick={onStartNewCall}
                      className="mt-3 h-9 px-4 rounded-lg bg-[#4338ca] hover:bg-[#3730a3] text-white text-xs font-medium transition-colors cursor-pointer"
                    >
                      Start a test call
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              filtered.map((appt) => {
                const phoneDisplay = appt.phone_number || '–';
                const slotDisplay =
                  [appt.preferred_date, appt.preferred_time].filter(Boolean).join(' · ') ||
                  appt.appointment_date ||
                  '–';
                return (
                  <tr key={appt.id} className="h-14 hover:bg-[#f6f7f9] transition-colors">
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <div className="font-medium font-mono text-[#161a23] tabular-nums">{phoneDisplay}</div>
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <div className="text-[#161a23]">{appt.contact_person_name || '–'}</div>
                      {appt.contact_person_role && (
                        <div className="text-xs text-[#596377]">{appt.contact_person_role}</div>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-[#161a23] font-mono text-xs tabular-nums whitespace-nowrap">
                      {slotDisplay}
                    </td>
                    <td
                      className="py-2.5 pr-4 text-xs text-[#161a23] max-w-[240px] truncate"
                      title={appt.call_summary || undefined}
                    >
                      {appt.call_summary || '–'}
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <select
                          aria-label={`Update status for ${phoneDisplay}`}
                          value={appt.status}
                          disabled={savingId === appt.id}
                          onChange={(e) => void handleStatusChange(appt.id, e.target.value as AppointmentStatus)}
                          className="h-8 px-2 rounded-md border border-[#dce1e8] bg-white text-xs font-medium text-[#161a23] focus:border-[#4338ca] cursor-pointer"
                        >
                          <option value="confirmed">Confirmed</option>
                          <option value="reschedule_requested">Callback / Reschedule</option>
                          <option value="not_interested">Not interested</option>
                          <option value="pending_followup">Pending follow-up</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                        <StatusText status={appt.status} className="hidden xl:inline-flex" />
                      </div>
                    </td>
                    <td className="py-2.5 pr-4 text-xs text-[#596377] max-w-[180px] truncate" title={appt.notes || undefined}>
                      {appt.notes || '–'}
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectCallId(appt.call_id)}
                        className="text-xs font-medium text-[#4338ca] hover:text-[#3730a3] cursor-pointer"
                      >
                        View call
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
