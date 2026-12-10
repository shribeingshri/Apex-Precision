import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { API_BASE, parseJsonSafe } from '../services/api';
import {
  Factory,
  ArrowRight,
  Lock,
  Mail,
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Server,
  ShieldCheck,
  Clock,
  User as UserIcon,
  Ticket,
  RotateCcw,
} from 'lucide-react';

type AuthMode = 'LOGIN' | 'INVITE' | 'RECOVERY' | 'BOOTSTRAP';

export const Login: React.FC = () => {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const inviteParam = searchParams.get('invite') || '';
  const resetParam = searchParams.get('reset') || '';

  const [mode, setMode] = useState<AuthMode>(
    inviteParam ? 'INVITE' : resetParam ? 'RECOVERY' : 'LOGIN'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [inviteToken, setInviteToken] = useState(inviteParam);
  const [resetToken, setResetToken] = useState(resetParam);
  const [setupToken, setSetupToken] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [recoveryStage, setRecoveryStage] = useState<'REQUEST' | 'RESET'>(
    resetParam ? 'RESET' : 'REQUEST'
  );
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [serverHealth, setServerHealth] = useState<'CHECKING' | 'ONLINE' | 'OFFLINE'>('CHECKING');
  const [isShowcaseMode, setIsShowcaseMode] = useState<boolean>(false);
  const [systemInitialized, setSystemInitialized] = useState<boolean>(true);

  const showcaseAccounts = [
    { role: 'Super Admin', email: 'admin@apexprecision.com', scope: 'Full ERP, RBAC & Settings' },
    { role: 'Project Manager', email: 'pm@apexprecision.com', scope: 'Projects, CNC & Dispatch' },
    { role: 'Finance Manager', email: 'finance@apexprecision.com', scope: 'GST Invoices & Payroll' },
    { role: 'Operations Staff', email: 'ops@apexprecision.com', scope: 'Batches & QC Metrology' },
    { role: 'Sales Manager', email: 'sales@apexprecision.com', scope: 'Leads, Clients & Retainers' },
    { role: 'Employee', email: 'employee@apexprecision.com', scope: 'Tasks & Expense Claims' },
  ];

  useEffect(() => {
    fetch(`${API_BASE}/api/health`)
      .then(async (res) => {
        const data = await parseJsonSafe(res).catch(() => null);
        if (!res.ok) {
          if (data?.error === 'SERVICE_MISCONFIGURED' && data?.message) {
            setError(data.message);
          }
          throw new Error('Offline');
        }
        setServerHealth(data?.status === 'ONLINE' ? 'ONLINE' : 'OFFLINE');
        if (data?.storageMode === 'EMBEDDED_SHOWCASE') {
          setIsShowcaseMode(true);
          setEmail((prev) => prev || 'admin@apexprecision.com');
          setPassword((prev) => prev || 'Apex@2026!');
        }
      })
      .catch(() => setServerHealth('OFFLINE'));

    fetch(`${API_BASE}/api/auth/bootstrap-status`)
      .then(async (res) => {
        if (!res.ok) return;
        const data = await parseJsonSafe(res);
        if (data && typeof data.initialized === 'boolean') {
          setSystemInitialized(data.initialized);
        }
      })
      .catch(() => {});
  }, []);

  const passwordChecks = {
    length: password.length >= 8,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    number: /[0-9]/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };
  const strengthScore = Object.values(passwordChecks).filter(Boolean).length;
  const strengthLabel =
    strengthScore <= 2 ? 'Weak' : strengthScore <= 4 ? 'Moderate' : 'Strong Enterprise';
  const strengthColor =
    strengthScore <= 2 ? 'bg-rose-500' : strengthScore <= 4 ? 'bg-amber-500' : 'bg-emerald-500';

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setError(null);
    setSuccessMsg(null);
    setMfaRequired(false);
    setMfaCode('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (mode === 'INVITE' || mode === 'BOOTSTRAP' || (mode === 'RECOVERY' && recoveryStage === 'RESET')) {
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (strengthScore < 5) {
        setError('Password must satisfy all 5 enterprise complexity rules.');
        return;
      }
    }

    setIsLoading(true);
    try {
      if (mode === 'LOGIN') {
        const res = await fetch(`${API_BASE}/api/auth/login`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email,
            password,
            rememberMe,
            ...(mfaRequired && mfaCode ? { mfaCode } : {}),
          }),
        });

        const data = await parseJsonSafe(res);
        if (!res.ok) {
          if (data?.mfaRequired) {
            setMfaRequired(true);
          }
          throw new Error(data?.message || 'Authentication failed.');
        }

        login(data.token, data.user, data.refreshToken);
        navigate('/');
        return;
      }

      if (mode === 'INVITE') {
        const res = await fetch(`${API_BASE}/api/auth/accept-invitation`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: inviteToken.trim(),
            password,
            ...(phone.trim() ? { phone: phone.trim() } : {}),
          }),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          throw new Error(data?.message || 'Failed to accept invitation.');
        }
        login(data.token, data.user, data.refreshToken);
        navigate('/');
        return;
      }

      if (mode === 'BOOTSTRAP') {
        const res = await fetch(`${API_BASE}/api/auth/bootstrap-admin`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            setupToken: setupToken.trim(),
            fullName: fullName.trim(),
            email: email.trim(),
            password,
          }),
        });
        const data = await parseJsonSafe(res);
        if (!res.ok) {
          throw new Error(data?.message || 'Bootstrap provisioning failed.');
        }
        setSystemInitialized(true);
        login(data.token, data.user, data.refreshToken);
        navigate('/');
        return;
      }

      if (mode === 'RECOVERY') {
        if (recoveryStage === 'REQUEST') {
          const res = await fetch(`${API_BASE}/api/auth/forgot-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: email.trim() }),
          });
          const data = await parseJsonSafe(res);
          if (!res.ok) {
            throw new Error(data?.message || 'Unable to request password recovery.');
          }
          setSuccessMsg(data.message);
          setRecoveryStage('RESET');
        } else {
          const res = await fetch(`${API_BASE}/api/auth/reset-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token: resetToken.trim(),
              newPassword: password,
            }),
          });
          const data = await parseJsonSafe(res);
          if (!res.ok) {
            throw new Error(data?.message || 'Unable to reset password.');
          }
          setSuccessMsg(data.message);
          setPassword('');
          setConfirmPassword('');
          setMode('LOGIN');
        }
      }
    } catch (err: any) {
      setError(err.message || 'Request could not be completed.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 lg:p-8">
      <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Panel: Enterprise Security Architecture */}
        <div className="lg:col-span-6 bg-slate-900/80 border border-slate-800 rounded-3xl p-8 flex flex-col justify-between shadow-2xl">
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
                  <Factory className="w-6 h-6" />
                </div>
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-white">APEX PRECISION ERP</h1>
                  <p className="text-xs text-slate-400">Enterprise Manufacturing &amp; Finance Suite</p>
                </div>
              </div>

              <div
                className={`px-3 py-1 rounded-full border text-[11px] font-semibold flex items-center gap-1.5 ${
                  serverHealth === 'ONLINE'
                    ? 'bg-emerald-950/70 border-emerald-700/60 text-emerald-400'
                    : serverHealth === 'OFFLINE'
                    ? 'bg-rose-950/70 border-rose-700/60 text-rose-400'
                    : 'bg-slate-800 border-slate-700 text-slate-400'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    serverHealth === 'ONLINE' ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                  }`}
                />
                Backend {serverHealth}
              </div>
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-bold text-white leading-snug">
                Unified Plant Operations, Quality Control &amp; Financial Ledger
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                Access is governed by Rotating Refresh Sessions, Role-Based Access Control (RBAC), Administrator Invitations, and Optional TOTP Multi-Factor Authentication.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-sky-400">
                  <Server className="w-4 h-4" /> Rotating Session Tokens
                </div>
                <p className="text-[11px] text-slate-400">
                  Short-lived access JWTs paired with HttpOnly rotating refresh tokens and replay revocation.
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                  <ShieldCheck className="w-4 h-4" /> Optional TOTP MFA
                </div>
                <p className="text-[11px] text-slate-400">
                  RFC 6238 authenticator verification with AES-256-GCM encrypted secrets and recovery codes.
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-purple-400">
                  <KeyRound className="w-4 h-4" /> Invitation-Only Onboarding
                </div>
                <p className="text-[11px] text-slate-400">
                  Public registration is disabled; personnel onboard strictly via administrator-issued invitations.
                </p>
              </div>
              <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800/80 space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-amber-400">
                  <Clock className="w-4 h-4" /> Permission Audit Ledger
                </div>
                <p className="text-[11px] text-slate-400">
                  Every login, lockout, invitation, and role/scope modification is recorded in PostgreSQL.
                </p>
              </div>
            </div>
          </div>

          <div className="pt-6 mt-6 border-t border-slate-800 flex items-center justify-between text-xs text-slate-500">
            <span>Facility: Plant #1 &bull; Faridabad Industrial Zone</span>
            <span className="font-mono">Security Hardened</span>
          </div>
        </div>

        {/* Right Panel: Authentication & Invitation Onboarding */}
        <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col justify-between">
          <div>
            {/* Mode Switcher */}
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-950 border border-slate-800 rounded-xl mb-6">
              <button
                type="button"
                onClick={() => switchMode('LOGIN')}
                className={`py-2 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                  mode === 'LOGIN'
                    ? 'bg-sky-500 text-slate-950 shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Lock className="w-3.5 h-3.5" /> Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('INVITE')}
                className={`py-2 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                  mode === 'INVITE'
                    ? 'bg-sky-500 text-slate-950 shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Ticket className="w-3.5 h-3.5" /> Accept Invite
              </button>
              <button
                type="button"
                onClick={() => switchMode('RECOVERY')}
                className={`py-2 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 ${
                  mode === 'RECOVERY'
                    ? 'bg-sky-500 text-slate-950 shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" /> Recovery
              </button>
            </div>

            {!systemInitialized && mode !== 'BOOTSTRAP' && (
              <div className="mb-4 p-3.5 rounded-xl bg-amber-950/50 border border-amber-700/70 flex items-center justify-between gap-3 text-amber-200 text-xs">
                <span>No administrator account initialized yet.</span>
                <button
                  type="button"
                  onClick={() => switchMode('BOOTSTRAP')}
                  className="px-3 py-1.5 bg-amber-500 text-slate-950 font-semibold rounded-lg hover:bg-amber-400 transition"
                >
                  Bootstrap Admin
                </button>
              </div>
            )}

            {error && (
              <div className="mb-4 p-3.5 rounded-xl bg-rose-950/60 border border-rose-800/80 flex items-start gap-2.5 text-rose-300 text-xs">
                <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-400 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div className="mb-4 p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-800/80 flex items-start gap-2.5 text-emerald-300 text-xs">
                <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-400 mt-0.5" />
                <span>{successMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'BOOTSTRAP' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Server Bootstrap Setup Token *
                    </label>
                    <input
                      type="password"
                      required
                      value={setupToken}
                      onChange={(e) => setSetupToken(e.target.value)}
                      className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 text-sm font-mono"
                      placeholder="Enter BOOTSTRAP_SETUP_TOKEN"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Administrator Full Name *
                    </label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                      <input
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 text-sm"
                        placeholder="System Administrator"
                      />
                    </div>
                  </div>
                </>
              )}

              {mode === 'INVITE' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Invitation Token *
                    </label>
                    <input
                      type="text"
                      required
                      value={inviteToken}
                      onChange={(e) => setInviteToken(e.target.value)}
                      className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 text-sm font-mono"
                      placeholder="Paste administrator-issued invitation token"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Work Phone (Optional)
                    </label>
                    <input
                      type="text"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 text-sm"
                      placeholder="+91 98200 00000"
                    />
                  </div>
                </>
              )}

              {(mode === 'LOGIN' || mode === 'BOOTSTRAP' || (mode === 'RECOVERY' && recoveryStage === 'REQUEST')) && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    Work Email Address *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      required
                      autoComplete="username"
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 text-sm"
                      placeholder="name@company.com"
                    />
                  </div>
                </div>
              )}

              {mode === 'RECOVERY' && recoveryStage === 'RESET' && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    Password Reset Token *
                  </label>
                  <input
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 text-sm font-mono"
                    placeholder="Paste password reset token"
                  />
                </div>
              )}

              {(mode === 'LOGIN' || mode === 'INVITE' || mode === 'BOOTSTRAP' || (mode === 'RECOVERY' && recoveryStage === 'RESET')) && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    {mode === 'LOGIN' ? 'Password *' : 'New Strong Password *'}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      autoComplete={mode === 'LOGIN' ? 'current-password' : 'new-password'}
                      className="w-full pl-10 pr-11 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 text-sm"
                      placeholder="••••••••"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-2.5 text-slate-500 hover:text-slate-300"
                      title={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {mode === 'LOGIN' && mfaRequired && (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-sky-400 mb-1.5">
                    Authenticator / Backup Code *
                  </label>
                  <input
                    type="text"
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    autoComplete="one-time-code"
                    className="w-full px-4 py-2.5 bg-slate-950 border border-sky-500/70 rounded-xl text-white placeholder-slate-600 focus:outline-none focus:border-sky-400 text-sm font-mono tracking-widest"
                    placeholder="6-digit code or XXXX-XXXX"
                  />
                </div>
              )}

              {(mode === 'INVITE' || mode === 'BOOTSTRAP' || (mode === 'RECOVERY' && recoveryStage === 'RESET')) && (
                <>
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                      Confirm Password *
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      autoComplete="new-password"
                      className="w-full px-4 py-2.5 bg-slate-950 border border-slate-800 rounded-xl text-white placeholder-slate-600 focus:outline-none focus:border-sky-500 text-sm"
                      placeholder="Re-enter strong password"
                    />
                  </div>

                  <div className="p-3 bg-slate-950 border border-slate-800 rounded-xl space-y-2">
                    <div className="flex justify-between items-center text-xs">
                      <span className="text-slate-400">Password Complexity:</span>
                      <span className="font-semibold text-white">{strengthLabel}</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all duration-300 ${strengthColor}`}
                        style={{ width: `${(strengthScore / 5) * 100}%` }}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-400 pt-1">
                      <span className={passwordChecks.length ? 'text-emerald-400' : ''}>
                        {passwordChecks.length ? '✓' : '○'} 8+ characters
                      </span>
                      <span className={passwordChecks.upper ? 'text-emerald-400' : ''}>
                        {passwordChecks.upper ? '✓' : '○'} Uppercase (A-Z)
                      </span>
                      <span className={passwordChecks.lower ? 'text-emerald-400' : ''}>
                        {passwordChecks.lower ? '✓' : '○'} Lowercase (a-z)
                      </span>
                      <span className={passwordChecks.number ? 'text-emerald-400' : ''}>
                        {passwordChecks.number ? '✓' : '○'} Number (0-9)
                      </span>
                      <span className={passwordChecks.special ? 'text-emerald-400' : ''}>
                        {passwordChecks.special ? '✓' : '○'} Special (!@#$%)
                      </span>
                    </div>
                  </div>
                </>
              )}

              {mode === 'LOGIN' && (
                <div className="flex items-center justify-between text-xs">
                  <label className="flex items-center gap-2 text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-sky-500 focus:ring-0"
                    />
                    Extend refresh session (7 days)
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      switchMode('RECOVERY');
                      setRecoveryStage('REQUEST');
                    }}
                    className="text-sky-400 hover:text-sky-300 font-medium"
                  >
                    Forgot password?
                  </button>
                </div>
              )}

              {mode === 'RECOVERY' && (
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <button
                    type="button"
                    onClick={() =>
                      setRecoveryStage(recoveryStage === 'REQUEST' ? 'RESET' : 'REQUEST')
                    }
                    className="text-sky-400 hover:text-sky-300 font-medium"
                  >
                    {recoveryStage === 'REQUEST'
                      ? 'Already have a reset token?'
                      : 'Need to request a reset token?'}
                  </button>
                </div>
              )}

              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-2.5 px-4 bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold rounded-xl text-sm transition flex items-center justify-center gap-2 shadow-lg shadow-sky-500/20 disabled:opacity-50"
              >
                {isLoading
                  ? 'Processing Secure Request...'
                  : mode === 'LOGIN'
                  ? mfaRequired
                    ? 'Verify MFA & Enter ERP'
                    : 'Authenticate & Enter ERP'
                  : mode === 'INVITE'
                  ? 'Activate Invited Account'
                  : mode === 'BOOTSTRAP'
                  ? 'Initialize Super Administrator'
                  : recoveryStage === 'REQUEST'
                  ? 'Request Password Reset'
                  : 'Reset Account Password'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          {isShowcaseMode && mode === 'LOGIN' && (
            <div className="mt-6 pt-5 border-t border-slate-800">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-xs font-semibold text-sky-400">
                  Live Showcase Role Switcher (Embedded Store)
                </span>
                <span className="text-[11px] font-mono text-slate-400">Pass: Apex@2026!</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {showcaseAccounts.map((acc) => (
                  <button
                    key={acc.email}
                    type="button"
                    onClick={() => {
                      setEmail(acc.email);
                      setPassword('Apex@2026!');
                      setError(null);
                    }}
                    className={`p-2 rounded-xl border text-left transition ${
                      email === acc.email
                        ? 'border-sky-500/70 bg-sky-500/10 text-white'
                        : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="text-xs font-semibold truncate">{acc.role}</div>
                    <div className="text-[10px] text-slate-400 truncate">{acc.scope}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 pt-4 border-t border-slate-800 text-[11px] text-slate-500 flex items-center justify-between">
            <span>Authorized personnel only. All access attempts are logged.</span>
            <span>RBAC + MFA</span>
          </div>
        </div>
      </div>
    </div>
  );
};
