import {RefreshCw, X} from 'lucide-react';
import {useState} from 'react';
import {getApiErrorMessage} from '../api/client';
import {getRecordingUrl, syncCallAnalytics} from '../api/voiceApi';
import type {CallRecord} from '../types/voice';
import {formatDateTime, formatDuration} from '../utils/format';
import {StatusText} from './StatusText';

interface CallDetailDrawerProps {
  call: CallRecord | null;
  onClose: () => void;
  onUpdated: (call: CallRecord) => void;
}

export function CallDetailDrawer({call, onClose, onUpdated}: CallDetailDrawerProps) {
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!call) return null;

  const handleSync = async () => {
    setSyncing(true);
    setError(null);
    try {
      const latest = await syncCallAnalytics(call.id);
      onUpdated(latest);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to sync from Agent Tina Analytics.'));
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Call details">
      <button
        type="button"
        aria-label="Close call details"
        onClick={onClose}
        className="fixed inset-0 bg-[#161a23]/25 cursor-default"
      />
      <aside className="relative z-10 w-full max-w-lg bg-white border-l border-[#e2e6ec] h-full overflow-y-auto p-6 flex flex-col gap-6">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-[#161a23] truncate">{call.customer_name}</h2>
            <p className="mt-0.5 font-mono text-xs tabular-nums text-[#596377]">
              {call.phone_number} · {formatDateTime(call.created_at)}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {call.mode === 'live' && (
              <button
                type="button"
                onClick={handleSync}
                disabled={syncing}
                className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] text-xs font-medium text-[#161a23] cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                <span>Sync</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg hover:bg-[#eceff4] text-[#596377] hover:text-[#161a23] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {error && <p className="text-[13px] font-medium text-[#b42318]">{error}</p>}

        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm border-y border-[#e2e6ec] py-4">
          <div>
            <dt className="text-xs text-[#596377]">Status</dt>
            <dd className="mt-0.5">
              <StatusText status={call.status} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#596377]">Duration</dt>
            <dd className="mt-0.5 font-mono text-xs tabular-nums text-[#161a23]">
              {formatDuration(call.duration_seconds)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#596377]">Purpose</dt>
            <dd className="mt-0.5 text-[#161a23]">{call.purpose}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#596377]">Language</dt>
            <dd className="mt-0.5 text-[#161a23]">{call.preferred_language}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-xs text-[#596377]">attempt_id</dt>
            <dd className="mt-0.5 font-mono text-xs text-[#161a23] break-all">{call.attempt_id || '–'}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-xs text-[#596377]">interaction_id</dt>
            <dd className="mt-0.5 font-mono text-xs text-[#161a23] break-all">{call.interaction_id || '–'}</dd>
          </div>
          {call.failure_reason && (
            <div className="col-span-2">
              <dt className="text-xs text-[#596377]">failure_reason</dt>
              <dd className="mt-0.5 text-[13px] text-[#b42318]">{call.failure_reason}</dd>
            </div>
          )}
        </dl>

        {call.has_recording && (
          <div>
            <h3 className="text-sm font-semibold text-[#161a23] mb-2">Recording</h3>
            <audio controls className="w-full h-9" src={getRecordingUrl(call.id)} preload="none" />
          </div>
        )}

        <div>
          <h3 className="text-sm font-semibold text-[#161a23] mb-2">Transcript</h3>
          <div className="bg-[#f3f5f8] rounded-lg p-4 space-y-2.5 text-sm leading-relaxed">
            {call.transcript.length === 0 ? (
              <p className="text-[#596377]">No transcript recorded.</p>
            ) : (
              call.transcript.map((turn, idx) => (
                <p key={idx}>
                  <span className={`font-semibold mr-1.5 ${turn.role === 'agent' ? 'text-[#4338ca]' : 'text-[#475467]'}`}>
                    {turn.role === 'agent' ? 'Agent:' : 'Customer:'}
                  </span>
                  <span className="text-[#161a23]">{turn.text}</span>
                </p>
              ))
            )}
          </div>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-[#161a23] mb-2">final_agent_variables</h3>
          <pre className="p-3 rounded-lg bg-[#f3f5f8] text-xs font-mono text-[#161a23] overflow-x-auto">
            {JSON.stringify(call.final_agent_variables || {}, null, 2)}
          </pre>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-[#161a23] mb-2">Input variables</h3>
          <pre className="p-3 rounded-lg bg-[#f3f5f8] text-xs font-mono text-[#161a23] overflow-x-auto">
            {JSON.stringify(call.input_variables || {}, null, 2)}
          </pre>
        </div>
      </aside>
    </div>
  );
}
