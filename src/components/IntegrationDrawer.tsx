import {Check, Copy, X} from 'lucide-react';
import {useState} from 'react';
import type {ConfigStatus} from '../types/voice';

interface IntegrationDrawerProps {
  open: boolean;
  config: ConfigStatus | null;
  onClose: () => void;
}

export function IntegrationDrawer({open, config, onClose}: IntegrationDrawerProps) {
  const [copied, setCopied] = useState<string | null>(null);

  if (!open) return null;

  const copyValue = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      // Clipboard unavailable in restricted iframe
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Integration status">
      <button
        type="button"
        aria-label="Close integration status"
        onClick={onClose}
        className="fixed inset-0 bg-[#161a23]/25 cursor-default"
      />
      <aside className="relative z-10 w-full max-w-lg bg-white border-l border-[#e2e6ec] h-full overflow-y-auto p-6 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-[#161a23]">Integration status</h2>
            <p className="mt-0.5 text-[13px] text-[#596377]">
              Read-only view of server environment readiness. API keys stay strictly on the backend.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-9 w-9 inline-flex items-center justify-center rounded-lg hover:bg-[#eceff4] text-[#596377] hover:text-[#161a23] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <dl className="grid grid-cols-2 gap-4 text-sm border-y border-[#e2e6ec] py-4">
          <div>
            <dt className="text-xs text-[#596377]">Dispatch mode</dt>
            <dd className="mt-0.5 font-medium text-[#161a23] capitalize">{config?.mode || 'sandbox'}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#596377]">API runtime</dt>
            <dd className="mt-0.5 font-mono text-xs text-[#161a23]">{config?.backend || '–'}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#596377]">Database</dt>
            <dd className="mt-0.5 font-mono text-xs text-[#161a23]">{config?.database_backend || 'memory'}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#596377]">Object storage</dt>
            <dd className="mt-0.5 font-mono text-xs text-[#161a23]">{config?.storage_backend || 'memory'}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#596377]">Webhook mode</dt>
            <dd className="mt-0.5 font-mono text-xs text-[#161a23]">{config?.webhook_mode || 'unconfigured'}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#596377]">HMAC-SHA256 verification</dt>
            <dd className="mt-0.5 font-medium text-[#161a23]">
              {config?.webhook_signature_enabled ? 'Enabled' : 'Not configured'}
            </dd>
          </div>
        </dl>

        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-[#161a23]">Callback endpoints for Agent Tina</h3>
          {[
            {
              label: 'Instant outbound webhook (POST)',
              value: config?.endpoints.outbound_webhook_url || '/api/webhooks/sarvam/outbound',
            },
            {
              label: 'Agent on-start hook (POST / GET)',
              value: config?.endpoints.on_start_hook_url || '/api/webhooks/sarvam/on-start',
            },
          ].map((item) => (
            <div key={item.label}>
              <div className="text-xs text-[#596377] mb-1">{item.label}</div>
              <div className="flex items-center gap-2 bg-[#f3f5f8] rounded-lg px-3 py-2">
                <code className="font-mono text-xs text-[#161a23] truncate flex-1">{item.value}</code>
                <button
                  type="button"
                  onClick={() => void copyValue(item.label, item.value)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#4338ca] hover:text-[#3730a3] shrink-0 cursor-pointer"
                >
                  {copied === item.label ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  <span>{copied === item.label ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        <div>
          <h3 className="text-sm font-semibold text-[#161a23] mb-2">Server environment checklist</h3>
          <div className="divide-y divide-[#eceff4] text-xs">
            {(config?.env_checks || []).map((check) => (
              <div key={check.key} className="py-2 flex items-center justify-between gap-3">
                <span className="font-mono text-[#161a23]">{check.key}</span>
                <span className={check.configured ? 'font-medium text-[#0f6e4e]' : 'text-[#596377]'}>
                  {check.configured ? 'Configured' : check.required_for_live ? 'Required for live' : 'Optional'}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-[#596377] leading-relaxed">
            Set these variables in the AI Studio <strong className="font-medium text-[#161a23]">Secrets</strong> panel, <code className="font-mono text-[#161a23]">.env</code>, or Cloud Run environment variables to route calls through your own Agent Tina voice agent and Vobiz DID instead of sandbox mode.
          </p>
        </div>
      </aside>
    </div>
  );
}
