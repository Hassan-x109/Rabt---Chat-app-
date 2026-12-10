import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Search, Shield, X } from 'lucide-react';
import {
  AdminAuditRecord,
  FullUserProfile,
  PublicUser,
  ReportEvidenceRecord,
  ReportRecord,
  ReportStatus,
} from '../types/chat.ts';
import {
  fetchAdminDashboardData,
  fetchReportEvidence,
  logAdminAction,
  resolveOrDismissReport,
  toggleUserActiveByAdmin,
} from '../services/chatService.ts';
import { formatUserError } from '../utils/errors.ts';

type AdminTab = 'REPORTS' | 'USERS' | 'AUDIT';

export function AdminPage({
  profile,
  onToast,
}: {
  profile: FullUserProfile;
  onToast: (kind: 'info' | 'success' | 'error' | 'reminder', msg: string) => void;
}) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<AdminTab>('REPORTS');
  const [loading, setLoading] = useState(true);

  const [stats, setStats] = useState({ registeredUsers: 0, onlineNow: 0, openReports: 0 });
  const [users, setUsers] = useState<(PublicUser & { email?: string })[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditRecord[]>([]);

  const [reportFilter, setReportFilter] = useState<'ALL' | ReportStatus>('OPEN');
  const [userSearch, setUserSearch] = useState('');

  // Report Detail Dialog
  const [selectedReport, setSelectedReport] = useState<ReportRecord | null>(null);
  const [evidence, setEvidence] = useState<ReportEvidenceRecord[]>([]);
  const [resolutionNote, setResolutionNote] = useState('');
  const [alsoDeactivate, setAlsoDeactivate] = useState(false);

  // Deactivate User Dialog
  const [deactivateTarget, setDeactivateTarget] = useState<PublicUser | null>(null);
  const [deactivateReason, setDeactivateReason] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminDashboardData();
      setStats(data.stats);
      setUsers(data.users);
      setReports(data.reports);
      setAuditLogs(data.auditLogs);
    } catch (err) {
      onToast('error', formatUserError(err, 'Failed to load admin console.'));
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    if (profile.role !== 'ADMIN') {
      navigate('/');
      return;
    }
    void loadAll();
  }, [profile.role, navigate, loadAll]);

  const handleOpenReport = async (rep: ReportRecord) => {
    setSelectedReport(rep);
    setResolutionNote(rep.resolutionNote || '');
    setAlsoDeactivate(false);
    try {
      const ev = await fetchReportEvidence(profile, rep.id);
      setEvidence(ev);
    } catch (err) {
      onToast('error', formatUserError(err, 'Could not load report evidence.'));
    }
  };

  const handleResolveReport = async (action: 'RESOLVE' | 'DISMISS') => {
    if (!selectedReport) return;
    if (resolutionNote.trim().length > 500) {
      onToast('error', `Resolution note is too long (${resolutionNote.trim().length}/500 characters).`);
      return;
    }
    try {
      await resolveOrDismissReport({
        admin: profile,
        report: selectedReport,
        action,
        note: resolutionNote,
        deactivateUser: alsoDeactivate,
      });
      setSelectedReport(null);
      onToast('success', `Report ${action === 'RESOLVE' ? 'resolved' : 'dismissed'}.`);
      await loadAll();
    } catch (err) {
      onToast('error', formatUserError(err, 'Could not update the report status.'));
    }
  };

  const handleConfirmDeactivate = async () => {
    if (!deactivateTarget) return;
    const cleanReason = deactivateReason.trim();
    if (!cleanReason) {
      onToast('error', 'Please enter a reason for deactivating this account.');
      return;
    }
    if (cleanReason.length > 300) {
      onToast('error', `Deactivation reason is too long (${cleanReason.length}/300 characters).`);
      return;
    }
    try {
      await toggleUserActiveByAdmin(profile, deactivateTarget, false, cleanReason);
      setDeactivateTarget(null);
      setDeactivateReason('');
      onToast('success', 'User deactivated.');
      await loadAll();
    } catch (err) {
      onToast('error', formatUserError(err, 'Could not deactivate this account.'));
    }
  };

  const filteredReports = reports.filter((r) => reportFilter === 'ALL' || r.status === reportFilter);
  const filteredUsers = users.filter((u) => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return true;
    return u.displayNameLower.includes(q) || (u.email || '').toLowerCase().includes(q);
  });

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Back to chats"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            <h1 className="font-display text-lg font-bold">Administration Console</h1>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-6 space-y-6">
        {/* Three Stat Cards */}
        <section className="grid sm:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="text-xs text-slate-500">Registered Users</div>
            <div className="font-display text-3xl font-bold mt-1 font-mono tabular-nums">
              {stats.registeredUsers}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="text-xs text-slate-500">Online Now</div>
            <div className="font-display text-3xl font-bold mt-1 font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
              {stats.onlineNow}
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <div className="text-xs text-slate-500">Open Reports</div>
            <div className="font-display text-3xl font-bold mt-1 font-mono tabular-nums text-red-600 dark:text-red-400">
              {stats.openReports}
            </div>
          </div>
        </section>

        {/* Tabs */}
        <div className="flex gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-fit">
          {(['REPORTS', 'USERS', 'AUDIT'] as AdminTab[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                tab === t
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t === 'REPORTS' ? 'Reports' : t === 'USERS' ? 'Users' : 'Audit Log'}
            </button>
          ))}
        </div>

        {/* Tab Contents */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-sm text-slate-500">Loading administration data…</div>
          ) : tab === 'REPORTS' ? (
            <div>
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
                <div className="flex gap-1.5">
                  {(['OPEN', 'RESOLVED', 'DISMISSED', 'ALL'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setReportFilter(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium ${
                        reportFilter === st
                          ? 'text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                      style={reportFilter === st ? { backgroundColor: 'var(--accent)' } : undefined}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Reported User</th>
                      <th className="px-4 py-3 font-semibold">Reporter</th>
                      <th className="px-4 py-3 font-semibold">Reason</th>
                      <th className="px-4 py-3 font-semibold">Status</th>
                      <th className="px-4 py-3 font-semibold">Date</th>
                      <th className="px-4 py-3 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredReports.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                          No reports match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredReports.map((r) => (
                        <tr key={r.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-4 py-3 font-medium">{r.reportedUserName}</td>
                          <td className="px-4 py-3 text-slate-500">{r.reporterName}</td>
                          <td className="px-4 py-3">{r.reason}</td>
                          <td className="px-4 py-3 font-mono">{r.status}</td>
                          <td className="px-4 py-3 text-slate-500 font-mono tabular-nums">
                            {r.createdAt.toLocaleDateString()}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => void handleOpenReport(r)}
                              className="px-3 py-1 rounded-lg font-semibold text-white"
                              style={{ backgroundColor: 'var(--accent)' }}
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : tab === 'USERS' ? (
            <div>
              <div className="p-4 border-b border-slate-200 dark:border-slate-800">
                <div className="relative max-w-sm">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Search users by name or email..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Name</th>
                      <th className="px-4 py-3 font-semibold">Email</th>
                      <th className="px-4 py-3 font-semibold">Role</th>
                      <th className="px-4 py-3 font-semibold">State</th>
                      <th className="px-4 py-3 text-right font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredUsers.map((u) => (
                      <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3 font-medium">{u.displayName}</td>
                        <td className="px-4 py-3 text-slate-500">{u.email || '—'}</td>
                        <td className="px-4 py-3 font-mono">{u.role}</td>
                        <td className="px-4 py-3">
                          {u.active ? (
                            <span className="text-emerald-600 dark:text-emerald-400 font-medium">Active</span>
                          ) : (
                            <span className="text-red-600 dark:text-red-400 font-medium">Deactivated</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {u.role === 'ADMIN' ? (
                            <span className="text-slate-400">Protected</span>
                          ) : u.active ? (
                            <button
                              type="button"
                              onClick={() => setDeactivateTarget(u)}
                              className="px-3 py-1 rounded-lg bg-red-600 text-white font-semibold hover:bg-red-700"
                            >
                              Deactivate
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                void toggleUserActiveByAdmin(profile, u, true)
                                  .then(() => {
                                    onToast('success', 'User reactivated.');
                                    return loadAll();
                                  })
                                  .catch((e) => onToast('error', formatUserError(e, 'Could not reactivate this user.')))
                              }
                              className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                            >
                              Reactivate
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Timestamp</th>
                    <th className="px-4 py-3 font-semibold">Admin</th>
                    <th className="px-4 py-3 font-semibold">Action</th>
                    <th className="px-4 py-3 font-semibold">Target</th>
                    <th className="px-4 py-3 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        No audit log entries yet.
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-3 font-mono tabular-nums text-slate-500">
                          {l.createdAt.toLocaleString()}
                        </td>
                        <td className="px-4 py-3">{l.adminEmail || l.adminId}</td>
                        <td className="px-4 py-3 font-mono font-semibold">{l.action}</td>
                        <td className="px-4 py-3 font-mono text-slate-500">
                          {l.targetType}:{l.targetId.slice(0, 12)}
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{l.details}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>

      {/* Report Detail Modal */}
      {selectedReport && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-h-[90vh] overflow-y-auto shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold">
                Report #{selectedReport.id.slice(0, 10)} · {selectedReport.reason}
              </h3>
              <button type="button" onClick={() => setSelectedReport(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300">
              You can see only the messages the reporter chose to attach.
            </div>

            <div className="text-xs space-y-1">
              <div>
                <span className="font-semibold">Reported:</span> {selectedReport.reportedUserName}
              </div>
              <div>
                <span className="font-semibold">Reporter:</span> {selectedReport.reporterName}
              </div>
              <div>
                <span className="font-semibold">Details:</span> {selectedReport.details}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-500">Attached Evidence Snapshots</div>
              {evidence.map((ev) => (
                <div
                  key={ev.id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-xs space-y-1.5"
                >
                  <div className="flex items-center justify-between text-slate-500 font-mono">
                    <span>
                      {ev.senderName} · {ev.messageType}
                    </span>
                    <span>{ev.sentAt.toLocaleString()}</span>
                  </div>
                  {ev.contentSnapshot && <p className="text-sm">{ev.contentSnapshot}</p>}
                  {ev.transcriptSnapshot && (
                    <p className="text-xs text-slate-500">Transcript: {ev.transcriptSnapshot}</p>
                  )}
                  {ev.attachmentUrl && (
                    <a
                      href={ev.attachmentUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() =>
                        void logAdminAction(
                          profile,
                          'VIEW_REPORT_MEDIA',
                          'REPORT_EVIDENCE',
                          ev.id,
                          `Opened attached media in report ${selectedReport.id}`
                        )
                      }
                      className="inline-block text-blue-500 underline font-semibold"
                    >
                      View attached media
                    </a>
                  )}
                </div>
              ))}
            </div>

            {selectedReport.status === 'OPEN' && (
              <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <textarea
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  maxLength={500}
                  rows={2}
                  placeholder="Resolution note..."
                  className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                />
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={alsoDeactivate}
                    onChange={(e) => setAlsoDeactivate(e.target.checked)}
                  />
                  <span>Also deactivate {selectedReport.reportedUserName}</span>
                </label>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => void handleResolveReport('DISMISS')}
                    className="px-4 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-800"
                  >
                    Dismiss
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolveReport('RESOLVE')}
                    className="px-4 py-2 rounded-xl text-xs font-semibold text-white"
                    style={{ backgroundColor: 'var(--accent)' }}
                  >
                    Resolve
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Deactivate Reason Modal */}
      {deactivateTarget && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold">Deactivate {deactivateTarget.displayName}</h3>
              <button type="button" onClick={() => setDeactivateTarget(null)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              The user will be logged out immediately and blocked from all actions until reactivated.
            </p>
            <textarea
              value={deactivateReason}
              onChange={(e) => setDeactivateReason(e.target.value)}
              maxLength={300}
              rows={2}
              placeholder="Reason for deactivation..."
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeactivateTarget(null)}
                className="px-4 py-2 rounded-xl text-xs border border-slate-200 dark:border-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmDeactivate()}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-red-600 hover:bg-red-700"
              >
                Deactivate User
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
