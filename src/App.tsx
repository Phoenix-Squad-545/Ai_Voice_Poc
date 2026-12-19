import {useCallback, useEffect, useState} from 'react';
import {fetchAppointments, fetchCall, fetchCalls, fetchConfigStatus} from './api/voiceApi';
import {AnalyticsView} from './components/AnalyticsView';
import {AppointmentsView} from './components/AppointmentsView';
import {CallDetailDrawer} from './components/CallDetailDrawer';
import {CallLogView} from './components/CallLogView';
import {CsvCampaignView} from './components/CsvCampaignView';
import {SingleCallView} from './components/SingleCallView';
import type {AppointmentRecord, CallRecord, ConfigStatus, TabId} from './types/voice';

const NAV_ITEMS: Array<{id: TabId; label: string}> = [
  {id: 'single', label: 'Single call'},
  {id: 'bulk', label: 'CSV campaign'},
  {id: 'log', label: 'Call log'},
  {id: 'appointments', label: 'Appointments'},
  {id: 'analytics', label: 'Analytics'},
];

export function App() {
  const [tab, setTab] = useState<TabId>('single');
  const [config, setConfig] = useState<ConfigStatus | null>(null);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRecord[]>([]);
  const [loadingCalls, setLoadingCalls] = useState(false);
  const [selectedCall, setSelectedCall] = useState<CallRecord | null>(null);
  const [analyticsRefreshKey, setAnalyticsRefreshKey] = useState(0);

  const loadWorkspace = useCallback(async (syncAppointments = false) => {
    setLoadingCalls(true);
    try {
      const apptRes = await fetchAppointments(undefined, syncAppointments);
      const callsRes = await fetchCalls();
      setAppointments(apptRes.items);
      setCalls(callsRes.items);
      setAnalyticsRefreshKey((k) => k + 1);
    } catch {
      // Transient fetch issue
    } finally {
      setLoadingCalls(false);
    }
  }, []);

  useEffect(() => {
    void fetchConfigStatus().then(setConfig).catch(() => {});
    void loadWorkspace(true);
  }, [loadWorkspace]);

  useEffect(() => {
    if (tab === 'appointments') {
      void loadWorkspace(true);
    } else if (tab === 'log') {
      void loadWorkspace(false);
    }
  }, [tab, loadWorkspace]);

  const handleCallUpdated = useCallback((updated: CallRecord) => {
    setCalls((prev) => {
      const exists = prev.some((c) => c.id === updated.id);
      return exists ? prev.map((c) => (c.id === updated.id ? updated : c)) : [updated, ...prev];
    });
    setSelectedCall((prev) => (prev && prev.id === updated.id ? updated : prev));
    if (updated.status === 'connected' || updated.status === 'reschedule' || updated.status === 'failed' || updated.status === 'not_connected') {
      void fetchAppointments().then((res) => setAppointments(res.items)).catch(() => {});
      setAnalyticsRefreshKey((k) => k + 1);
    }
  }, []);

  const handleSelectCallId = useCallback(
    async (callId: string) => {
      const local = calls.find((c) => c.id === callId);
      if (local) {
        setSelectedCall(local);
        return;
      }
      try {
        const fetched = await fetchCall(callId);
        setSelectedCall(fetched);
      } catch {
        // Ignore missing call
      }
    },
    [calls],
  );

  return (
    <div className="min-h-screen bg-[#f6f7f9] text-[#161a23]">
      <header className="bg-white border-b border-[#e2e6ec]">
        <div className="max-w-[1120px] mx-auto px-5 sm:px-6 h-14 flex items-center justify-between gap-8">
       <button
  type="button"
  onClick={() => setTab('single')}
  className="flex items-center gap-3 font-display text-[17px] font-bold tracking-tight text-[#161a23] whitespace-nowrap shrink-0 cursor-pointer"
>
  <img
    src="/favicon.svg"
    alt=""
    width={64}
    height={64}
    className="h-10 w-10 shrink-0"
  />
  <span>AI Voice Calling POC</span>
</button>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-6 h-full">
            {NAV_ITEMS.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`h-full inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-[#4338ca] text-[#4338ca]'
                      : 'border-transparent text-[#596377] hover:text-[#161a23]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      <nav
        aria-label="Mobile navigation"
        className="md:hidden bg-white border-b border-[#e2e6ec] px-4 flex items-center gap-4 overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`py-2.5 text-[13px] font-medium border-b-2 whitespace-nowrap shrink-0 cursor-pointer ${
                active ? 'border-[#4338ca] text-[#4338ca]' : 'border-transparent text-[#596377]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <main className="max-w-[1120px] mx-auto px-5 sm:px-6 py-7">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-[#161a23]">
              {NAV_ITEMS.find((item) => item.id === tab)?.label}
            </h1>
            <p className="mt-0.5 text-[13px] text-[#596377]">
              <span>Agent Tina</span>
            </p>
          </div>
          <p className={`text-[13px] font-medium ${config?.mode === 'live' ? 'text-[#0f6e4e]' : 'text-[#596377]'}`}>
            {config?.mode === 'live' ? 'Live API' : 'Sandbox preview · configure .env for live calls'}
          </p>
        </div>

        {tab === 'single' && <SingleCallView config={config} onCallUpdated={handleCallUpdated} />}
        {tab === 'bulk' && (
          <CsvCampaignView
            config={config}
            onSelectCallId={(id) => void handleSelectCallId(id)}
            onDataChanged={() => void loadWorkspace()}
          />
        )}
        {tab === 'log' && (
          <CallLogView
            calls={calls}
            loading={loadingCalls}
            onRefresh={() => void loadWorkspace()}
            onSelectCall={setSelectedCall}
            onStartNewCall={() => setTab('single')}
          />
        )}
        {tab === 'appointments' && (
          <AppointmentsView
            appointments={appointments}
            onUpdated={(updated) =>
              setAppointments((prev) => prev.map((a) => (a.id === updated.id ? updated : a)))
            }
            onSynced={() => void loadWorkspace()}
            onSelectCallId={(id) => void handleSelectCallId(id)}
            onStartNewCall={() => setTab('single')}
          />
        )}
        {tab === 'analytics' && <AnalyticsView refreshKey={analyticsRefreshKey} />}
      </main>

      <CallDetailDrawer
        call={selectedCall}
        onClose={() => setSelectedCall(null)}
        onUpdated={handleCallUpdated}
      />
    </div>
  );
}

export default App;
