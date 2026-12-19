import {RefreshCw} from 'lucide-react';
import {useCallback, useEffect, useState} from 'react';
import {getApiErrorMessage} from '../api/client';
import {
  fetchAnalyticsAttempts,
  fetchAnalyticsInteractions,
  fetchAnalyticsOverview,
} from '../api/voiceApi';
import type {AnalyticsOverview, SarvamAttemptItem, SarvamInteractionItem} from '../types/voice';
import {formatDuration} from '../utils/format';
import {StatusText} from './StatusText';

interface AnalyticsViewProps {
  refreshKey: number;
}

export function AnalyticsView({refreshKey}: AnalyticsViewProps) {
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [feedTab, setFeedTab] = useState<'attempts' | 'interactions'>('attempts');
  const [attempts, setAttempts] = useState<SarvamAttemptItem[]>([]);
  const [interactions, setInteractions] = useState<SarvamInteractionItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, att, inter] = await Promise.all([
        fetchAnalyticsOverview(),
        fetchAnalyticsAttempts(),
        fetchAnalyticsInteractions(),
      ]);
      setOverview(ov);
      setAttempts(att.items || []);
      setInteractions(inter.items || []);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load analytics.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const total = overview?.total_calls ?? 0;
  const outcomes = [
    {label: 'Connected', count: overview?.connected ?? 0, barClass: '[&::-webkit-progress-value]:bg-[#0f6e4e] [&::-moz-progress-bar]:bg-[#0f6e4e]'},
    {label: 'Reschedule', count: overview?.reschedule ?? 0, barClass: '[&::-webkit-progress-value]:bg-[#1d4ed8] [&::-moz-progress-bar]:bg-[#1d4ed8]'},
    {label: 'Not connected', count: overview?.not_connected ?? 0, barClass: '[&::-webkit-progress-value]:bg-[#b4690e] [&::-moz-progress-bar]:bg-[#b4690e]'},
    {label: 'Failed', count: overview?.failed ?? 0, barClass: '[&::-webkit-progress-value]:bg-[#b42318] [&::-moz-progress-bar]:bg-[#b42318]'},
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#e2e6ec] rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#161a23]">Overview</h2>
            <p className="mt-0.5 text-[13px] text-[#596377]">
              {overview?.source === 'sarvam_live'
                ? 'Synced with Agent Tina AI Analytics API'
                : 'Local sandbox counts · switches to Agent Tina Analytics API once credentials are set'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] text-xs font-medium text-[#161a23] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>

        {error && (
          <p role="alert" className="mt-3 text-[13px] font-medium text-[#b42318]">
            {error}
          </p>
        )}

        <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 bg-[#f4f6f9] rounded-lg divide-y lg:divide-y-0 lg:divide-x divide-[#e2e6ec]">
          {[
            ['Total calls', String(total)],
            ['Connect rate', `${overview?.connect_rate_pct ?? 0}%`],
            ['Avg duration', formatDuration(overview?.avg_duration_seconds ?? 0)],
            ['Confirmed appointments', String(overview?.confirmed_appointments ?? 0)],
          ].map(([label, value]) => (
            <div key={label} className="px-4 py-4">
              <div className="text-2xl font-semibold font-display tabular-nums text-[#161a23]">{value}</div>
              <div className="mt-1 text-xs text-[#596377]">{label}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <div className="bg-white border border-[#e2e6ec] rounded-xl p-6">
          <h3 className="text-sm font-semibold text-[#161a23]">Outcome breakdown</h3>
          <div className="mt-4 space-y-4">
            {outcomes.map((item) => {
              const pct = total ? Math.round((item.count / total) * 100) : 0;
              return (
                <div key={item.label}>
                  <div className="flex items-center justify-between text-[13px] mb-1.5">
                    <span className="text-[#161a23] font-medium">{item.label}</span>
                    <span className="font-mono text-xs tabular-nums text-[#596377]">
                      {item.count} · {pct}%
                    </span>
                  </div>
                  <progress
                    value={item.count}
                    max={Math.max(total, 1)}
                    className={`block w-full h-1.5 rounded-full overflow-hidden appearance-none bg-[#eceff4] [&::-webkit-progress-bar]:bg-[#eceff4] ${item.barClass}`}
                  />
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-[#e2e6ec] rounded-xl p-6">
          <h3 className="text-sm font-semibold text-[#161a23]">Calls by language</h3>
          {!overview || overview.by_language.length === 0 ? (
            <p className="mt-4 text-sm text-[#596377]">Run a single call or campaign to view language distribution.</p>
          ) : (
            <div className="mt-4 space-y-3">
              {overview.by_language.map((row) => (
                <div key={row.language} className="flex items-center justify-between py-2 border-b border-[#eceff4] last:border-b-0 text-sm">
                  <span className="text-[#161a23] font-medium">{row.language}</span>
                  <span className="font-mono text-xs tabular-nums text-[#596377]">{row.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="bg-white border border-[#e2e6ec] rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[#161a23]">Agent Tina Analytics records</h3>
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#f1f3f7] rounded-lg">
            <button
              type="button"
              onClick={() => setFeedTab('attempts')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                feedTab === 'attempts' ? 'bg-white text-[#161a23]' : 'text-[#596377] hover:text-[#161a23]'
              }`}
            >
              Attempts
            </button>
            <button
              type="button"
              onClick={() => setFeedTab('interactions')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                feedTab === 'interactions' ? 'bg-white text-[#161a23]' : 'text-[#596377] hover:text-[#161a23]'
              }`}
            >
              Interactions
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          {feedTab === 'attempts' ? (
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#e2e6ec] text-left text-xs font-medium text-[#596377]">
                  <th className="py-2.5 pr-4">attempt_id</th>
                  <th className="py-2.5 pr-4">user_contact</th>
                  <th className="py-2.5 pr-4">connectivity_status</th>
                  <th className="py-2.5">interaction_id</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eceff4]">
                {attempts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-[#596377]">
                      No attempts recorded yet.
                    </td>
                  </tr>
                ) : (
                  attempts.map((item, idx) => (
                    <tr key={item.attempt_id || idx} className="h-10">
                      <td className="py-2 pr-4 font-mono text-xs text-[#161a23] whitespace-nowrap">
                        {item.attempt_id || '–'}
                      </td>
                      <td className="py-2 pr-4 font-mono text-xs tabular-nums text-[#161a23] whitespace-nowrap">
                        {item.user_contact_masked || item.user_contact || '–'}
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap">
                        <StatusText status={item.connectivity_status || 'pending'} />
                      </td>
                      <td className="py-2 font-mono text-xs text-[#596377] max-w-[260px] truncate">
                        {item.interaction_id || '–'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#e2e6ec] text-left text-xs font-medium text-[#596377]">
                  <th className="py-2.5 pr-4">interaction_id</th>
                  <th className="py-2.5 pr-4">user_contact</th>
                  <th className="py-2.5 pr-4 text-right">duration_in_seconds</th>
                  <th className="py-2.5">job_id</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eceff4]">
                {interactions.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-[#596377]">
                      No connected interactions recorded yet.
                    </td>
                  </tr>
                ) : (
                  interactions.map((item, idx) => (
                    <tr key={item.interaction_id || idx} className="h-10">
                      <td className="py-2 pr-4 font-mono text-xs text-[#161a23] max-w-[260px] truncate">
                        {item.interaction_id || '–'}
                      </td>
                      <td className="py-2 pr-4 font-mono text-xs tabular-nums text-[#161a23] whitespace-nowrap">
                        {item.user_contact_masked || item.user_contact || '–'}
                      </td>
                      <td className="py-2 pr-4 text-right font-mono text-xs tabular-nums text-[#161a23] whitespace-nowrap">
                        {item.duration_in_seconds !== null && item.duration_in_seconds !== undefined
                          ? `${item.duration_in_seconds}s`
                          : '–'}
                      </td>
                      <td className="py-2 font-mono text-xs text-[#596377] whitespace-nowrap">
                        {item.job_id || '–'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
