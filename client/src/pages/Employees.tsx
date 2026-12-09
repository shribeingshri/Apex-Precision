import React, { useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { Employee, Department, Role } from '../types';
import { Badge } from '../components/common/Badge';
import { Modal } from '../components/common/Modal';
import { formatDate, formatDateTime } from '../utils/format';
import {
  Plus,
  Mail,
  Phone,
  Briefcase,
  Shield,
  UserPlus,
  History,
  Lock,
  Unlock,
  Copy,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

const ROLES: Role[] = [
  'SUPER_ADMIN',
  'MANAGEMENT',
  'FINANCE_MANAGER',
  'PROJECT_MANAGER',
  'SALES_MANAGER',
  'OPERATIONS_STAFF',
  'EMPLOYEE',
];

export const Employees: React.FC = () => {
  const { user, hasPermission } = useAuth();
  const canViewEmployees = hasPermission('VIEW_EMPLOYEES');
  const canManageEmployees = hasPermission('MANAGE_EMPLOYEES');
  const canViewUsers = hasPermission('VIEW_USERS');
  const canManageUsers = hasPermission('MANAGE_USERS');
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';

  const [activeTab, setActiveTab] = useState<'DIRECTORY' | 'USERS' | 'INVITATIONS' | 'AUDITS'>(
    canViewEmployees ? 'DIRECTORY' : 'USERS'
  );

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [systemUsers, setSystemUsers] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<any[]>([]);
  const [audits, setAudits] = useState<any[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  const [isEmpModalOpen, setIsEmpModalOpen] = useState(false);
  const [isInviteModalOpen, setIsInviteModalOpen] = useState(false);
  const [roleModalUser, setRoleModalUser] = useState<any | null>(null);
  const [issuedTokenInfo, setIssuedTokenInfo] = useState<{ email: string; token: string } | null>(
    null
  );

  const [empForm, setEmpForm] = useState({
    name: '',
    email: '',
    phone: '',
    departmentId: '',
    designation: 'Senior Manufacturing Engineer',
    joiningDate: new Date().toISOString().split('T')[0],
  });

  const [inviteForm, setInviteForm] = useState({
    fullName: '',
    email: '',
    role: 'EMPLOYEE' as Role,
    departmentId: '',
    designation: 'Manufacturing Specialist',
    facilityCode: 'PLANT-01',
    businessUnit: 'PRECISION-CNC',
  });

  const [roleUpdateForm, setRoleUpdateForm] = useState({
    role: 'EMPLOYEE' as Role,
    facilityCode: '',
    businessUnit: '',
    reason: '',
  });

  const fetchData = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const tasks: Promise<any>[] = [];

      if (canViewEmployees) {
        tasks.push(
          apiRequest<Employee[]>('/api/employees').then(setEmployees),
          apiRequest<Department[]>('/api/employees/departments').then((depts) => {
            setDepartments(depts);
            if (depts.length > 0) {
              setEmpForm((prev) => ({ ...prev, departmentId: prev.departmentId || depts[0].id }));
              setInviteForm((prev) => ({
                ...prev,
                departmentId: prev.departmentId || depts[0].id,
              }));
            }
          })
        );
      }

      if (canViewUsers) {
        tasks.push(apiRequest<any[]>('/api/auth/users').then(setSystemUsers));
      }

      if (canManageUsers) {
        tasks.push(
          apiRequest<any[]>('/api/auth/invitations').then(setInvitations),
          apiRequest<any[]>('/api/auth/permission-audits').then(setAudits)
        );
      }

      await Promise.all(tasks);
    } catch (err: any) {
      setError(err.message || 'Failed to load workforce and RBAC records.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleCreateEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/employees', {
        method: 'POST',
        body: JSON.stringify(empForm),
      });
      setIsEmpModalOpen(false);
      setStatusBanner('Employee directory record created.');
      setEmpForm((prev) => ({ ...prev, name: '', email: '', phone: '' }));
      fetchData();
    } catch (err: any) {
      setError(err.message || 'Failed to add employee.');
    }
  };

  const handleIssueInvitation = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<{ invitation: any; invitationToken: string }>(
        '/api/auth/invitations',
        {
          method: 'POST',
          body: JSON.stringify({
            ...inviteForm,
            departmentId: inviteForm.departmentId || null,
          }),
        }
      );
      setIsInviteModalOpen(false);
      setIssuedTokenInfo({
        email: res.invitation.email,
        token: res.invitationToken,
      });
      setStatusBanner(`Invitation issued for ${res.invitation.email} (${res.invitation.role}).`);
      setInviteForm((prev) => ({ ...prev, fullName: '', email: '' }));
      fetchData();
    } catch (err: any) {
      setError(err.message || 'Failed to issue invitation.');
    }
  };

  const handleRevokeInvitation = async (id: string, email: string) => {
    if (!window.confirm(`Revoke pending invitation for ${email}?`)) return;
    setError(null);
    try {
      await apiRequest(`/api/auth/invitations/${id}`, { method: 'DELETE' });
      setStatusBanner(`Revoked invitation for ${email}.`);
      fetchData();
    } catch (err: any) {
      setError(err.message || 'Failed to revoke invitation.');
    }
  };

  const handleToggleUserStatus = async (targetUser: any, action: 'TOGGLE' | 'UNLOCK') => {
    const confirmText =
      action === 'UNLOCK'
        ? `Clear login lockout for ${targetUser.email}?`
        : `${targetUser.isActive ? 'Deactivate' : 'Reactivate'} user account ${targetUser.email}?`;
    if (!window.confirm(confirmText)) return;

    setError(null);
    try {
      await apiRequest(`/api/auth/users/${targetUser.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify(
          action === 'UNLOCK'
            ? { unlock: true, reason: 'Manual lockout reset by administrator' }
            : {
                isActive: !targetUser.isActive,
                reason: targetUser.isActive
                  ? 'Account deactivated via RBAC console'
                  : 'Account reactivated via RBAC console',
              }
        ),
      });
      setStatusBanner(`Updated account status for ${targetUser.email}.`);
      fetchData();
    } catch (err: any) {
      setError(err.message || 'Failed to update user status.');
    }
  };

  const handleUpdateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleModalUser) return;
    setError(null);
    try {
      await apiRequest(`/api/auth/users/${roleModalUser.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({
          role: roleUpdateForm.role,
          facilityCode: roleUpdateForm.facilityCode || null,
          businessUnit: roleUpdateForm.businessUnit || null,
          reason: roleUpdateForm.reason,
        }),
      });
      setStatusBanner(`Updated role and scope for ${roleModalUser.email}.`);
      setRoleModalUser(null);
      fetchData();
    } catch (err: any) {
      setError(err.message || 'Failed to update role.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Team Directory, Invitations &amp; RBAC Governance
          </h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Role-scoped workforce provisioning, invitation onboarding, and immutable permission audit trail
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {canManageUsers && (
            <button
              onClick={() => setIsInviteModalOpen(true)}
              className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-sm transition flex items-center gap-2 shadow-lg shadow-emerald-500/20"
            >
              <UserPlus className="w-4 h-4" /> Invite User
            </button>
          )}
          {canManageEmployees && (
            <button
              onClick={() => setIsEmpModalOpen(true)}
              className="px-4 py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold rounded-xl text-sm transition flex items-center gap-2 shadow-lg shadow-sky-500/20"
            >
              <Plus className="w-4 h-4" /> Add Employee
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-200 text-xs flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {statusBanner && (
        <div className="p-4 rounded-xl bg-emerald-950/50 border border-emerald-800 text-emerald-200 text-xs flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
            <span>{statusBanner}</span>
          </div>
          <button
            onClick={() => setStatusBanner(null)}
            className="text-slate-400 hover:text-white text-xs"
          >
            Dismiss
          </button>
        </div>
      )}

      {issuedTokenInfo && (
        <div className="p-4 rounded-2xl bg-sky-950/50 border border-sky-700/70 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-sky-300">
              One-Time Invitation Token Issued for {issuedTokenInfo.email}
            </span>
            <button
              onClick={() => setIssuedTokenInfo(null)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
          <p className="text-xs text-slate-300">
            Share this onboarding link securely with the recipient (token is hashed at rest and shown only once):
          </p>
          <div className="flex items-center gap-2">
            <code className="flex-1 p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-xs text-sky-300 font-mono break-all">
              {`${window.location.origin}/login?invite=${issuedTokenInfo.token}`}
            </code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(
                  `${window.location.origin}/login?invite=${issuedTokenInfo.token}`
                );
                setStatusBanner('Onboarding invitation URL copied to clipboard.');
              }}
              className="px-3 py-2 bg-sky-500 text-slate-950 rounded-lg text-xs font-semibold flex items-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" /> Copy Link
            </button>
          </div>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {canViewEmployees && (
          <button
            onClick={() => setActiveTab('DIRECTORY')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeTab === 'DIRECTORY'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:text-white bg-slate-900'
            }`}
          >
            Employee Directory ({employees.length})
          </button>
        )}
        {canViewUsers && (
          <button
            onClick={() => setActiveTab('USERS')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
              activeTab === 'USERS'
                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                : 'text-slate-400 hover:text-white bg-slate-900'
            }`}
          >
            <Shield className="w-3.5 h-3.5" /> System Users &amp; Roles ({systemUsers.length})
          </button>
        )}
        {canManageUsers && (
          <>
            <button
              onClick={() => setActiveTab('INVITATIONS')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                activeTab === 'INVITATIONS'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-white bg-slate-900'
              }`}
            >
              Invitations ({invitations.length})
            </button>
            <button
              onClick={() => setActiveTab('AUDITS')}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 ${
                activeTab === 'AUDITS'
                  ? 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                  : 'text-slate-400 hover:text-white bg-slate-900'
              }`}
            >
              <History className="w-3.5 h-3.5" /> Permission Audit Log ({audits.length})
            </button>
          </>
        )}
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-slate-400 text-sm">
          Loading workforce and authorization records...
        </div>
      ) : activeTab === 'DIRECTORY' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {employees.length === 0 ? (
            <div className="col-span-full py-12 text-center text-slate-500">
              No employee records found in your authorized scope.
            </div>
          ) : (
            employees.map((emp: any) => (
              <div
                key={emp.id}
                className="p-5 rounded-2xl bg-slate-900 border border-slate-800 hover:border-slate-700 transition shadow-sm space-y-3"
              >
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-xs font-mono text-sky-400 font-semibold">
                      {emp.employeeCode}
                    </span>
                    <h3 className="text-base font-bold text-white mt-0.5">{emp.name}</h3>
                    <div className="text-xs text-slate-400">{emp.designation}</div>
                  </div>
                  <Badge variant={emp.user?.role === 'SUPER_ADMIN' ? 'purple' : 'info'}>
                    {emp.user?.role || 'UNLINKED'}
                  </Badge>
                </div>

                <div className="space-y-1.5 text-xs text-slate-300 pt-2 border-t border-slate-800/80">
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 text-slate-500" />
                    <span className="truncate">{emp.email}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 text-slate-500" />
                    <span>{emp.phone}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Briefcase className="w-3.5 h-3.5 text-slate-500" />
                    <span>Department: {emp.department?.name || 'Operations'}</span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800/60 flex justify-between items-center text-xs text-slate-400">
                  <span>Joined: {formatDate(emp.joiningDate)}</span>
                  <span className="text-emerald-400 font-medium">{emp.status || 'ACTIVE'}</span>
                </div>
              </div>
            ))
          )}
        </div>
      ) : activeTab === 'USERS' ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950/70 text-slate-400 uppercase border-b border-slate-800">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Scope</th>
                <th className="px-4 py-3">MFA</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Last Login</th>
                {isSuperAdmin && <th className="px-4 py-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {systemUsers.map((u) => {
                const isLocked = u.lockedUntil && new Date(u.lockedUntil) > new Date();
                return (
                  <tr key={u.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{u.fullName}</div>
                      <div className="text-slate-400">{u.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={u.role === 'SUPER_ADMIN' ? 'purple' : 'info'}>{u.role}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-300 font-mono">
                      {u.facilityCode || 'GLOBAL'} {u.businessUnit ? `• ${u.businessUnit}` : ''}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={u.mfaEnabled ? 'success' : 'default'}>
                        {u.mfaEnabled ? 'TOTP ON' : 'OFF'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      {isLocked ? (
                        <Badge variant="danger">LOCKED</Badge>
                      ) : u.isActive ? (
                        <Badge variant="success">ACTIVE</Badge>
                      ) : (
                        <Badge variant="warning">DISABLED</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'Never'}
                    </td>
                    {isSuperAdmin && (
                      <td className="px-4 py-3 text-right space-x-2">
                        <button
                          onClick={() => {
                            setRoleModalUser(u);
                            setRoleUpdateForm({
                              role: u.role,
                              facilityCode: u.facilityCode || '',
                              businessUnit: u.businessUnit || '',
                              reason: '',
                            });
                          }}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-sky-400 font-medium"
                        >
                          Role / Scope
                        </button>
                        {isLocked && (
                          <button
                            onClick={() => handleToggleUserStatus(u, 'UNLOCK')}
                            className="px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 font-medium inline-flex items-center gap-1"
                          >
                            <Unlock className="w-3 h-3" /> Unlock
                          </button>
                        )}
                        {u.id !== user?.id && (
                          <button
                            onClick={() => handleToggleUserStatus(u, 'TOGGLE')}
                            className="px-2.5 py-1 rounded bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 font-medium inline-flex items-center gap-1"
                          >
                            <Lock className="w-3 h-3" /> {u.isActive ? 'Disable' : 'Enable'}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : activeTab === 'INVITATIONS' ? (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
          {invitations.length === 0 ? (
            <div className="p-10 text-center text-slate-500 text-sm">
              No invitations issued yet. Use &ldquo;Invite User&rdquo; to onboard personnel securely.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 uppercase border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">Invitee</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Department / Scope</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Expires</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {invitations.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{inv.fullName}</div>
                      <div className="text-slate-400">{inv.email}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant="info">{inv.role}</Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-300">
                      {inv.department?.name || 'General'}{' '}
                      {inv.facilityCode ? `(${inv.facilityCode})` : ''}
                    </td>
                    <td className="px-4 py-3">
                      <Badge
                        variant={
                          inv.status === 'ACCEPTED'
                            ? 'success'
                            : inv.status === 'PENDING'
                            ? 'info'
                            : 'warning'
                        }
                      >
                        {inv.status}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-slate-400">{formatDateTime(inv.expiresAt)}</td>
                    <td className="px-4 py-3 text-right">
                      {inv.status === 'PENDING' && (
                        <button
                          onClick={() => handleRevokeInvitation(inv.id, inv.email)}
                          className="px-2.5 py-1 rounded bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 font-medium"
                        >
                          Revoke
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-x-auto">
          {audits.length === 0 ? (
            <div className="p-10 text-center text-slate-500 text-sm">
              No permission audit records logged yet.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 uppercase border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Target</th>
                  <th className="px-4 py-3">Role Transition</th>
                  <th className="px-4 py-3">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {audits.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-800/30">
                    <td className="px-4 py-3 text-slate-400 whitespace-nowrap">
                      {formatDateTime(a.createdAt)}
                    </td>
                    <td className="px-4 py-3 font-mono text-sky-400">{a.action}</td>
                    <td className="px-4 py-3 text-slate-300">{a.actorEmail}</td>
                    <td className="px-4 py-3 text-white font-medium">{a.targetEmail}</td>
                    <td className="px-4 py-3 text-slate-300">
                      {a.previousRole ? `${a.previousRole} → ` : ''}
                      {a.newRole || '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-400">{a.reason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Add Employee Modal */}
      <Modal
        isOpen={isEmpModalOpen}
        onClose={() => setIsEmpModalOpen(false)}
        title="Add Employee Directory Profile"
        subtitle="Create workforce HR record within your department scope"
      >
        <form onSubmit={handleCreateEmployee} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={empForm.name}
              onChange={(e) => setEmpForm({ ...empForm, name: e.target.value })}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Work Email *</label>
              <input
                type="email"
                required
                value={empForm.email}
                onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Phone *</label>
              <input
                type="text"
                required
                value={empForm.phone}
                onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Department</label>
              <select
                value={empForm.departmentId}
                onChange={(e) => setEmpForm({ ...empForm, departmentId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
              >
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Designation *</label>
              <input
                type="text"
                required
                value={empForm.designation}
                onChange={(e) => setEmpForm({ ...empForm, designation: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setIsEmpModalOpen(false)}
              className="px-4 py-2 bg-slate-800 text-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-sky-500 text-slate-950 rounded-lg text-sm font-semibold"
            >
              Save Employee
            </button>
          </div>
        </form>
      </Modal>

      {/* Issue Invitation Modal */}
      <Modal
        isOpen={isInviteModalOpen}
        onClose={() => setIsInviteModalOpen(false)}
        title="Issue Role-Scoped User Invitation"
        subtitle="Generates a single-use cryptographic onboarding token expiring in 48 hours"
      >
        <form onSubmit={handleIssueInvitation} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={inviteForm.fullName}
                onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Work Email *</label>
              <input
                type="email"
                required
                value={inviteForm.email}
                onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Assigned Role *</label>
              <select
                value={inviteForm.role}
                onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value as Role })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
              >
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Department</label>
              <select
                value={inviteForm.departmentId}
                onChange={(e) => setInviteForm({ ...inviteForm, departmentId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
              >
                <option value="">Unassigned</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Designation</label>
              <input
                type="text"
                value={inviteForm.designation}
                onChange={(e) => setInviteForm({ ...inviteForm, designation: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Facility Scope</label>
              <input
                type="text"
                value={inviteForm.facilityCode}
                onChange={(e) => setInviteForm({ ...inviteForm, facilityCode: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">Business Unit</label>
              <input
                type="text"
                value={inviteForm.businessUnit}
                onChange={(e) => setInviteForm({ ...inviteForm, businessUnit: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm font-mono"
              />
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setIsInviteModalOpen(false)}
              className="px-4 py-2 bg-slate-800 text-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-emerald-500 text-slate-950 rounded-lg text-sm font-semibold"
            >
              Generate Invitation
            </button>
          </div>
        </form>
      </Modal>

      {/* Update Role & Organizational Scope Modal */}
      <Modal
        isOpen={!!roleModalUser}
        onClose={() => setRoleModalUser(null)}
        title={`Modify Role & Scope — ${roleModalUser?.fullName || ''}`}
        subtitle="Changes are recorded in PermissionAuditLog and revoke active user sessions"
      >
        <form onSubmit={handleUpdateRole} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">System Role *</label>
            <select
              value={roleUpdateForm.role}
              onChange={(e) =>
                setRoleUpdateForm({ ...roleUpdateForm, role: e.target.value as Role })
              }
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">
                Facility Code (Empty = Global)
              </label>
              <input
                type="text"
                value={roleUpdateForm.facilityCode}
                onChange={(e) =>
                  setRoleUpdateForm({ ...roleUpdateForm, facilityCode: e.target.value })
                }
                placeholder="e.g. PLANT-01"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-400 mb-1">
                Business Unit (Empty = Global)
              </label>
              <input
                type="text"
                value={roleUpdateForm.businessUnit}
                onChange={(e) =>
                  setRoleUpdateForm({ ...roleUpdateForm, businessUnit: e.target.value })
                }
                placeholder="e.g. AEROSPACE"
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-400 mb-1">
              Audit Justification / Reason *
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={roleUpdateForm.reason}
              onChange={(e) => setRoleUpdateForm({ ...roleUpdateForm, reason: e.target.value })}
              placeholder="e.g. Promoted to Plant Finance Manager"
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
            />
          </div>
          <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setRoleModalUser(null)}
              className="px-4 py-2 bg-slate-800 text-slate-300 rounded-lg text-sm"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-sky-500 text-slate-950 rounded-lg text-sm font-semibold"
            >
              Apply Role &amp; Audit
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
