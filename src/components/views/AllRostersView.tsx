import React, { useMemo, useState } from 'react';
import {
  CalendarPlus,
  ClipboardList,
  Copy,
  Download,
  ExternalLink,
  Lock,
  Search,
  Trash2,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import {
  buildRosterExportRows,
  exportCabWiseRosterPdf,
  exportRowsToExcel,
  getRouteModeLabel,
} from '../../lib/exports.ts';
import type { Roster } from '../../lib/types.ts';
import { ConfirmModal, EmptyState, InlineStatusText, PageHeader, getRosterStatusTone } from '../ui/Primitives.tsx';

function getDropPolicyLabel(r: Roster): { label: string; tone: 'teal' | 'warning' | 'error' | 'muted' } {
  if (r.tripType !== 'drop') return { label: 'Pickup (Inward)', tone: 'muted' };
  if (r.femaleFirstPolicy === false) return { label: 'Standard Drop', tone: 'muted' };
  const viol = r.routes.filter((rt) => rt.hasPolicyViolation).length;
  if (viol > 0) return { label: `${viol} violation${viol === 1 ? '' : 's'}`, tone: 'error' };
  const miss = r.policySummary?.missingGenderCount ?? r.routes.reduce((s, rt) => s + (rt.unspecifiedGenderCount || 0), 0);
  if (miss > 0) return { label: `Review (${miss})`, tone: 'warning' };
  return { label: 'Female-First OK', tone: 'teal' };
}

export const AllRostersView: React.FC = () => {
  const {
    activeCompany,
    offices,
    rosters,
    shifts,
    setActiveRosterId,
    setView,
    duplicateRoster,
    updateRosterStatus,
    deleteRoster,
    showToast,
  } = useApp();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'draft' | 'approved' | 'locked'>('all');
  const [tripFilter, setTripFilter] = useState<'all' | 'pickup' | 'drop'>('all');
  const [shiftFilter, setShiftFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Roster | null>(null);

  const counts = useMemo(() => {
    let draft = 0;
    let approved = 0;
    let locked = 0;
    for (const r of rosters) {
      if (r.status === 'draft') draft += 1;
      else if (r.status === 'approved') approved += 1;
      else if (r.status === 'locked') locked += 1;
    }
    return { total: rosters.length, draft, approved, locked };
  }, [rosters]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rosters.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (tripFilter !== 'all' && r.tripType !== tripFilter) return false;
      if (shiftFilter !== 'all' && r.shiftId !== shiftFilter) return false;
      if (dateFilter && r.rosterDate !== dateFilter) return false;
      if (!q) return true;
      return (
        (r.rosterNumber || '').toLowerCase().includes(q) ||
        r.shiftName.toLowerCase().includes(q) ||
        r.officeName.toLowerCase().includes(q) ||
        r.rosterDate.toLowerCase().includes(q)
      );
    });
  }, [rosters, query, statusFilter, tripFilter, shiftFilter, dateFilter]);

  const openRoster = (r: Roster) => {
    setActiveRosterId(r.id);
    setView('map');
  };

  const handleDuplicate = async (r: Roster) => {
    setBusyId(r.id);
    try {
      await duplicateRoster(r.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to duplicate roster.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatus = async (r: Roster, next: 'approved' | 'locked') => {
    setBusyId(r.id);
    try {
      await updateRosterStatus(r.id, next);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Status update failed.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await deleteRoster(deleteTarget.id);
      setDeleteTarget(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete roster.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const exportPdf = (r: Roster) => {
    const off = offices.find((o) => o.id === r.officeId) || offices[0];
    exportCabWiseRosterPdf(r, activeCompany?.name || 'Canary Yellow Logistics Private Limited', {
      cin: activeCompany?.cin,
      officeAddress: off?.address,
    });
  };

  const exportExcel = (r: Roster) => {
    const rows = buildRosterExportRows(r);
    exportRowsToExcel(
      `smartcab_${r.tripType}_v${r.versionNumber || 1}_${r.rosterDate}.xlsx`,
      'Roster',
      rows
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="All Rosters"
        description="Search, reopen, approve, lock, duplicate, or export every saved pickup and drop roster."
        actions={
          <button
            onClick={() => setView('create_roster')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#F4BC36] px-4 py-2 text-xs font-bold text-[#17243A] hover:bg-[#E0A822] transition-colors cursor-pointer"
          >
            <CalendarPlus className="h-4 w-4" />
            Create Roster
          </button>
        }
      />

      {/* Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Total Saved', value: counts.total, tone: 'text-[#17243A]' },
          { label: 'Drafts', value: counts.draft, tone: 'text-[#B57B10]' },
          { label: 'Approved', value: counts.approved, tone: 'text-[#168C83]' },
          { label: 'Locked', value: counts.locked, tone: 'text-[#17243A]' },
        ].map((k) => (
          <div key={k.label} className="rounded-lg border border-[#E3E8EF] bg-white px-4 py-3">
            <div className="text-[11px] font-medium text-[#697586]">{k.label}</div>
            <div className={`mt-1 font-mono text-2xl font-bold tabular-nums ${k.tone}`}>{k.value}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-lg border border-[#E3E8EF] bg-white p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#697586]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search roster number, shift, office, or date..."
            className="w-full rounded-md border border-[#E3E8EF] bg-[#F4F6F9] py-2 pl-8 pr-3 text-xs text-[#202B3C] placeholder:text-[#697586] focus:border-[#17243A] focus:bg-white focus:outline-none"
          />
        </div>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
          className="rounded-md border border-[#E3E8EF] bg-white px-2.5 py-2 text-xs font-medium text-[#202B3C]"
        >
          <option value="all">All Statuses</option>
          <option value="draft">Draft</option>
          <option value="approved">Approved</option>
          <option value="locked">Locked</option>
        </select>
        <select
          aria-label="Filter by trip type"
          value={tripFilter}
          onChange={(e) => setTripFilter(e.target.value as typeof tripFilter)}
          className="rounded-md border border-[#E3E8EF] bg-white px-2.5 py-2 text-xs font-medium text-[#202B3C]"
        >
          <option value="all">Pickup &amp; Drop</option>
          <option value="pickup">Pickup Only</option>
          <option value="drop">Drop Only</option>
        </select>
        <select
          aria-label="Filter by shift"
          value={shiftFilter}
          onChange={(e) => setShiftFilter(e.target.value)}
          className="rounded-md border border-[#E3E8EF] bg-white px-2.5 py-2 text-xs font-medium text-[#202B3C]"
        >
          <option value="all">All Shifts</option>
          {shifts.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <input
          type="date"
          aria-label="Filter by date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="rounded-md border border-[#E3E8EF] bg-white px-2.5 py-1.5 text-xs font-mono text-[#202B3C]"
        />
        {(query || statusFilter !== 'all' || tripFilter !== 'all' || shiftFilter !== 'all' || dateFilter) && (
          <button
            onClick={() => {
              setQuery('');
              setStatusFilter('all');
              setTripFilter('all');
              setShiftFilter('all');
              setDateFilter('');
            }}
            className="text-xs font-semibold text-[#168C83] hover:underline cursor-pointer px-2"
          >
            Reset
          </button>
        )}
      </div>

      {/* Table */}
      {rosters.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No rosters saved yet"
          description="Create your first pickup or drop roster from the employee directory. Every saved version will appear here for reopening, approval, locking, and driver-ready export."
          action={
            <button
              onClick={() => setView('create_roster')}
              className="rounded-lg bg-[#F4BC36] px-4 py-2 text-xs font-bold text-[#17243A] hover:bg-[#E0A822] cursor-pointer"
            >
              Create First Roster
            </button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No matching rosters"
          description="Try clearing or adjusting your search text, status, shift, or date filters."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-[#E3E8EF] bg-white">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E3E8EF] bg-[#F4F6F9] text-[#697586]">
              <tr>
                <th className="px-4 py-3 font-semibold">Roster Number</th>
                <th className="px-3 py-3 font-semibold">Date / Shift</th>
                <th className="px-3 py-3 font-semibold">Trip / Policy</th>
                <th className="px-3 py-3 text-right font-semibold">Cabs</th>
                <th className="px-3 py-3 text-right font-semibold">Assigned</th>
                <th className="px-3 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E8EF]">
              {filtered.map((r) => {
                const policy = getDropPolicyLabel(r);
                const busy = busyId === r.id;
                return (
                  <tr key={r.id} className="hover:bg-[#F4F6F9]/60 transition-colors">
                    <td className="px-4 py-3">
                      <button
                        onClick={() => openRoster(r)}
                        className="font-mono font-bold text-[#17243A] hover:text-[#168C83] cursor-pointer text-left"
                      >
                        {r.rosterNumber || `Version ${r.versionNumber || 1}`}
                      </button>
                      <div className="mt-0.5 text-[11px] text-[#697586]">
                        {getRouteModeLabel(r.routingMode)}
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-mono tabular-nums font-medium text-[#202B3C]">{r.rosterDate}</div>
                      <div className="text-[11px] text-[#697586]">{r.shiftName}</div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="font-semibold capitalize text-[#202B3C]">{r.tripType}</div>
                      <InlineStatusText tone={policy.tone} label={policy.label} />
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums font-semibold text-[#202B3C]">
                      {r.routes.length}
                    </td>
                    <td className="px-3 py-3 text-right font-mono tabular-nums text-[#202B3C]">
                      {r.assignedEmployees}/{r.totalEmployees}
                    </td>
                    <td className="px-3 py-3">
                      <InlineStatusText
                        tone={getRosterStatusTone(r.status)}
                        label={r.status.charAt(0).toUpperCase() + r.status.slice(1)}
                        showIcon={r.status === 'approved'}
                      />
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => openRoster(r)}
                          title="Open in Routes & Map"
                          className="inline-flex items-center gap-1 rounded-md bg-[#17243A] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-[#1E2F4A] cursor-pointer"
                        >
                          <ExternalLink className="h-3 w-3" />
                          Open
                        </button>
                        <button
                          onClick={() => exportPdf(r)}
                          title="Download PDF"
                          className="rounded-md border border-[#E3E8EF] bg-white p-1.5 text-[#202B3C] hover:bg-[#F4F6F9] cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          onClick={() => exportExcel(r)}
                          title="Download Excel"
                          className="rounded-md border border-[#E3E8EF] bg-white px-2 py-1.5 text-[10px] font-bold text-[#168C83] hover:bg-[#E9F6F5] cursor-pointer"
                        >
                          XLSX
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => handleDuplicate(r)}
                          title="Duplicate as new draft"
                          className="rounded-md border border-[#E3E8EF] bg-white p-1.5 text-[#697586] hover:text-[#17243A] hover:bg-[#F4F6F9] disabled:opacity-40 cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                        {r.status === 'draft' && (
                          <button
                            disabled={busy}
                            onClick={() => handleStatus(r, 'approved')}
                            title="Approve roster"
                            className="rounded-md border border-[#168C83]/40 bg-[#E9F6F5] px-2 py-1.5 text-[10px] font-bold text-[#168C83] hover:bg-[#168C83] hover:text-white disabled:opacity-40 cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                        {r.status === 'approved' && (
                          <button
                            disabled={busy}
                            onClick={() => handleStatus(r, 'locked')}
                            title="Lock roster"
                            className="rounded-md border border-[#E3E8EF] bg-white p-1.5 text-[#17243A] hover:bg-[#F4F6F9] disabled:opacity-40 cursor-pointer"
                          >
                            <Lock className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {r.status === 'draft' && (
                          <button
                            disabled={busy}
                            onClick={() => setDeleteTarget(r)}
                            title="Delete draft roster"
                            className="rounded-md border border-[#E3E8EF] bg-white p-1.5 text-[#697586] hover:bg-[#FDF0F0] hover:text-[#D9534F] disabled:opacity-40 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete Draft Roster?"
        message={`This will permanently delete "${deleteTarget?.rosterNumber || `Version ${deleteTarget?.versionNumber || 1}`}" and all its stops from the database.`}
        confirmLabel="Delete Roster"
        busy={Boolean(deleteTarget && busyId === deleteTarget.id)}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};
