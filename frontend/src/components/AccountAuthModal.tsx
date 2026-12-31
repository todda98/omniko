import { useEffect, useState } from 'react';
import { Check, Eye, EyeOff, KeyRound, Lock, LogOut, ShieldCheck, UserPlus, Users, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { clearSessionToken, setSessionToken } from '../lib/token';
import { setDisplayName } from '../lib/theme';

export interface LocalAccountUser {
  id: string;
  display_name: string;
  role: string;
  has_pin: boolean;
  avatar_color: string;
  created_at: string;
}

interface AccountAuthModalProps {
  open: boolean;
  mandatory?: boolean;
  getApi: (path: string) => string;
  currentUser: LocalAccountUser | null;
  onAuthenticated: (user: LocalAccountUser) => void;
  onLoggedOut: () => void;
  onClose: () => void;
}

const AVATAR_COLORS = ['#10b981', '#0ea5e9', '#6366f1', '#f59e0b', '#ec4899', '#14b8a6'];

export function AccountAuthModal({
  open,
  mandatory = false,
  getApi,
  currentUser,
  onAuthenticated,
  onLoggedOut,
  onClose,
}: AccountAuthModalProps) {
  const { L } = useI18n();
  const [tab, setTab] = useState<'login' | 'register' | 'security'>('login');
  const [users, setUsers] = useState<LocalAccountUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<LocalAccountUser | null>(null);
  const [loginPassword, setLoginPassword] = useState('');
  const [showPass, setShowPass] = useState(false);

  // Register form
  const [regName, setRegName] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regColor, setRegColor] = useState(AVATAR_COLORS[1]);

  // Security / update current user form
  const [editName, setEditName] = useState('');
  const [curPin, setCurPin] = useState('');
  const [newPin, setNewPin] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadUsers = async () => {
    try {
      const res = await fetch(getApi('/api/auth/status'));
      if (res.ok) {
        const d = await res.json();
        setUsers(Array.isArray(d.users) ? d.users : []);
      }
    } catch {
      /* offline */
    }
  };

  useEffect(() => {
    if (!open) return;
    setError('');
    setNotice('');
    setLoginPassword('');
    setSelectedUser(null);
    setEditName(currentUser?.display_name || '');
    setCurPin('');
    setNewPin('');
    setTab(mandatory ? 'login' : 'login');
    void loadUsers();
  }, [open, mandatory, currentUser?.id]);

  if (!open) return null;

  const completeLogin = (user: LocalAccountUser, token: string) => {
    setSessionToken(token);
    try {
      localStorage.setItem('omnilocal_active_user_id', user.id);
    } catch {
      /* ignore */
    }
    setDisplayName(user.display_name);
    onAuthenticated(user);
    onClose();
  };

  const handleSelectProfile = async (user: LocalAccountUser) => {
    setError('');
    setNotice('');
    if (user.has_pin) {
      setSelectedUser(user);
      setLoginPassword('');
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(getApi('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user.id, password: '' }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || d.detail || `HTTP ${res.status}`);
      completeLogin(d.user, d.session_token);
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordLogin = async () => {
    if (!selectedUser) return;
    setBusy(true);
    setError('');
    try {
      const res = await fetch(getApi('/api/auth/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: selectedUser.id, password: loginPassword }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || d.detail || L('Password non valida.', 'Invalid password.'));
      completeLogin(d.user, d.session_token);
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async () => {
    const cleanName = regName.trim();
    if (!cleanName) {
      setError(L('Inserisci un nome utente.', 'Please enter a display name.'));
      return;
    }
    if (regPassword.trim() && regPassword.trim().length < 4) {
      setError(L('La password/PIN deve avere almeno 4 caratteri.', 'Password/PIN must be at least 4 characters.'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await fetch(getApi('/api/auth/register'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: cleanName,
          password: regPassword.trim(),
          avatar_color: regColor,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.detail || d.error || `HTTP ${res.status}`);
      setRegName('');
      setRegPassword('');
      completeLogin(d.user, d.session_token);
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSecurity = async () => {
    if (!currentUser) return;
    if (newPin.trim() && newPin.trim().length < 4) {
      setError(L('La nuova password deve avere almeno 4 caratteri.', 'New password must be at least 4 characters.'));
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const payload: Record<string, string> = {};
      if (editName.trim() && editName.trim() !== currentUser.display_name) {
        payload.display_name = editName.trim();
      }
      if (newPin !== '') {
        payload.pin = newPin.trim();
        if (curPin) payload.current_pin = curPin;
      }
      const res = await fetch(getApi(`/api/users/${currentUser.id}`), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.detail || d.error || `HTTP ${res.status}`);
      setDisplayName(d.user.display_name);
      onAuthenticated(d.user);
      setCurPin('');
      setNewPin('');
      setNotice(L('Profilo e password aggiornati in locale.', 'Local profile & password updated.'));
      void loadUsers();
    } catch (e: any) {
      setError(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const handleLockSession = () => {
    clearSessionToken();
    onLoggedOut();
  };

  return (
    <div className="fixed inset-0 z-[120] bg-black/65 backdrop-blur-md flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-[#ECE9E2] bg-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#ECE9E2] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-[var(--ol-accent)]">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-zinc-900">
                {L('Account Locali Omniko', 'Omniko Local Accounts')}
              </h2>
              <p className="text-[11px] text-zinc-500">
                {L('100% salvati sul tuo PC · chat e dati isolati per utente', '100% stored locally · chats & data isolated per user')}
              </p>
            </div>
          </div>
          {!mandatory && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-900 hover:bg-[#F3F1EA] cursor-pointer"
              aria-label={L('Chiudi', 'Close')}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Tabs */}
        <div className="px-5 pt-3 flex gap-1.5">
          <button
            type="button"
            onClick={() => { setTab('login'); setError(''); setNotice(''); }}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              tab === 'login' ? 'ol-btn-primary' : 'bg-[#FBFAF7] border border-[#ECE9E2] text-zinc-700 hover:bg-[#F3F1EA]'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            {L('Accedi / Cambia', 'Sign In / Switch')}
          </button>
          <button
            type="button"
            onClick={() => { setTab('register'); setError(''); setNotice(''); }}
            className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
              tab === 'register' ? 'ol-btn-primary' : 'bg-[#FBFAF7] border border-[#ECE9E2] text-zinc-700 hover:bg-[#F3F1EA]'
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" />
            {L('Nuovo Account', 'New Account')}
          </button>
          {currentUser && !mandatory && (
            <button
              type="button"
              onClick={() => { setTab('security'); setError(''); setNotice(''); }}
              className={`py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                tab === 'security' ? 'ol-btn-primary' : 'bg-[#FBFAF7] border border-[#ECE9E2] text-zinc-700 hover:bg-[#F3F1EA]'
              }`}
              title={L('Password e profilo', 'Password & profile')}
            >
              <KeyRound className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-700 flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* TAB 1: SIGN IN / SWITCH */}
          {tab === 'login' && (
            <div className="space-y-3">
              {selectedUser ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-3 p-3 rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2]">
                    <span
                      className="h-9 w-9 rounded-full flex items-center justify-center text-white font-bold text-sm shrink-0"
                      style={{ backgroundColor: selectedUser.avatar_color }}
                    >
                      {selectedUser.display_name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-zinc-900 truncate">{selectedUser.display_name}</div>
                      <div className="text-[11px] text-zinc-500">{L('Inserisci la tua password o PIN locale', 'Enter your local password or PIN')}</div>
                    </div>
                  </div>
                  <div className="relative">
                    <input
                      type={showPass ? 'text' : 'password'}
                      value={loginPassword}
                      onChange={e => setLoginPassword(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && void handlePasswordLogin()}
                      placeholder={L('Password o PIN', 'Password or PIN')}
                      autoFocus
                      className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2.5 pr-9 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass(s => !s)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedUser(null)}
                      className="px-3.5 py-2 rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] text-xs font-medium text-zinc-700 cursor-pointer"
                    >
                      {L('Indietro', 'Back')}
                    </button>
                    <button
                      type="button"
                      disabled={busy || !loginPassword}
                      onClick={() => void handlePasswordLogin()}
                      className="flex-1 py-2 rounded-xl ol-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {busy ? L('Verifica...', 'Signing in...') : L('Accedi', 'Sign In')}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                    {users.map(u => {
                      const isCurrent = currentUser?.id === u.id && !mandatory;
                      return (
                        <button
                          key={u.id}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSelectProfile(u)}
                          className={`w-full flex items-center gap-3 p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                            isCurrent
                              ? 'border-[var(--ol-accent)] bg-emerald-500/5'
                              : 'border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA]'
                          }`}
                        >
                          <span
                            className="h-9 w-9 rounded-full flex items-center justify-center text-white font-bold text-sm shrink-0"
                            style={{ backgroundColor: u.avatar_color }}
                          >
                            {u.display_name.slice(0, 1).toUpperCase()}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-zinc-900 truncate flex items-center gap-1.5">
                              <span>{u.display_name}</span>
                              {u.role === 'owner' && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-zinc-200/70 text-zinc-700 font-semibold uppercase">
                                  Owner
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              {u.has_pin
                                ? L('Protetto da password locale', 'Protected by local password')
                                : L('Accesso rapido (nessuna password)', 'Quick access (no password)')}
                            </div>
                          </div>
                          {u.has_pin && <Lock className="h-3.5 w-3.5 text-zinc-400 shrink-0" />}
                          {isCurrent && (
                            <span className="text-[10px] font-semibold text-emerald-700 shrink-0">
                              {L('Attivo', 'Active')}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {currentUser && !mandatory && (
                    <div className="pt-2 border-t border-[#ECE9E2] flex items-center justify-between gap-2">
                      <span className="text-[11px] text-zinc-500">
                        {L('Blocca questa sessione locale', 'Lock this local session')}
                      </span>
                      <button
                        type="button"
                        onClick={handleLockSession}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#ECE9E2] bg-[#FBFAF7] hover:bg-[#F3F1EA] text-xs font-medium text-zinc-700 cursor-pointer"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        {L('Esci / Blocca', 'Sign Out / Lock')}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 2: REGISTER NEW LOCAL ACCOUNT */}
          {tab === 'register' && (
            <div className="space-y-3">
              <p className="text-[11px] text-zinc-600">
                {L(
                  'Crea un profilo locale separato su questo server Omniko: avrà cronologia chat e spazio privato separati dagli altri utenti.',
                  'Create a separate local profile on this Omniko server with isolated chat history and private space.',
                )}
              </p>
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-zinc-700">{L('Nome utente', 'Display name')}</span>
                <input
                  type="text"
                  value={regName}
                  onChange={e => setRegName(e.target.value)}
                  placeholder={L('es. Giulia, Marco...', 'e.g. Alex, Sara...')}
                  className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-zinc-700">
                  {L('Password o PIN locale (consigliata, min. 4 caratteri)', 'Local password or PIN (recommended, min. 4 chars)')}
                </span>
                <input
                  type="password"
                  value={regPassword}
                  onChange={e => setRegPassword(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && void handleRegister()}
                  placeholder={L('Lascia vuoto per accesso rapido senza password', 'Leave empty for quick passwordless access')}
                  className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
                />
              </label>
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-zinc-700 block">{L('Colore avatar', 'Avatar color')}</span>
                <div className="flex gap-2">
                  {AVATAR_COLORS.map(c => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setRegColor(c)}
                      className={`h-7 w-7 rounded-full cursor-pointer transition-transform ${
                        regColor === c ? 'ring-2 ring-offset-2 ring-[var(--ol-accent)] scale-110' : 'opacity-75 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c }}
                      aria-label={c}
                    />
                  ))}
                </div>
              </div>
              <button
                type="button"
                disabled={busy || !regName.trim()}
                onClick={() => void handleRegister()}
                className="w-full py-2.5 rounded-xl ol-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busy ? L('Creazione...', 'Creating...') : L('Crea Account & Accedi', 'Create Account & Sign In')}
              </button>
            </div>
          )}

          {/* TAB 3: CURRENT PROFILE PASSWORD & NAME */}
          {tab === 'security' && currentUser && (
            <div className="space-y-3">
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-zinc-700">{L('Nome visualizzato', 'Display name')}</span>
                <input
                  type="text"
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
                />
              </label>
              {currentUser.has_pin && (
                <label className="block space-y-1 text-xs">
                  <span className="font-medium text-zinc-700">{L('Password attuale', 'Current password')}</span>
                  <input
                    type="password"
                    value={curPin}
                    onChange={e => setCurPin(e.target.value)}
                    placeholder="••••"
                    className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
                  />
                </label>
              )}
              <label className="block space-y-1 text-xs">
                <span className="font-medium text-zinc-700">
                  {currentUser.has_pin
                    ? L('Nuova password/PIN (min. 4 caratteri)', 'New password/PIN (min. 4 chars)')
                    : L('Imposta password/PIN locale (min. 4 caratteri)', 'Set local password/PIN (min. 4 chars)')}
                </span>
                <input
                  type="password"
                  value={newPin}
                  onChange={e => setNewPin(e.target.value)}
                  placeholder="••••"
                  className="w-full rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 text-xs text-zinc-900 outline-none focus:border-[var(--ol-accent)]"
                />
              </label>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveSecurity()}
                className="w-full py-2.5 rounded-xl ol-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {busy ? L('Salvataggio...', 'Saving...') : L('Salva Profilo & Password', 'Save Profile & Password')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
