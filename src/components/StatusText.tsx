import {Loader2} from 'lucide-react';
import {formatStatusLabel, isActiveCallStatus, statusTextClass, type AnyStatus} from '../utils/format';

interface StatusTextProps {
  status: AnyStatus | string;
  className?: string;
}

export function StatusText({status, className = ''}: StatusTextProps) {
  const active = isActiveCallStatus(status);
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap ${statusTextClass(status)} ${className}`}>
      {active && <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />}
      <span>{formatStatusLabel(status)}</span>
    </span>
  );
}
