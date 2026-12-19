import {Calendar, ChevronDown, Clock, X} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';

export interface DateRangeSelection {
  id: string;
  badge: string;
  label: string;
  startMs: number | null;
  endMs: number | null;
  relativeMs?: number;
}

export const DEFAULT_DATE_RANGE: DateRangeSelection = {
  id: 'all',
  badge: 'All',
  label: 'All time',
  startMs: null,
  endMs: null,
};

const PRESETS: Array<{badge: string; label: string; ms: number}> = [
  {badge: '5m', label: 'Past 5 Minutes', ms: 5 * 60_000},
  {badge: '30m', label: 'Past 30 Minutes', ms: 30 * 60_000},
  {badge: '45m', label: 'Past 45 Minutes', ms: 45 * 60_000},
  {badge: '1h', label: 'Past 1 Hour', ms: 60 * 60_000},
  {badge: '2h', label: 'Past 2 Hours', ms: 2 * 60 * 60_000},
  {badge: '4h', label: 'Past 4 Hours', ms: 4 * 60 * 60_000},
  {badge: '1d', label: 'Past 1 Day', ms: 24 * 60 * 60_000},
  {badge: '2d', label: 'Past 2 Days', ms: 2 * 24 * 60 * 60_000},
  {badge: '1w', label: 'Past 1 Week', ms: 7 * 24 * 60 * 60_000},
  {badge: '1mo', label: 'Past 1 Month', ms: 30 * 24 * 60 * 60_000},
  {badge: '2mo', label: 'Past 2 Months', ms: 60 * 24 * 60 * 60_000},
  {badge: '3mo', label: 'Past 3 Months', ms: 90 * 24 * 60 * 60_000},
];

const QUICK_CHIPS = ['45m', '12 hours', '10d', '2 weeks', 'today', 'yesterday', 'last month'];

