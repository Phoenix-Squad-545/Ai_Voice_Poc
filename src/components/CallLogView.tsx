import {Download, RefreshCw, Search,ChevronLeft, ChevronRight,} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import type {CallRecord} from '../types/voice';
import {exportCallsToCsv, formatCallDateTimeParts, formatDuration} from '../utils/format';
import {DateRangeFilter, DEFAULT_DATE_RANGE, resolveDateRangeBounds, type DateRangeSelection} from './DateRangeFilter';
import {StatusText} from './StatusText';



interface CallLogViewProps {
  calls: CallRecord[];
  loading: boolean;
  onRefresh: () => void;
  onSelectCall: (call: CallRecord) => void;
  onStartNewCall: () => void;
}

const FILTERS = [
  {id: 'all', label: 'All'},
  {id: 'connected', label: 'Connected'},
  {id: 'reschedule', label: 'Reschedule'},
  {id: 'not_connected', label: 'Not connected'},
  {id: 'failed', label: 'Failed'},
];

export function CallLogView({calls, loading, onRefresh, onSelectCall, onStartNewCall}: CallLogViewProps) {
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [dateRange, setDateRange] = useState<DateRangeSelection>(DEFAULT_DATE_RANGE);
const PAGE_SIZE_OPTIONS = [10, 25, 50];
// (put the const above outside the component)

const [page, setPage] = useState(1);
const [pageSize, setPageSize] = useState(10);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const {startMs, endMs} = resolveDateRangeBounds(dateRange);
    return calls.filter((call) => {
      if (filter !== 'all' && call.status !== filter) return false;
      if (startMs !== null || endMs !== null) {
        const ts = Date.parse(call.created_at);
        if (Number.isNaN(ts)) return false;
        if (startMs !== null && ts < startMs) return false;
        if (endMs !== null && ts > endMs) return false;
      }
      if (!q) return true;
      return (
        call.customer_name.toLowerCase().includes(q) ||
        call.phone_number.toLowerCase().includes(q) ||
        (call.attempt_id || '').toLowerCase().includes(q) ||
        (call.appointment_summary || '').toLowerCase().includes(q)
      );
    });
  }, [calls, filter, search, dateRange]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
const currentPage = Math.min(page, totalPages);
const startIndex = (currentPage - 1) * pageSize;
const paginated = useMemo(
  () => filtered.slice(startIndex, startIndex + pageSize),
  [filtered, startIndex, pageSize],
);

useEffect(() => {
  setPage(1);
}, [filter, search, dateRange, pageSize]);

  return (
    <div className="bg-white border border-[#e2e6ec] rounded-xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-base font-semibold text-[#161a23]">Call history</h2>
          <span className="text-xs text-[#596377] tabular-nums">
            {filtered.length} {filtered.length === 1 ? 'call' : 'calls'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportCallsToCsv(filtered)}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium text-[#161a23] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] text-xs font-medium text-[#161a23] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#f1f3f7] rounded-lg overflow-x-auto">
          {FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setFilter(item.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                filter === item.id
                  ? 'bg-white text-[#161a23]'
                  : 'text-[#596377] hover:text-[#161a23]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <DateRangeFilter value={dateRange} onChange={setDateRange} />

          <div className="relative w-full sm:w-60">
            <Search className="h-4 w-4 text-[#596377] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, ID…"
              aria-label="Search call history"
              className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#dce1e8] bg-[#f8f9fb] text-[13px] text-[#161a23] focus:bg-white focus:border-[#4338ca]"
            />
          </div>
        </div>
      </div>

      <div className="mt-5 overflow-x-auto">
        <table className="w-full text-sm border-collapse">
          <thead>
            <tr className="border-b border-[#e2e6ec] text-left text-xs font-medium text-[#596377]">
              <th className="py-2.5 pr-4">Date &amp; time</th>
              <th className="py-2.5 pr-4">Name</th>
              <th className="py-2.5 pr-4">Phone</th>
              <th className="py-2.5 pr-4">Status</th>
              <th className="py-2.5 pr-4 text-right">Duration</th>
              <th className="py-2.5">Appointment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#eceff4]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center">
                  <p className="text-sm text-[#596377]">
                    {calls.length === 0 ? 'No calls yet.' : 'No calls match the current filter.'}
                  </p>
                  {calls.length === 0 && (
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
              paginated.map((call) => {
                const timestamp =
  call.call_started_at ||
  call.created_at ||
  '';

const { date, time } = formatCallDateTimeParts(timestamp);
 
  
                return (
                  <tr
                    key={call.id}
                    onClick={() => onSelectCall(call)}
                    className="h-12 hover:bg-[#f6f7f9] cursor-pointer transition-colors"
                  >
                    <td className="py-2.5 pr-4 font-mono text-xs tabular-nums whitespace-nowrap">
                      <div className="text-[#161a23]">{date}</div>
                      {time && <div className="text-[11px] text-[#596377]">{time}</div>}
                    </td>
                    <td className="py-2.5 pr-4 font-medium text-[#161a23] whitespace-nowrap">
                      {call.customer_name}
                    </td>
                    <td className="py-2.5 pr-4 font-mono text-[13px] tabular-nums text-[#161a23] whitespace-nowrap">
                      {call.phone_number}
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <StatusText status={call.status} />
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-xs tabular-nums text-[#596377] whitespace-nowrap">
                      {formatDuration(call.duration_seconds)}
                    </td>
                    <td className="py-2.5 text-[#161a23] max-w-[260px] truncate">
                      {call.appointment_summary || '–'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
{filtered.length > 0 && (
  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#eceff4] pt-4">
    <div className="flex items-center gap-3 text-xs text-[#596377]">
      <span className="tabular-nums">
        {startIndex + 1}–{Math.min(startIndex + pageSize, filtered.length)} of {filtered.length}
      </span>
      <label className="flex items-center gap-1.5">
        <span>Rows</span>
        <select
          value={pageSize}
          onChange={(e) => setPageSize(Number(e.target.value))}
          aria-label="Rows per page"
          className="h-8 px-2 rounded-lg border border-[#dce1e8] bg-[#f8f9fb] text-xs text-[#161a23] cursor-pointer"
        >
          {PAGE_SIZE_OPTIONS.map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
      </label>
    </div>

    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => setPage(currentPage - 1)}
        disabled={currentPage === 1}
        aria-label="Previous page"
        className="inline-flex items-center justify-center h-8 w-8 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] disabled:opacity-45 disabled:cursor-not-allowed text-[#161a23] cursor-pointer"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      <span className="text-xs text-[#596377] tabular-nums">
        Page {currentPage} of {totalPages}
      </span>
      <button
        type="button"
        onClick={() => setPage(currentPage + 1)}
        disabled={currentPage === totalPages}
        aria-label="Next page"
        className="inline-flex items-center justify-center h-8 w-8 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] disabled:opacity-45 disabled:cursor-not-allowed text-[#161a23] cursor-pointer"
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  </div>
)}
      {/* <p className="mt-4 text-[13px] text-[#596377]">
        Persists to Google Cloud Firestore when <code className="font-mono text-xs text-[#161a23]">GCP_PROJECT_ID</code> is set and writes connected outcomes to the Appointments CSV sheet.
      </p> */}
    </div>
  );
}
