import React, { useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../utils/format';
import {
  Save,
  Building,
  ShieldCheck,
  DollarSign,
  KeyRound,
  Smartphone,
  Laptop,
  AlertCircle,
  CheckCircle2,
  Trash2,
} from 'lucide-react';

export const Settings: React.FC = () => {
  const { user, hasPermission, refreshUser, logout } = useAuth();
  const canViewCompanySettings = hasPermission('VIEW_SETTINGS');
  const canManageCompanySettings = hasPermission('MANAGE_SETTINGS');

  const [formData, setFormData] = useState({
    companyName: 'Apex Precision Engineering Ltd.',
    companyAddress: 'Plot 45-B, Sector 58 Industrial Area, Faridabad, Haryana - 121004',
    gstin: '06AAACA9981K1Z2',
    cin: 'U29253HR2015PLC055102',
    companyEmail: 'accounts@apexprecision.com',
    companyPhone: '+91 129 4589000',
    baseCurrency: 'INR (₹)',
    defaultTaxRate: 18,
    defaultPaymentTerms: 'Net 15 Days',
  });

  const [sessions, setSessions] = useState<any[]>([]);
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [mfaDisableForm, setMfaDisableForm] = useState({ password: '', code: '' });
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);

  const [banner, setBanner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchAll = async () => {
    try {
      const activeSessions = await apiRequest<any[]>('/api/auth/sessions');
      setSessions(activeSessions);

      if (canViewCompanySettings) {
        const data = await apiRequest<any>('/api/settings');
        if (data && data.companyName) {
          setFormData((prev) => ({ ...prev, ...data }));
        }
      }
    } catch (err: any) {
      setError(err.message || 'Unable to load settings.');
    }
  };

  useEffect(() => {
    fetchAll();
  }, [canViewCompanySettings]);

  const handleSaveCompany = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/api/settings', {
        method: 'POST',
        body: JSON.stringify(formData),
      });
      setBanner('System configuration updated.');
    } catch (err: any) {
      setError(err.message || 'Failed to update settings.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwdForm.currentPassword,
          newPassword: pwdForm.newPassword,
        }),
      });
      setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setBanner('Password updated and other sessions revoked.');
      fetchAll();
    } catch (err: any) {
      setError(err.message || 'Failed to change password.');
    }
  };

  const handleStartMfaSetup = async () => {
    setError(null);
    try {
      const res = await apiRequest<{ secret: string; otpauthUri: string }>('/api/auth/mfa/setup', {
        method: 'POST',
      });
      setMfaSetup(res);
    } catch (err: any) {
      setError(err.message || 'Failed to initialize MFA setup.');
    }
  };

  const handleEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<{ backupCodes: string[] }>('/api/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: mfaVerifyCode }),
      });
      setBackupCodes(res.backupCodes);
      setMfaSetup(null);
      setMfaVerifyCode('');
      setBanner('Multi-factor authentication enabled.');
      await refreshUser();
    } catch (err: any) {
      setError(err.message || 'Invalid MFA verification code.');
    }
  };

  const handleDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.confirm('Disable multi-factor authentication on your account?')) return;
    setError(null);
    try {
      await apiRequest('/api/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify(mfaDisableForm),
      });
      setMfaDisableForm({ password: '', code: '' });
      setBackupCodes(null);
      setBanner('Multi-factor authentication disabled.');
      await refreshUser();
    } catch (err: any) {
      setError(err.message || 'Failed to disable MFA.');
    }
  };

  const handleRevokeSession = async (sessionId: string, isCurrent: boolean) => {
    if (isCurrent) {
      await logout();
      return;
    }
    try {
      await apiRequest(`/api/auth/sessions/${sessionId}`, { method: 'DELETE' });
      setBanner('Session revoked.');
      fetchAll();
    } catch (err: any) {
      setError(err.message || 'Failed to revoke session.');
    }
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-white tracking-tight">
          Security, Sessions &amp; System Configuration
        </h1>
        <p className="text-sm text-slate-400 mt-0.5">
          Manage your password, TOTP multi-factor authentication, active device sessions, and corporate defaults
        </p>
      </div>

      {error && (
        <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {banner && (
        <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-800 text-emerald-200 text-xs flex items-center justify-between">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" /> {banner}
          </span>
          <button onClick={() => setBanner(null)} className="text-slate-400 hover:text-white">
            Dismiss
          </button>
        </div>
      )}

      {/* 1. Multi-Factor Authentication */}
      <div className="p-6 bg-slate-900 border border-slate-800 rounded-2xl space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-emerald-400" /> Multi-Factor Authentication (TOTP)
          </h2>
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
              user?.mfaEnabled
                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            {user?.mfaEnabled ? 'MFA Enabled' : 'MFA Not Enabled'}
          </span>
        </div>

        {backupCodes && (
          <div className="p-4 rounded-xl bg-amber-950/50 border border-amber-700/70 space-y-2">
            <div className="text-xs font-bold text-amber-300">
              Save Your One-Time Recovery Backup Codes Now
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-xs text-white">
              {backupCodes.map((c) => (
                <div key={c} className="p-2 rounded bg-slate-950 border border-slate-800 text-center">
                  {c}
                </div>
              ))}
            </div>
          </div>
        )}

        {!user?.mfaEnabled ? (
          !mfaSetup ? (
            <div className="flex items-center justify-between gap-4">
              <p className="text-xs text-slate-400">
                Protect your ERP account with an RFC 6238 authenticator app (Google Authenticator, Authy, 1Password).
              </p>
              <button
                type="button"
                onClick={handleStartMfaSetup}
                className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold rounded-xl text-xs whitespace-nowrap"
              >
                Configure MFA
              </button>
            </div>
          ) : (
            <form onSubmit={handleEnableMfa} className="space-y-3">
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-xs">
                <div className="text-slate-400">Authenticator Secret Key (Base32):</div>
                <div className="font-mono text-sky-400 font-semibold select-all">
                  {mfaSetup.secret}
                </div>
                <div className="text-[11px] text-slate-500 break-all">{mfaSetup.otpauthUri}</div>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="text"
                  required
                  value={mfaVerifyCode}
                  onChange={(e) => setMfaVerifyCode(e.target.value)}
                  placeholder="Enter 6-digit code from app"
                  className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm font-mono"
                />
                <button
                  type="submit"
                  className="px-4 py-2 bg-sky-500 text-slate-950 font-semibold rounded-lg text-xs"
                >
                  Verify &amp; Activate
                </button>
              </div>
            </form>
          )
        ) : (
          <form onSubmit={handleDisableMfa} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="password"
              required
              placeholder="Current password"
              value={mfaDisableForm.password}
              onChange={(e) => setMfaDisableForm({ ...mfaDisableForm, password: e.target.value })}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs"
            />
            <input
              type="text"
              required
              placeholder="6-digit TOTP or backup code"
              value={mfaDisableForm.code}
              onChange={(e) => setMfaDisableForm({ ...mfaDisableForm, code: e.target.value })}
              className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-xs font-mono"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-semibold rounded-lg text-xs"
            >
              Disable MFA
            </button>
          </form>
        )}
      </div>

      {/* 2. Password Rotation */}
      <form
        onSubmit={handleChangePassword}
        className="p-6 bg-slate-900 border border-slate-800 rounded-2xl space-y-4"
      >
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-sky-400" /> Rotate Account Password
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            type="password"
            required
            placeholder="Current password"
            value={pwdForm.currentPassword}
            onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
            className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
          />
          <input
            type="password"
            required
            placeholder="New strong password"
            value={pwdForm.newPassword}
            onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
            className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
          />
          <input
            type="password"
            required
            placeholder="Confirm new password"
            value={pwdForm.confirmPassword}
            onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
            className="px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="submit"
            className="px-4 py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold rounded-xl text-xs"
          >
            Update Password
          </button>
        </div>
      </form>

      {/* 3. Active Sessions */}
      <div className="p-6 bg-slate-900 border border-slate-800 rounded-2xl space-y-4">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Laptop className="w-4 h-4 text-purple-400" /> Active Authenticated Sessions ({sessions.length})
        </h2>
        <div className="divide-y divide-slate-800 text-xs">
          {sessions.map((s) => (
            <div key={s.id} className="py-3 flex items-center justify-between gap-4">
              <div>
                <div className="text-white font-medium flex items-center gap-2">
                  <span>{s.userAgent || 'API / Browser Client'}</span>
                  {s.isCurrent && (
                    <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-400 text-[10px] font-bold">
                      CURRENT
                    </span>
                  )}
                </div>
                <div className="text-slate-400 mt-0.5">
                  IP: {s.ipAddress || 'local'} &bull; Last active: {formatDateTime(s.lastUsedAt)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleRevokeSession(s.id, s.isCurrent)}
                className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 font-medium flex items-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" /> {s.isCurrent ? 'Sign Out' : 'Revoke'}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* 4. Corporate Identity & Financial Defaults (Permission-Gated) */}
      {canViewCompanySettings && (
        <form onSubmit={handleSaveCompany} className="space-y-6">
          <div className="p-6 bg-slate-900 border border-slate-800 rounded-2xl space-y-4">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Building className="w-4 h-4 text-sky-400" /> Manufacturing Company Identity
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Company Registered Name
                </label>
                <input
                  type="text"
                  required
                  disabled={!canManageCompanySettings}
                  value={formData.companyName}
                  onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm disabled:opacity-60"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Registered Factory / Office Address
                </label>
                <textarea
                  rows={2}
                  required
                  disabled={!canManageCompanySettings}
                  value={formData.companyAddress}
                  onChange={(e) => setFormData({ ...formData, companyAddress: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Corporate GSTIN
                </label>
                <input
                  type="text"
                  required
                  disabled={!canManageCompanySettings}
                  value={formData.gstin}
                  onChange={(e) => setFormData({ ...formData, gstin: e.target.value })}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm font-mono disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-400 mb-1">
                  Default GST Rate (%)
                </label>
                <input
                  type="number"
                  required
                  disabled={!canManageCompanySettings}
                  value={formData.defaultTaxRate}
                  onChange={(e) =>
                    setFormData({ ...formData, defaultTaxRate: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-white text-sm disabled:opacity-60"
                />
              </div>
            </div>

            {canManageCompanySettings && (
              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  className="px-5 py-2.5 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold rounded-xl text-sm transition flex items-center gap-2"
                >
                  <Save className="w-4 h-4" /> Save Configuration
                </button>
              </div>
            )}
          </div>
        </form>
      )}
    </div>
  );
};