function getTimezoneSummary(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
  const offsetMinutes = -new Date().getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMinutes);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hh}:${mm} (${tz})`;
}

function toLocalDatetimeInput(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatShortDate(ms: number): string {
  return new Date(ms).toLocaleDateString([], {month: 'short', day: 'numeric'});
}

function parseFlexibleDate(raw: string, endOfDay = false): number | null {
  const text = raw.trim();
  if (!text) return null;
  if (/^\d{10}$/.test(text)) return Number(text) * 1000;
  if (/^\d{13}$/.test(text)) return Number(text);
  const hasExplicitYear = /\b\d{4}\b/.test(text);
  const hasTime = /\d:\d|\b(am|pm)\b/i.test(text);
  let candidate = text;
  if (!hasExplicitYear) {
    candidate = `${text} ${new Date().getFullYear()}`;
  }
  const parsed = Date.parse(candidate);
  if (Number.isNaN(parsed)) return null;
  const d = new Date(parsed);
  if (!hasTime && endOfDay) {
    d.setHours(23, 59, 59, 999);
  }
  return d.getTime();
}

export function parseCustomRangeExpression(rawInput: string): DateRangeSelection | null {
  const text = rawInput.trim();
  if (!text || text.toLowerCase() === 'all' || text.toLowerCase() === 'all time') {
    return DEFAULT_DATE_RANGE;
  }

  const lower = text.toLowerCase();
  const presetMatch = PRESETS.find(
    (p) => p.badge.toLowerCase() === lower || p.label.toLowerCase() === lower,
  );
  if (presetMatch) {
    return {
      id: presetMatch.badge,
      badge: presetMatch.badge,
      label: presetMatch.label,
      startMs: null,
      endMs: null,
      relativeMs: presetMatch.ms,
    };
  }

  const relMatch = lower.match(
    /^(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks|mo|month|months)$/,
  );
  if (relMatch) {
    const qty = Number.parseInt(relMatch[1], 10);
    const unit = relMatch[2];
    if (qty > 0) {
      let mult = 60_000;
      let shortUnit = 'm';
      if (unit.startsWith('h')) {
        mult = 60 * 60_000;
        shortUnit = 'h';
      } else if (unit.startsWith('d')) {
        mult = 24 * 60 * 60_000;
        shortUnit = 'd';
      } else if (unit.startsWith('w')) {
        mult = 7 * 24 * 60 * 60_000;
        shortUnit = 'w';
      } else if (unit.startsWith('mo')) {
        mult = 30 * 24 * 60 * 60_000;
        shortUnit = 'mo';
      }
      return {
        id: `rel:${qty}${shortUnit}`,
        badge: `${qty}${shortUnit}`,
        label: `Past ${text}`,
        startMs: null,
        endMs: null,
        relativeMs: qty * mult,
      };
    }
  }

  const now = new Date();
  if (lower === 'today') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();
    return {id: 'today', badge: 'Today', label: 'Today', startMs: start, endMs: end};
  }
  if (lower === 'yesterday') {
    const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const start = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0).getTime();
    const end = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999).getTime();
    return {id: 'yesterday', badge: '1d ago', label: 'Yesterday', startMs: start, endMs: end};
  }
  if (lower === 'last month') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0).getTime();
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999).getTime();
    return {id: 'last_month', badge: 'Last mo', label: 'Last month', startMs: start, endMs: end};
  }

  if (lower.startsWith('since ')) {
    const startMs = parseFlexibleDate(text.slice(6), false);
    if (startMs !== null) {
      return {
        id: `since:${startMs}`,
        badge: 'Since',
        label: `Since ${formatShortDate(startMs)}`,
        startMs,
        endMs: null,
      };
    }
  }

  const toNowMatch = text.match(/^(.+?)\s+to\s+now$/i);
  if (toNowMatch) {
    const startMs = parseFlexibleDate(toNowMatch[1], false);
    if (startMs !== null) {
      return {
        id: `tonow:${startMs}`,
        badge: 'Growing',
        label: `${formatShortDate(startMs)} to now`,
        startMs,
        endMs: null,
      };
    }
  }

  const rangeParts = text.split(/\s+[-–]\s+|\s+to\s+/i);
  if (rangeParts.length === 2) {
    const startMs = parseFlexibleDate(rangeParts[0], false);
    const endMs = parseFlexibleDate(rangeParts[1], true);
    if (startMs !== null && endMs !== null && endMs >= startMs) {
      return {
        id: `fixed:${startMs}-${endMs}`,
        badge: 'Range',
        label: `${formatShortDate(startMs)} – ${formatShortDate(endMs)}`,
        startMs,
        endMs,
      };
    }
  }

  const singleDate = parseFlexibleDate(text, false);
  if (singleDate !== null) {
    const d = new Date(singleDate);
    const startMs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
    const endMs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
    return {
      id: `day:${startMs}`,
      badge: formatShortDate(startMs),
      label: formatShortDate(startMs),
      startMs,
      endMs,
    };
  }

  return null;
}

export function resolveDateRangeBounds(
  range: DateRangeSelection,
  nowMs: number = Date.now(),
): {startMs: number | null; endMs: number | null} {
  if (range.relativeMs && range.relativeMs > 0) {
    return {startMs: nowMs - range.relativeMs, endMs: nowMs};
  }
  return {startMs: range.startMs, endMs: range.endMs};
}

interface DateRangeFilterProps {
  value: DateRangeSelection;
  onChange: (next: DateRangeSelection) => void;
}

export function DateRangeFilter({value, onChange}: DateRangeFilterProps) {
  const [open, setOpen] = useState(false);
  const [customExpr, setCustomExpr] = useState('');
  const [exprError, setExprError] = useState<string | null>(null);
  const [fromInput, setFromInput] = useState(() => toLocalDatetimeInput(Date.now() - 24 * 60 * 60_000));
  const [toInput, setToInput] = useState(() => toLocalDatetimeInput(Date.now()));
  const rootRef = useRef<HTMLDivElement | null>(null);

  const timezoneLabel = useMemo(() => getTimezoneSummary(), []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const applyExpression = (raw: string) => {
    const parsed = parseCustomRangeExpression(raw);
    if (!parsed) {
      setExprError('Try e.g. 45m, 12 hours, 10d, 2 weeks, today, or Dec 1 - Dec 2.');
      return;
    }
    setExprError(null);
    onChange(parsed);
    setOpen(false);
  };

  const applyFixedInputs = () => {
    const startMs = fromInput ? new Date(fromInput).getTime() : null;
    const endMs = toInput ? new Date(toInput).getTime() : null;
    if (startMs !== null && Number.isNaN(startMs)) return;
    if (endMs !== null && Number.isNaN(endMs)) return;
    if (startMs !== null && endMs !== null && endMs < startMs) {
      setExprError('"To" time must be after "From" time.');
      return;
    }
    if (startMs === null && endMs === null) {
      onChange(DEFAULT_DATE_RANGE);
      setOpen(false);
      return;
    }
    setExprError(null);
    const label =
      startMs !== null && endMs !== null
        ? `${formatShortDate(startMs)} – ${formatShortDate(endMs)}`
        : startMs !== null
          ? `Since ${formatShortDate(startMs)}`
          : `Until ${formatShortDate(endMs!)}`;
    onChange({
      id: `custom:${startMs ?? ''}-${endMs ?? ''}`,
      badge: 'Fixed',
      label,
      startMs,
      endMs,
    });
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={`inline-flex items-center gap-2 h-9 px-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
          value.id === 'all'
            ? 'border-[#dce1e8] bg-[#f8f9fb] hover:bg-white text-[#161a23]'
            : 'border-[#4338ca]/40 bg-[#eef2ff] text-[#3730a3]'
        }`}
      >
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="px-1.5 py-0.5 rounded bg-white/80 border border-[#dce1e8] font-mono text-[11px]">
          {value.badge}
        </span>
        <span>{value.label}</span>
        <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
      </button>

      {value.id !== 'all' && (
        <button
          type="button"
          onClick={() => onChange(DEFAULT_DATE_RANGE)}
          aria-label="Clear date range filter"
          title="Clear date filter"
          className="ml-1.5 inline-flex items-center justify-center h-9 w-8 rounded-lg border border-[#dce1e8] bg-[#f8f9fb] hover:bg-[#eceff4] text-[#596377] hover:text-[#161a23] cursor-pointer align-middle"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-label="Select date and time range"
          className="absolute right-0 mt-2 z-40 w-[min(92vw,660px)] bg-white border border-[#dce1e8] rounded-xl shadow-lg overflow-hidden grid grid-cols-1 md:grid-cols-[1.25fr_0.95fr]"
        >
          <div className="p-4 border-b md:border-b-0 md:border-r border-[#e2e6ec] flex flex-col justify-between gap-4">
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-xs font-semibold text-[#161a23]">Type custom times like:</span>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(DEFAULT_DATE_RANGE);
                      setOpen(false);
                    }}
                    className="text-[11px] font-medium text-[#4338ca] hover:text-[#3730a3] cursor-pointer"
                  >
                    All time
                  </button>
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    applyExpression(customExpr);
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="text"
                    value={customExpr}
                    onChange={(e) => {
                      setCustomExpr(e.target.value);
                      if (exprError) setExprError(null);
                    }}
                    placeholder="45m, 12 hours, today, Dec 1 - Dec 2"
                    className="flex-1 h-8 px-2.5 rounded-md border border-[#dce1e8] bg-[#f8f9fb] text-xs text-[#161a23] focus:bg-white focus:border-[#4338ca]"
                  />
                  <button
                    type="submit"
                    className="h-8 px-2.5 rounded-md bg-[#4338ca] hover:bg-[#3730a3] text-white text-xs font-medium cursor-pointer shrink-0"
                  >
                    Apply
                  </button>
                </form>
                {exprError && <p className="mt-1 text-[11px] text-[#b42318]">{exprError}</p>}
              </div>

              <div>
                <div className="text-[11px] font-medium text-[#596377] mb-1.5">Relative</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_CHIPS.map((chip) => {
                    const active = value.label.toLowerCase().includes(chip) || value.badge.toLowerCase() === chip;
                    return (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => {
                          setCustomExpr(chip);
                          applyExpression(chip);
                        }}
                        className={`px-2 py-1 rounded text-[11px] font-mono transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#4338ca] text-white'
                            : 'bg-[#f1f3f7] hover:bg-[#e5e9f0] text-[#161a23]'
                        }`}
                      >
                        {chip}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#596377] mb-1.5">
                  <Calendar className="h-3 w-3" aria-hidden="true" />
                  <span>Fixed date &amp; time range</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <label className="block">
                    <span className="block text-[10px] text-[#596377] mb-0.5">From</span>
                    <input
                      type="datetime-local"
                      value={fromInput}
                      onChange={(e) => setFromInput(e.target.value)}
                      className="w-full h-8 px-2 rounded-md border border-[#dce1e8] bg-[#f8f9fb] text-[11px] font-mono text-[#161a23] focus:bg-white focus:border-[#4338ca]"
                    />
                  </label>
                  <label className="block">
                    <span className="block text-[10px] text-[#596377] mb-0.5">To</span>
                    <input
                      type="datetime-local"
                      value={toInput}
                      onChange={(e) => setToInput(e.target.value)}
                      className="w-full h-8 px-2 rounded-md border border-[#dce1e8] bg-[#f8f9fb] text-[11px] font-mono text-[#161a23] focus:bg-white focus:border-[#4338ca]"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={applyFixedInputs}
                  className="mt-2 h-8 px-3 rounded-md bg-[#eceff4] hover:bg-[#e1e5ed] text-xs font-medium text-[#161a23] cursor-pointer"
                >
                  Apply fixed range
                </button>
              </div>
            </div>

            <div className="pt-3 border-t border-[#eceff4] text-[11px] text-[#596377] space-y-0.5">
              <div className="font-medium text-[#161a23]">Time display preferences</div>
              <div>{timezoneLabel} · 12-hour format</div>
            </div>
          </div>

          <div className="py-2 max-h-[340px] overflow-y-auto bg-[#fafbfc]">
            <button
              type="button"
              onClick={() => {
                onChange(DEFAULT_DATE_RANGE);
                setOpen(false);
              }}
              className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-xs transition-colors cursor-pointer ${
                value.id === 'all'
                  ? 'bg-[#eef2ff] text-[#3730a3] font-medium'
                  : 'hover:bg-[#f1f3f7] text-[#161a23]'
              }`}
            >
              <span className="inline-block w-9 text-center py-0.5 rounded bg-white border border-[#dce1e8] font-mono text-[11px] text-[#596377]">
                All
              </span>
              <span>All time</span>
            </button>
            {PRESETS.map((preset) => {
              const active = value.id === preset.badge;
              return (
                <button
                  key={preset.badge}
                  type="button"
                  onClick={() => {
                    onChange({
                      id: preset.badge,
                      badge: preset.badge,
                      label: preset.label,
                      startMs: null,
                      endMs: null,
                      relativeMs: preset.ms,
                    });
                    setOpen(false);
                  }}
                  className={`w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#eef2ff] text-[#3730a3] font-medium'
                      : 'hover:bg-[#f1f3f7] text-[#161a23]'
                  }`}
                >
                  <span className="inline-block w-9 text-center py-0.5 rounded bg-white border border-[#dce1e8] font-mono text-[11px] text-[#596377]">
                    {preset.badge}
                  </span>
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
