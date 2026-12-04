import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { RealtimeChannelState } from '../lib/backend/interface';

export function ConnectionBadge({
  browserOnline,
  realtimeState,
}: {
  browserOnline: boolean;
  realtimeState: RealtimeChannelState;
}) {
  if (!browserOnline || realtimeState === 'offline') {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 rounded-md border-2 border-[#D85B54] bg-[#FCECEB] px-2.5 py-1 text-xs font-bold text-[#7F1D1D]"
      >
        <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
        <span>Offline</span>
      </span>
    );
  }

  if (realtimeState === 'reconnecting') {
    return (
      <span
        role="status"
        aria-live="polite"
        className="inline-flex items-center gap-1.5 rounded-md border-2 border-[#E8B94D] bg-[#FDF6E2] px-2.5 py-1 text-xs font-bold text-ink"
      >
        <RefreshCw className="h-3.5 w-3.5 motion-safe:animate-spin" aria-hidden="true" />
        <span>Reconnecting...</span>
      </span>
    );
  }

  return (
    <span
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-1.5 rounded-md border-2 border-[#4E9B70] bg-[#EBF6EF] px-2.5 py-1 text-xs font-bold text-[#14532D]"
    >
      <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
      <span>Connected</span>
    </span>
  );
}
