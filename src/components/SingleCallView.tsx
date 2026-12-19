import {ChevronDown, ChevronUp, RefreshCw} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {getApiErrorMessage} from '../api/client';
import {fetchCall, getRecordingUrl, startOutboundCall, syncCallAnalytics} from '../api/voiceApi';
import type {CallRecord, ConfigStatus} from '../types/voice';
import {formatDuration, isActiveCallStatus, lookupOutputVar} from '../utils/format';
import {StatusText} from './StatusText';

const DEFAULT_VARIABLES =
  '{"clinic":"Demo Clinic","slot_options":["Mon 10 AM","Tue 4 PM"]}';

const PURPOSES = ['Book appointment', 'Appointment reminder', 'Follow-up'];
const LANGUAGES = ['Tamil', 'English', 'Hindi', 'Tanglish (mixed)'];

interface SingleCallViewProps {
  config: ConfigStatus | null;
  onCallUpdated: (call: CallRecord) => void;
}

export function SingleCallView({onCallUpdated}: SingleCallViewProps) {
  const [phoneNumber, setPhoneNumber] = useState('+919876543210');
  const [purpose, setPurpose] = useState(PURPOSES[0]);
  const [language, setLanguage] = useState(LANGUAGES[0]);
  const [variablesText, setVariablesText] = useState(DEFAULT_VARIABLES);
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<CallRecord | null>(null);
  const [showPayload, setShowPayload] = useState(false);

  const pollRef = useRef<number | null>(null);
  const onCallUpdatedRef = useRef(onCallUpdated);
  onCallUpdatedRef.current = onCallUpdated;

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => {
    stopPolling();
    if (!activeCall) return;
    if (!isActiveCallStatus(activeCall.status) && activeCall.status !== 'pending') return;

    const callId = activeCall.id;
    const isLive = activeCall.mode === 'live';
    let ticks = 0;

    pollRef.current = window.setInterval(async () => {
      ticks += 1;
      try {
        const latest =
          isLive && ticks % 3 === 0 ? await syncCallAnalytics(callId) : await fetchCall(callId);
        setActiveCall(latest);
        onCallUpdatedRef.current(latest);
        if (!isActiveCallStatus(latest.status) && latest.status !== 'pending') {
          stopPolling();
        }
      } catch {
        // Keep polling quietly on transient network blips
      }
    }, isLive ? 1200 : 650);

    return stopPolling;
  }, [activeCall?.id, activeCall?.status, activeCall?.mode]);

  const handleReset = () => {
    stopPolling();
    setActiveCall(null);
    setError(null);
    setShowPayload(false);
  };

  const handleStartCall = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);

    const trimmedPhone = phoneNumber.trim();
    if (!/^\+[1-9]\d{7,14}$/.test(trimmedPhone.replace(/[\s\-()]+/g, ''))) {
      setError('Enter a valid E.164 phone number like +919876543210.');
      return;
    }

    let parsedVars: Record<string, unknown> = {};
    if (variablesText.trim()) {
      try {
        const candidate: unknown = JSON.parse(variablesText);
        if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
          setError('Agent input variables must be a JSON object.');
          return;
        }
        parsedVars = candidate as Record<string, unknown>;
      } catch {
        setError('Agent input variables contain invalid JSON.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const derivedName =
        String(parsedVars.school_name || parsedVars.customer_name || '').trim() || trimmedPhone || 'Customer';
      const created = await startOutboundCall({
        customer_name: derivedName,
        phone_number: trimmedPhone,
        purpose,
        preferred_language: language,
        input_variables: parsedVars,
      });
      setActiveCall(created);
      onCallUpdated(created);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to start outbound call.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSync = async () => {
    if (!activeCall) return;
    setSyncing(true);
    setError(null);
    try {
      const updated = await syncCallAnalytics(activeCall.id);
      setActiveCall(updated);
      onCallUpdated(updated);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to sync from Agent Tina Analytics.'));
    } finally {
      setSyncing(false);
    }
  };

  const isBusy = submitting || Boolean(activeCall && (isActiveCallStatus(activeCall.status) || activeCall.status === 'pending'));
  const finalVars = activeCall?.final_agent_variables || {};
  const callStatusOut = activeCall?.sarvam_status || (lookupOutputVar(finalVars, 'call_status', 'Appointment status') as string | undefined);
  const appointmentDateOut = lookupOutputVar(finalVars, 'appointment_date', 'Preferred date');
  const rescheduleOut = lookupOutputVar(finalVars, 'reschedule_requested');
  const durationOut =
    activeCall?.duration_seconds !== null && activeCall?.duration_seconds !== undefined
      ? formatDuration(activeCall.duration_seconds)
      : (lookupOutputVar(finalVars, 'duration') as string | undefined);

  const reservedKeys = new Set(['call_status', 'appointment_date', 'reschedule_requested', 'duration']);
  const extraVars = Object.entries(finalVars).filter(([k]) => !reservedKeys.has(k.toLowerCase()));

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
      <form
        onSubmit={handleStartCall}
        className="bg-white border border-[#e2e6ec] rounded-xl p-6 flex flex-col justify-between"
      >
        <div>
          <h2 className="text-base font-semibold text-[#161a23]">Test call</h2>

          <div className="mt-4 space-y-3.5">
            <div>
              <label htmlFor="phone-number" className="block text-[13px] font-medium text-[#596377] mb-1.5">
                Phone number (E.164)
              </label>
              <input
                id="phone-number"
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+919876543210"
                required
                className="w-full h-10 px-3 rounded-lg border border-[#dce1e8] bg-[#f8f9fb] text-sm font-mono tabular-nums text-[#161a23] focus:bg-white focus:border-[#4338ca] transition-colors"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="call-purpose" className="block text-[13px] font-medium text-[#596377] mb-1.5">
                  Purpose
                </label>
                <select
                  id="call-purpose"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#dce1e8] bg-[#f8f9fb] text-sm text-[#161a23] focus:bg-white focus:border-[#4338ca] transition-colors"
                >
                  {PURPOSES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="call-language" className="block text-[13px] font-medium text-[#596377] mb-1.5">
                  Preferred language
                </label>
                <select
                  id="call-language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#dce1e8] bg-[#f8f9fb] text-sm text-[#161a23] focus:bg-white focus:border-[#4338ca] transition-colors"
                >
                  {LANGUAGES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="input-variables" className="block text-[13px] font-medium text-[#596377] mb-1.5">
                Agent input variables (JSON)
              </label>
              <textarea
                id="input-variables"
                rows={3}
                value={variablesText}
                onChange={(e) => setVariablesText(e.target.value)}
                spellCheck={false}
                className="w-full p-3 rounded-lg border border-[#dce1e8] bg-[#f8f9fb] text-[13px] font-mono leading-relaxed text-[#161a23] focus:bg-white focus:border-[#4338ca] transition-colors resize-y"
              />
              <p className="mt-1.5 text-xs text-[#596377]">
                Stored before dialing and returned to your agent via the on-start hook endpoint.
              </p>
            </div>
          </div>

          {error && (
            <p role="alert" className="mt-4 text-[13px] font-medium text-[#b42318]">
              {error}
            </p>
          )}
        </div>

        <div className="mt-6">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={isBusy}
              className="h-10 px-5 rounded-lg bg-[#4338ca] hover:bg-[#3730a3] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {submitting ? 'Starting…' : 'Start call'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="h-10 px-5 rounded-lg bg-[#eceff4] hover:bg-[#e1e5ed] text-[#161a23] text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Reset
            </button>
          </div>
        </div>
      </form>

      <div className="bg-white border border-[#e2e6ec] rounded-xl p-6 flex flex-col">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-3 min-w-0">
            <h2 className="text-base font-semibold text-[#161a23] whitespace-nowrap">Live call status</h2>
            <StatusText status={activeCall ? activeCall.status : 'idle'} />
          </div>

          {activeCall && activeCall.mode === 'live' && (
            <button
              type="button"
              onClick={handleSync}
              disabled={syncing}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#4338ca] hover:text-[#3730a3] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{syncing ? 'Syncing' : 'Sync'}</span>
            </button>
          )}
        </div>

        <div className="mt-4 bg-[#f3f5f8] rounded-lg p-4 min-h-[168px] max-h-[260px] overflow-y-auto flex-1 space-y-2.5 text-sm leading-relaxed">
          {!activeCall && (
            <p className="text-[#596377]">Transcript will appear here once the call starts.</p>
          )}

          {activeCall && activeCall.transcript.length === 0 && isActiveCallStatus(activeCall.status) && (
            <p className="text-[#596377]">
              {activeCall.mode === 'live'
                ? 'Call dispatched to Agent Tina AI. Waiting for the completion webhook or manual sync.'
                : 'Connecting to recipient…'}
            </p>
          )}

          {activeCall && activeCall.transcript.length === 0 && !isActiveCallStatus(activeCall.status) && (
            <p className={activeCall.status === 'failed' ? 'text-[#b42318]' : 'text-[#596377]'}>
              {activeCall.failure_reason || 'No conversation transcript was recorded for this attempt.'}
            </p>
          )}

          {activeCall?.transcript.map((turn, idx) => (
            <p key={`${turn.turn_id ?? idx}-${turn.role}`} className="text-[#161a23]">
              <span
                className={`font-semibold mr-1.5 ${
                  turn.role === 'agent' ? 'text-[#4338ca]' : 'text-[#475467]'
                }`}
              >
                {turn.role === 'agent' ? 'Agent:' : 'Customer:'}
              </span>
              <span>{turn.text}</span>
            </p>
          ))}
        </div>

        {activeCall?.has_recording && (
          <div className="mt-4">
            <audio controls className="w-full h-9" src={getRecordingUrl(activeCall.id)} preload="none" />
          </div>
        )}

        <div className="border-t border-[#e2e6ec] mt-5 pt-5">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <h3 className="text-sm font-semibold text-[#161a23]">Agent output variables</h3>
            {activeCall?.attempt_id && (
              <span className="font-mono text-xs text-[#596377] truncate max-w-[200px]" title={activeCall.attempt_id}>
                {activeCall.attempt_id}
              </span>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <tbody className="divide-y divide-[#eceff4]">
                <tr>
                  <th className="py-2.5 pr-4 text-left font-mono text-xs font-medium text-[#596377] whitespace-nowrap">
                    call_status
                  </th>
                  <td className="py-2.5 text-right">
                    {activeCall && !isActiveCallStatus(activeCall.status) && activeCall.status !== 'pending' ? (
                      <StatusText status={activeCall.status} />
                    ) : callStatusOut ? (
                      <span className="text-[#161a23]">{String(callStatusOut)}</span>
                    ) : (
                      <span className="text-[#596377]">–</span>
                    )}
                  </td>
                </tr>
                <tr>
                  <th className="py-2.5 pr-4 text-left font-mono text-xs font-medium text-[#596377] whitespace-nowrap">
                    appointment_date
                  </th>
                  <td className="py-2.5 text-right text-[#161a23] tabular-nums">
                    {appointmentDateOut !== undefined && appointmentDateOut !== null && String(appointmentDateOut).trim()
                      ? String(appointmentDateOut)
                      : '–'}
                  </td>
                </tr>
                <tr>
                  <th className="py-2.5 pr-4 text-left font-mono text-xs font-medium text-[#596377] whitespace-nowrap">
                    reschedule_requested
                  </th>
                  <td className="py-2.5 text-right font-mono text-xs text-[#161a23]">
                    {rescheduleOut !== undefined && rescheduleOut !== null ? String(rescheduleOut) : '–'}
                  </td>
                </tr>
                <tr>
                  <th className="py-2.5 pr-4 text-left font-mono text-xs font-medium text-[#596377] whitespace-nowrap">
                    duration
                  </th>
                  <td className="py-2.5 text-right font-mono text-xs tabular-nums text-[#161a23]">
                    {durationOut || '–'}
                  </td>
                </tr>
                {extraVars.map(([key, value]) => (
                  <tr key={key}>
                    <th className="py-2.5 pr-4 text-left font-mono text-xs font-medium text-[#596377] whitespace-nowrap">
                      {key}
                    </th>
                    <td className="py-2.5 text-right text-xs text-[#161a23] break-all">
                      {typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value ?? '–')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {activeCall?.sarvam_request_payload && (
          <div className="border-t border-[#e2e6ec] mt-4 pt-3">
            <button
              type="button"
              onClick={() => setShowPayload((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#596377] hover:text-[#161a23] cursor-pointer"
            >
              {showPayload ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              <span>Outbound request payload</span>
            </button>
            {showPayload && (
              <pre className="mt-2.5 p-3 rounded-lg bg-[#f3f5f8] text-xs font-mono text-[#161a23] overflow-x-auto leading-relaxed">
                {JSON.stringify(activeCall.sarvam_request_payload, null, 2)}
              </pre>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
