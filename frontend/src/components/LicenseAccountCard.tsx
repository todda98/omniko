import { useEffect, useState } from 'react';
import { Bug, CheckCircle2, ExternalLink, KeyRound, ShieldCheck, Sparkles, Trash2 } from 'lucide-react';
import type { ApiUrlResolver } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface LicenseStatus {
  mode: string;
  dev_unlock: boolean;
  has_license_key: boolean;
  license_valid: boolean;
  features: string[];
  tier: string;
}

export function LicenseAccountCard({ getApi }: { getApi: ApiUrlResolver }) {
  const { L } = useI18n();
  const [status, setStatus] = useState<LicenseStatus | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async () => {
    try {
      const r = await fetch(getApi('/api/licensing/status'));
      if (r.ok) setStatus(await r.json());
    } catch {
      /* offline */
    }
  };

  useEffect(() => {
    void load();
  }, [getApi]);

  const handleActivate = async () => {
    const k = keyInput.trim();
    if (!k || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(getApi('/api/licensing/activate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: k }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.detail || `HTTP ${r.status}`);
      setKeyInput('');
      setStatus(d.status || null);
      window.dispatchEvent(new Event('omnilocal:license-changed'));
      setMsg({ ok: true, text: L('Licenza Pro attivata e verificata offline! Ricarico i moduli...', 'Pro license activated & verified offline! Unlocking modules...') });
      window.setTimeout(() => window.location.reload(), 650);
    } catch (e: any) {
      setMsg({ ok: false, text: String(e?.message || e) });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch(getApi('/api/licensing/key'), { method: 'DELETE' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setStatus(d.status || null);
        setMsg({ ok: true, text: L('Chiave licenza rimossa.', 'License key removed.') });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-3xl bg-white border border-[#ECE9E2] p-4 space-y-3 shadow-[0_1px_2px_rgba(16,16,16,0.04)]">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800">
          <KeyRound className="h-4 w-4 text-[var(--ol-accent)]" />
          <span>{L('Account & Licenza Omniko Pro (Offline Ed25519)', 'Account & Omniko Pro License (Offline Ed25519)')}</span>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
            status?.license_valid || status?.dev_unlock
              ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30'
              : 'bg-zinc-100 text-zinc-600 border-zinc-200'
          }`}
        >
          {status?.license_valid
            ? `PRO (${status.tier})`
            : status?.dev_unlock
              ? L('DEV: tutto sbloccato', 'DEV: all unlocked')
              : 'FREE'}
        </span>
      </div>

      <p className="text-[11px] text-zinc-600 leading-relaxed">
        {L(
          'Attiva una chiave Pro firmata offline (formato OMNI1....). Nessun login obbligatorio e zero telemetria: la verifica avviene localmente tramite firma Ed25519.',
          'Activate an offline-signed Pro key (OMNI1.... format). No mandatory email account and zero telemetry: verified locally via Ed25519 signature.',
        )}
      </p>

      <div className="flex gap-2">
        <input
          type="text"
          value={keyInput}
          onChange={e => setKeyInput(e.target.value)}
          placeholder="OMNI1...."
          className="flex-1 min-w-0 bg-[#FBFAF7] border border-[#ECE9E2] rounded-xl px-3 py-2 text-xs font-mono text-zinc-900 placeholder-zinc-400 focus:outline-none focus:border-blue-600"
        />
        <button
          type="button"
          onClick={() => void handleActivate()}
          disabled={busy || !keyInput.trim()}
          className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-40 shrink-0"
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {L('Attiva', 'Activate')}
        </button>
        {status?.has_license_key && (
          <button
            type="button"
            onClick={() => void handleRemove()}
            disabled={busy}
            className="p-2 rounded-xl border border-[#ECE9E2] text-zinc-500 hover:text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
            title={L('Rimuovi licenza', 'Remove license')}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {msg && (
        <div
          className={`text-[11px] rounded-xl px-3 py-1.5 flex items-center gap-1.5 border ${
            msg.ok
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-red-50 text-red-700 border-red-200'
          }`}
        >
          {msg.ok && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
          <span>{msg.text}</span>
        </div>
      )}

      {!(status?.license_valid) && (
        <div className="flex items-center justify-between gap-2 flex-wrap rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2">
          <span className="text-[11px] text-zinc-600">
            {L(
              'Non hai ancora una chiave Pro Beta? Richiedila gratis via email sul sito.',
              'Need a free Pro Beta key? Request it by email on our website.',
            )}
          </span>
          <a
            href="https://omniko.space/#pro-beta"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-[11px] font-semibold flex items-center gap-1.5 shrink-0"
          >
            <Sparkles className="h-3 w-3" />
            <span>{L('Richiedi chiave Beta', 'Request Beta key')}</span>
            <ExternalLink className="h-3 w-3 opacity-75" />
          </a>
        </div>
      )}

      <div className="pt-2 border-t border-[#ECE9E2] flex items-center justify-between gap-2 flex-wrap">
        <span className="text-[11px] text-zinc-500">
          {L(
            'Beta tester? Segnala un bug o condividi feedback (nessun prompt o dato privato incluso).',
            'Beta tester? Report a bug or share feedback (no prompts or private data included).',
          )}
        </span>
        <button
          type="button"
          onClick={() => {
            const tierLabel = status?.license_valid ? `PRO (${status.tier})` : status?.dev_unlock ? 'DEV' : 'FREE';
            const title = encodeURIComponent(`[Beta Feedback] ${tierLabel} — `);
            const body = encodeURIComponent(
              [
                '### Environment (auto-filled, no private data)',
                `- Tier: \`${tierLabel}\``,
                `- Platform: \`${navigator.platform || 'unknown'}\``,
                `- Language: \`${navigator.language || 'en'}\``,
                '',
                '### What happened / Feedback',
                '<!-- Describe the bug, performance, or feature request here -->',
                '',
              ].join('\n'),
            );
            window.open(`https://github.com/todda98/omniko/issues/new?title=${title}&body=${body}`, '_blank', 'noopener,noreferrer');
          }}
          className="px-3 py-1.5 rounded-xl bg-[#FBFAF7] hover:bg-[#F3F1EA] border border-[#ECE9E2] text-xs font-semibold text-zinc-800 flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Bug className="h-3.5 w-3.5 text-amber-600" />
          <span>{L('Invia Feedback', 'Send Feedback')}</span>
          <ExternalLink className="h-3 w-3 text-zinc-400" />
        </button>
      </div>
    </div>
  );
}
