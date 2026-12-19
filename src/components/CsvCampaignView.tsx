import {Trash2, Upload} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {getApiErrorMessage} from '../api/client';
import {
  deleteCampaign,
  fetchCampaign,
  fetchCampaigns,
  loadSampleCampaign,
  startCampaign,
  stopCampaign,
  uploadCampaignCsv,
} from '../api/voiceApi';
import type {CampaignRecord, ConfigStatus} from '../types/voice';
import {StatusText} from './StatusText';

interface CsvCampaignViewProps {
  config: ConfigStatus | null;
  onSelectCallId: (callId: string) => void;
  onDataChanged: () => void;
}

export function CsvCampaignView({config, onSelectCallId, onDataChanged}: CsvCampaignViewProps) {
  const [campaigns, setCampaigns] = useState<CampaignRecord[]>([]);
  const [active, setActive] = useState<CampaignRecord | null>(null);
  const [purpose, setPurpose] = useState('School awareness appointment');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onDataChangedRef = useRef(onDataChanged);
  onDataChangedRef.current = onDataChanged;

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetchCampaigns();
        setCampaigns(res.items);
        if (res.items.length > 0) {
          setActive((prev) => prev || res.items[0]);
        }
      } catch {
        // Ignore initial load error; user can upload fresh CSV
      }
    })();
  }, []);

  const hasCallingContacts = (active?.stats.calling ?? 0) > 0;

  useEffect(() => {
    if (!active || (active.status !== 'running' && !hasCallingContacts)) return;
    const id = active.id;
    const timer = window.setInterval(async () => {
      try {
        const latest = await fetchCampaign(id);
        setActive(latest);
        setCampaigns((prev) => prev.map((c) => (c.id === latest.id ? latest : c)));
        onDataChangedRef.current();
      } catch {
        // Retry next tick
      }
    }, 900);
    return () => window.clearInterval(timer);
  }, [active?.id, active?.status, hasCallingContacts]);

  const handleFile = async (file: File) => {
    setError(null);
    setStatusMessage('');
    setUploading(true);
    try {
      const created = await uploadCampaignCsv(file, purpose);
      setActive(created);
      setCampaigns((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      setStatusMessage(`${created.stats.total} contacts loaded from ${created.source_filename}`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to read CSV file.'));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleLoadSample = async () => {
    setError(null);
    setStatusMessage('');
    setUploading(true);
    try {
      const created = await loadSampleCampaign();
      setActive(created);
      setCampaigns((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
      setStatusMessage(`${created.stats.total} sample contacts loaded`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load sample data.'));
    } finally {
      setUploading(false);
    }
  };

  const handleStart = async () => {
    if (!active) return;
    setError(null);
    try {
      const updated = await startCampaign(active.id);
      setActive(updated);
      setCampaigns((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to start campaign.'));
    }
  };

  const handleStop = async () => {
    if (!active) return;
    setError(null);
    try {
      const updated = await stopCampaign(active.id);
      setActive(updated);
      setCampaigns((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      onDataChanged();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to stop campaign.'));
    }
  };

  const handleClear = async () => {
    if (!active) return;
    setError(null);
    const removedId = active.id;
    try {
      await deleteCampaign(removedId);
      const remaining = campaigns.filter((c) => c.id !== removedId);
      setCampaigns(remaining);
      setActive(remaining[0] || null);
      setStatusMessage('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      onDataChanged();
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to clear campaign.'));
    }
  };

  const stats = active?.stats || {
    total: 0,
    pending: 0,
    calling: 0,
    connected: 0,
    not_connected: 0,
    failed: 0,
    reschedule: 0,
  };
  const done = stats.total - stats.pending - stats.calling;
  const isRunning = active?.status === 'running';
  const canStart = Boolean(active && stats.total > 0 && !isRunning && stats.pending > 0);
  const delayLabel = config?.campaign_delay_seconds ?? 1.2;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#e2e6ec] rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[#161a23]">1. Upload customer list</h2>
          <div className="flex items-center gap-2">
            <label htmlFor="campaign-purpose" className="text-[13px] text-[#596377] whitespace-nowrap">
              Purpose
            </label>
            <select
              id="campaign-purpose"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              className="h-9 px-3 rounded-lg border border-[#dce1e8] bg-[#f8f9fb] text-[13px] text-[#161a23] focus:bg-white focus:border-[#4338ca]"
            >
              <option>School awareness appointment</option>
              <option>Book appointment</option>
              <option>Follow-up</option>
            </select>
          </div>
        </div>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const file = e.dataTransfer.files?.[0];
            if (file) void handleFile(file);
          }}
          className={`mt-4 w-full rounded-xl border-2 border-dashed px-6 py-9 text-center transition-colors cursor-pointer ${
            dragging
              ? 'border-[#4338ca] bg-[#4338ca]/[0.04]'
              : 'border-[#d8dde6] hover:border-[#4338ca] bg-[#fafbfc]'
          }`}
        >
          <Upload className="h-5 w-5 mx-auto text-[#596377] mb-2" aria-hidden="true" />
          <p className="text-sm font-medium text-[#161a23]">
            {uploading ? 'Uploading CSV…' : 'Click to choose a CSV file, or drop it here'}
          </p>
          <p className="mt-1 text-[13px] text-[#596377]">
            Columns: school_name (or name), city, phone, program_name, user_name, language (optional). Extra columns pass into input_variables.
          </p>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleFile(file);
          }}
        />

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleLoadSample}
            disabled={uploading}
            className="h-10 px-4 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] disabled:opacity-50 text-[#161a23] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Load sample data
          </button>
          {statusMessage && <span className="text-[13px] text-[#596377]">{statusMessage}</span>}
          {error && (
            <span role="alert" className="text-[13px] font-medium text-[#b42318]">
              {error}
            </span>
          )}
        </div>

        <p className="mt-3.5 text-[13px] text-[#596377]">
          Connected calls automatically record Agent Tina output variables into the Appointments CSV sheet (and Google Sheets webhook when configured).
        </p>
      </div>

      <div className="bg-white border border-[#e2e6ec] rounded-xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-[#161a23]">2. Review &amp; run campaign</h2>
          {campaigns.length > 1 && (
            <select
              aria-label="Select campaign"
              value={active?.id || ''}
              onChange={(e) => {
                const match = campaigns.find((c) => c.id === e.target.value);
                if (match) setActive(match);
              }}
              className="h-9 px-3 rounded-lg border border-[#dce1e8] bg-[#f8f9fb] text-[13px] text-[#161a23]"
            >
              {campaigns.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.source_filename} ({c.stats.total})
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-5 bg-[#f4f6f9] rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-[#e2e6ec]">
          {[
            ['Total', stats.total],
            ['Connected', stats.connected],
            ['Not connected', stats.not_connected],
            ['Failed', stats.failed],
            ['Reschedule', stats.reschedule],
          ].map(([label, value]) => (
            <div key={label as string} className="px-4 py-3.5">
              <div className="text-[22px] font-semibold font-display tabular-nums leading-tight text-[#161a23]">
                {value}
              </div>
              <div className="mt-1 text-xs text-[#596377]">{label}</div>
            </div>
          ))}
        </div>

        <progress
          value={done}
          max={Math.max(stats.total, 1)}
          aria-label="Campaign completion progress"
          className="mt-4 block w-full h-1.5 rounded-full overflow-hidden appearance-none bg-[#e5e8ef] [&::-webkit-progress-bar]:bg-[#e5e8ef] [&::-webkit-progress-value]:bg-[#4338ca] [&::-moz-progress-bar]:bg-[#4338ca]"
        />

        <div className="mt-4 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleStart}
            disabled={!canStart}
            className="h-10 px-5 rounded-lg bg-[#4338ca] hover:bg-[#3730a3] disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {active?.status === 'stopped' && stats.pending > 0 ? 'Resume campaign' : 'Start campaign'}
          </button>
          <button
            type="button"
            onClick={handleStop}
            disabled={!isRunning}
            className="h-10 px-5 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] disabled:opacity-45 disabled:cursor-not-allowed text-[#161a23] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Stop
          </button>
          <button
            type="button"
            onClick={() => void handleClear()}
            disabled={!active}
            className="inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] disabled:opacity-45 disabled:cursor-not-allowed text-[#161a23] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
          <span className="text-[13px] text-[#596377] ml-1">
            {config?.mode === 'live'
              ? `Dispatches one outbound call every ${delayLabel}s`
              : `Simulates one call every ~${delayLabel} seconds`}
          </span>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[#e2e6ec] text-left text-xs font-medium text-[#596377]">
                <th className="py-2.5 pr-4 w-10">#</th>
                <th className="py-2.5 pr-4">Name</th>
                <th className="py-2.5 pr-4">Phone</th>
                <th className="py-2.5 pr-4">Language</th>
                <th className="py-2.5 pr-4">Status</th>
                <th className="py-2.5">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eceff4]">
              {!active || active.contacts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-[#596377]">
                    No contacts loaded.
                  </td>
                </tr>
              ) : (
                active.contacts.map((contact) => {
                  const clickable = Boolean(contact.call_id);
                  return (
                    <tr
                      key={contact.index}
                      onClick={() => {
                        if (contact.call_id) onSelectCallId(contact.call_id);
                      }}
                      className={`h-11 ${clickable ? 'hover:bg-[#f6f7f9] cursor-pointer' : ''} transition-colors`}
                    >
                      <td className="py-2.5 pr-4 font-mono text-xs tabular-nums text-[#596377]">
                        {contact.index}
                      </td>
                      <td className="py-2.5 pr-4 font-medium text-[#161a23] whitespace-nowrap">
                        {contact.name}
                      </td>
                      <td className="py-2.5 pr-4 font-mono text-[13px] tabular-nums text-[#161a23] whitespace-nowrap">
                        {contact.phone}
                      </td>
                      <td className="py-2.5 pr-4 text-[#596377] whitespace-nowrap">{contact.language}</td>
                      <td className="py-2.5 pr-4 whitespace-nowrap">
                        <StatusText status={contact.status} />
                      </td>
                      <td className="py-2.5 text-[#596377] max-w-[260px] truncate">{contact.note || '–'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
