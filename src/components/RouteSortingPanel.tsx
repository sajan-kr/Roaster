import React from 'react';
import { AlertTriangle, ArrowDownUp, Compass, Loader2, MapPin, ShieldCheck, Clock, Sparkles } from 'lucide-react';
import type { RouteSortMode } from '../lib/types.ts';

interface RouteSortingPanelProps {
  tripType: 'pickup' | 'drop';
  femaleFirstEnabled: boolean;
  disabled?: boolean;
  busyMode: string | null;
  activeSortHint?: string;
  onSort: (mode: Exclude<RouteSortMode, 'manual'>) => void;
  overwriteConfirm: {
    mode: Exclude<RouteSortMode, 'manual'>;
    routeId?: string;
    message: string;
    manualRouteNames: string[];
  } | null;
  onConfirmOverwrite: () => void;
  onCancelOverwrite: () => void;
}

const SORT_OPTIONS: Array<{
  mode: Exclude<RouteSortMode, 'manual'>;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  dropOnlyHint?: string;
}> = [
  { mode: 'optimized', label: 'Optimized Road', icon: Sparkles },
  { mode: 'locality', label: 'Locality', icon: MapPin },
  { mode: 'direction', label: 'Route Direction', icon: Compass },
  { mode: 'gender_priority', label: 'Gender Priority', icon: ShieldCheck, dropOnlyHint: 'Female-First -> Male-Last' },
  { mode: 'shift', label: 'Shift Priority', icon: Clock },
];

export const RouteSortingPanel: React.FC<RouteSortingPanelProps> = ({
  tripType,
  femaleFirstEnabled,
  disabled = false,
  busyMode,
  onSort,
  overwriteConfirm,
  onConfirmOverwrite,
  onCancelOverwrite,
}) => {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[#E3E8EF] bg-white px-4 py-2.5">
        <div className="mr-1 flex items-center gap-1.5 text-xs font-bold text-[#17243A]">
          <ArrowDownUp className="h-3.5 w-3.5 text-[#697586]" />
          <span>Sort Routes:</span>
        </div>
        {SORT_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const isBusy = busyMode === opt.mode;
          return (
            <button
              key={opt.mode}
              type="button"
              disabled={disabled || busyMode !== null}
              title={opt.dropOnlyHint && tripType === 'drop' ? opt.dropOnlyHint : opt.label}
              onClick={() => onSort(opt.mode)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#E3E8EF] bg-[#F4F6F9] px-2.5 py-1.5 text-[11px] font-semibold text-[#17243A] hover:border-[#17243A]/30 hover:bg-[#E3E8EF]/60 disabled:opacity-45 transition-colors cursor-pointer"
            >
              {isBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Icon className="h-3 w-3 text-[#697586]" />}
              <span>{opt.label}</span>
            </button>
          );
        })}
        {tripType === 'drop' && (
          <span className="ml-auto text-[11px] font-medium text-[#697586]">
            Policy:{' '}
            <strong className={femaleFirstEnabled ? 'text-[#168C83]' : 'text-[#697586]'}>
              {femaleFirstEnabled ? 'Female-First, Male-Last' : 'Standard'}
            </strong>
          </span>
        )}
      </div>

      {overwriteConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#17243A]/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E3E8EF] bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="h-5 w-5 shrink-0 text-[#D99A20] mt-0.5" />
              <div>
                <h3 className="text-sm font-bold text-[#17243A]">Overwrite Manual Stop Order?</h3>
                <p className="mt-1 text-xs text-[#697586] leading-relaxed">{overwriteConfirm.message}</p>
                {overwriteConfirm.manualRouteNames.length > 0 && (
                  <p className="mt-2 text-[11px] font-semibold text-[#202B3C]">
                    Manually edited: {overwriteConfirm.manualRouteNames.join(', ')}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onCancelOverwrite}
                className="rounded-lg border border-[#E3E8EF] bg-white px-3.5 py-2 text-xs font-semibold text-[#202B3C] hover:bg-[#F4F6F9] cursor-pointer"
              >
                Keep Manual Order
              </button>
              <button
                type="button"
                disabled={busyMode !== null}
                onClick={onConfirmOverwrite}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#F4BC36] px-4 py-2 text-xs font-bold text-[#17243A] hover:bg-[#E0A822] disabled:opacity-60 cursor-pointer"
              >
                {busyMode !== null && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Re-sort &amp; Save
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
