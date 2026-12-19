import {apiClient, getApiBaseUrl} from './client';
import type {
  AnalyticsOverview,
  AppointmentRecord,
  AppointmentStatus,
  CallRecord,
  CampaignRecord,
  ConfigStatus,
  SarvamAttemptItem,
  SarvamInteractionItem,
  SingleCallCreatePayload,
} from '../types/voice';

export async function fetchConfigStatus(): Promise<ConfigStatus> {
  const {data} = await apiClient.get<ConfigStatus>('/api/config/status');
  return data;
}

export async function startOutboundCall(payload: SingleCallCreatePayload): Promise<CallRecord> {
  const {data} = await apiClient.post<CallRecord>('/api/calls/outbound', payload);
  return data;
}

export async function fetchCalls(params?: {status?: string; search?: string}): Promise<{items: CallRecord[]; total: number}> {
  const {data} = await apiClient.get<{items: CallRecord[]; total: number}>('/api/calls', {params});
  return data;
}

export async function fetchCall(callId: string): Promise<CallRecord> {
  const {data} = await apiClient.get<CallRecord>(`/api/calls/${encodeURIComponent(callId)}`);
  return data;
}

export async function syncCallAnalytics(callId: string): Promise<CallRecord> {
  const {data} = await apiClient.post<CallRecord>(`/api/calls/${encodeURIComponent(callId)}/sync`);
  return data;
}

export async function syncRecentCalls(): Promise<{synced: number; source: string}> {
  const {data} = await apiClient.post<{synced: number; source: string}>('/api/calls/sync-recent');
  return data;
}

export async function simulateCallWebhook(
  callId: string,
  outcome: 'connected' | 'reschedule' | 'no_answer' | 'busy' | 'failed',
): Promise<CallRecord> {
  const {data} = await apiClient.post<CallRecord>(
    `/api/calls/${encodeURIComponent(callId)}/simulate-webhook`,
    {outcome},
  );
  return data;
}

export function getRecordingUrl(callId: string): string {
  return `${getApiBaseUrl()}/api/calls/${encodeURIComponent(callId)}/recording`;
}

export async function uploadCampaignCsv(file: File, purpose: string): Promise<CampaignRecord> {
  const form = new FormData();
  form.append('file', file);
  form.append('purpose', purpose);
  const {data} = await apiClient.post<CampaignRecord>('/api/campaigns/upload', form, {
    headers: {'Content-Type': 'multipart/form-data'},
  });
  return data;
}

export async function loadSampleCampaign(): Promise<CampaignRecord> {
  const {data} = await apiClient.post<CampaignRecord>('/api/campaigns/sample');
  return data;
}

export async function fetchCampaigns(): Promise<{items: CampaignRecord[]; total: number}> {
  const {data} = await apiClient.get<{items: CampaignRecord[]; total: number}>('/api/campaigns');
  return data;
}

export async function fetchCampaign(campaignId: string): Promise<CampaignRecord> {
  const {data} = await apiClient.get<CampaignRecord>(`/api/campaigns/${encodeURIComponent(campaignId)}`);
  return data;
}

export async function startCampaign(campaignId: string): Promise<CampaignRecord> {
  const {data} = await apiClient.post<CampaignRecord>(`/api/campaigns/${encodeURIComponent(campaignId)}/start`);
  return data;
}

export async function stopCampaign(campaignId: string): Promise<CampaignRecord> {
  const {data} = await apiClient.post<CampaignRecord>(`/api/campaigns/${encodeURIComponent(campaignId)}/stop`);
  return data;
}

export async function deleteCampaign(campaignId: string): Promise<{deleted: boolean; id: string}> {
  const {data} = await apiClient.delete<{deleted: boolean; id: string}>(`/api/campaigns/${encodeURIComponent(campaignId)}`);
  return data;
}

export async function fetchAppointments(
  status?: string,
  sync?: boolean,
): Promise<{items: AppointmentRecord[]; total: number}> {
  const params: Record<string, string> = {};
  if (status && status !== 'all') params.status = status;
  if (sync) params.sync = 'true';
  const {data} = await apiClient.get<{items: AppointmentRecord[]; total: number}>('/api/appointments', {
    params: Object.keys(params).length > 0 ? params : undefined,
  });
  return data;
}

export async function updateAppointment(
  appointmentId: string,
  payload: {status?: AppointmentStatus; appointment_date?: string; notes?: string},
): Promise<AppointmentRecord> {
  const {data} = await apiClient.patch<AppointmentRecord>(
    `/api/appointments/${encodeURIComponent(appointmentId)}`,
    payload,
  );
  return data;
}

export function getAppointmentsCsvUrl(): string {
  return `${getApiBaseUrl()}/api/appointments/csv`;
}

export async function fetchAnalyticsOverview(): Promise<AnalyticsOverview> {
  const {data} = await apiClient.get<AnalyticsOverview>('/api/analytics/overview');
  return data;
}

export async function fetchAnalyticsAttempts(): Promise<{source: string; items: SarvamAttemptItem[]}> {
  const {data} = await apiClient.get<{source: string; items: SarvamAttemptItem[]}>('/api/analytics/attempts');
  return data;
}

export async function fetchAnalyticsInteractions(): Promise<{source: string; items: SarvamInteractionItem[]}> {
  const {data} = await apiClient.get<{source: string; items: SarvamInteractionItem[]}>('/api/analytics/interactions');
  return data;
}
