import { useCallback, useEffect, useState } from 'react';
import { Copy, ExternalLink, Globe, Loader2, Play, QrCode, ShieldAlert, Square } from 'lucide-react';
import type { ApiUrlResolver } from '../lib/api';
import { useI18n } from '../lib/i18n';

interface TunnelStatus {
  installed: boolean;
  binary_path: string;
  running: boolean;
  url: string;
  port: number;
  error: string;
  token_configured: boolean;
  install_url: string;
}

interface RemoteTunnelCardProps {
  getApi: ApiUrlResolver;
  onUseUrl: (url: string) => void;
  onShowQr: (url: string) => void;
}

export function RemoteTunnelCard({ getApi, onUseUrl, onShowQr }: RemoteTunnelCardProps) {
  const { L } = useI18n();
  const [tunnel, setTunnel] = useState<TunnelStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState<string>('');

  const load = useCallback(async () => {
    try {
      const r = await fetch(getApi('/api/system/tunnel/status'));
      if (r.ok) {
        setTunnel(await r.json());
      }
    } catch {
      /* offline */
    }
  }, [getApi]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleStart = async () => {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      const r = await fetch(getApi('/api/system/tunnel/start'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ port: 8000 }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setMsg(String(d?.detail || `HTTP ${r.status}`));
        return;
      }
      setTunnel(d);
      if (d?.url) {
        setMsg(L('Tunnel HTTPS attivo! Scansiona il QR dal telefono.', 'HTTPS tunnel is live! Scan the QR from your phone.'));
      } else if (d?.error) {
        setMsg(String(d.error));
      }
    } catch (e: any) {
      setMsg(String(e?.message || e));
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      const r = await fetch(getApi('/api/system/tunnel/stop'), { method: 'POST' });
      if (r.ok) {
        setTunnel(await r.json());
        setMsg(L('Tunnel disattivato.', 'Tunnel stopped.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!tunnel?.url) return;
    try {
      await navigator.clipboard.writeText(tunnel.url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="space-y-3 p-4 rounded-3xl bg-white border border-[#ECE9E2] shadow-[0_1px_2px_rgba(16,16,16,0.04)] scroll-mt-6">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-800">
          <Globe className="h-4 w-4 text-blue-600" />
          <span>{L('Accesso fuori casa senza Tailscale (Cloudflare Quick Tunnel)', 'Remote access without Tailscale (Cloudflare Quick Tunnel)')}</span>
        </div>
        <span
          className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border ${
            tunnel?.running && tunnel.url
              ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30'
              : tunnel && !tunnel.installed
                ? 'bg-amber-500/10 text-amber-700 border-amber-500/30'
                : 'bg-zinc-100 text-zinc-600 border-zinc-200'
          }`}
        >
          {tunnel?.running && tunnel.url
            ? L('● Attivo', '● Active')
            : tunnel && !tunnel.installed
              ? L('cloudflared mancante', 'cloudflared missing')
              : L('○ Spento', '○ Off')}
        </span>
      </div>

      <p className="text-[11px] text-zinc-600 leading-relaxed">
        {L(
          'Crea un collegamento HTTPS temporaneo senza aprire porte sul router e senza VPN sul telefono. L’URL cambia al riavvio del PC (per un URL fisso è previsto Omniko Relay nella roadmap Pro).',
          'Creates a temporary HTTPS link without router port forwarding or a phone VPN. The URL changes when the PC restarts (a fixed URL via Omniko Relay is planned for Pro).',
        )}
      </p>

      {tunnel && !tunnel.installed && (
        <div className="flex items-center justify-between gap-2 flex-wrap rounded-2xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
          <span>
            {L(
              'Installa cloudflared sul PC per attivare il tunnel 1-click.',
              'Install cloudflared on your PC to enable the 1-click tunnel.',
            )}
          </span>
          <a
            href={tunnel.install_url}
            target="_blank"
            rel="noopener noreferrer"
            className="px-2.5 py-1 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-semibold flex items-center gap-1 shrink-0"
          >
            <span>{L('Scarica', 'Download')}</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      {tunnel && tunnel.installed && !tunnel.token_configured && !tunnel.running && (
        <div className="flex items-start gap-2 rounded-2xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-900">
          <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            {L(
              'Per sicurezza, imposta prima un Token API sul server (OMNILOCAL_API_TOKEN o config.json) prima di attivare un tunnel HTTPS pubblico.',
              'For safety, configure an API Token on your server (OMNILOCAL_API_TOKEN or config.json) before enabling a public HTTPS tunnel.',
            )}
          </span>
        </div>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        {tunnel?.running ? (
          <button
            type="button"
            onClick={() => void handleStop()}
            disabled={busy}
            className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Square className="h-3.5 w-3.5" />}
            <span>{L('Ferma tunnel', 'Stop tunnel')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleStart()}
            disabled={busy || (tunnel !== null && (!tunnel.installed || !tunnel.token_configured))}
            className="px-3.5 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            <span>{L('Attiva tunnel HTTPS', 'Start HTTPS tunnel')}</span>
          </button>
        )}

        {tunnel?.url && (
          <>
            <button
              type="button"
              onClick={() => onUseUrl(tunnel.url)}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
            >
              {L('Usa questo URL', 'Use this URL')}
            </button>
            <button
              type="button"
              onClick={() => onShowQr(tunnel.url)}
              className="px-3 py-2 rounded-xl bg-[#F3F1EA] hover:bg-[#ECE9E2] border border-[#E3E0D6] text-zinc-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="h-3.5 w-3.5 text-blue-700" />
              <span>{L('Mostra QR', 'Show QR')}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="px-3 py-2 rounded-xl bg-[#F3F1EA] hover:bg-[#ECE9E2] border border-[#E3E0D6] text-zinc-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{copied ? L('Copiato', 'Copied') : L('Copia', 'Copy')}</span>
            </button>
          </>
        )}
      </div>

      {tunnel?.url && (
        <div className="rounded-xl bg-[#FBFAF7] border border-[#ECE9E2] px-3 py-2 font-mono text-[11px] text-zinc-800 break-all">
          {tunnel.url}
        </div>
      )}

      {(msg || tunnel?.error) && (
        <p className="text-[11px] text-zinc-600">{msg || tunnel?.error}</p>
      )}
    </div>
  );
}
