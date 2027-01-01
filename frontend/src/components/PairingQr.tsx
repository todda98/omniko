import React from 'react';
import QRCode from 'qrcode';
import { QrCode, ShieldAlert, X } from 'lucide-react';
import { getApiToken } from '../lib/token';
import { useI18n } from '../lib/i18n';

interface PairingQrProps {
  open: boolean;
  onClose: () => void;
  serverUrl: string;
}

/**
 * QR di pairing: codifica in un QR il payload {v:1, url, token} così che
 * l'app mobile (sezione "Scansiona QR") possa configurarsi in un colpo solo,
 * senza digitare a mano indirizzo e token. Il QR contiene un segreto (il token):
 * va mostrato solo sul dispositivo fidato (il PC server) e mai condiviso.
 */
export function PairingQr({ open, onClose, serverUrl }: PairingQrProps) {
  const { L } = useI18n();
  const [dataUrl, setDataUrl] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setDataUrl(null);
    setError(null);
    const url = (serverUrl || '').trim().replace(/\/+$/, '');
    const token = getApiToken();
    const payload = JSON.stringify(token ? { v: 1, url, token } : { v: 1, url });
    if (!url) {
      setError(L("Imposta prima l'indirizzo del server (campo sopra), poi rigenera il QR.", 'Set the server URL first (above), then regenerate the QR code.'));
      return;
    }
    QRCode.toDataURL(payload, { width: 320, margin: 1, errorCorrectionLevel: 'M' })
      .then(d => {
        if (!cancelled) setDataUrl(d);
      })
      .catch(() => {
        if (!cancelled) setError(L('Impossibile generare il QR su questo dispositivo.', 'Could not generate QR code on this device.'));
      });
    return () => {
      cancelled = true;
    };
  }, [L, open, serverUrl]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={L('QR di pairing', 'Pairing QR')}
    >
      <div
        className="w-full max-w-sm rounded-2xl bg-white border border-[#ECE9E2] shadow-2xl p-5 space-y-4"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-zinc-900 flex items-center gap-2">
            <QrCode className="h-4 w-4 text-blue-700" />
            {L('QR di pairing dispositivo', 'Device Pairing QR')}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-[#F3F1EA] cursor-pointer"
            title={L('Chiudi', 'Close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-center min-h-[200px]">
          {dataUrl ? (
            <img src={dataUrl} alt={L('QR di pairing Omniko', 'Omniko Pairing QR')} className="w-64 h-64 rounded-xl border border-[#ECE9E2]" />
          ) : error ? (
            <p className="text-xs text-red-700 text-center px-4">{error}</p>
          ) : (
            <p className="text-xs text-zinc-500 animate-pulse">{L('Generazione QR...', 'Generating QR...')}</p>
          )}
        </div>

        <p className="text-[11px] text-zinc-600">
          {L(
            `Inquadra questo QR dall'app Omniko sullo smartphone (Impostazioni → "Scansiona QR"): compilerà automaticamente indirizzo del server${getApiToken() ? ' e token API' : ''}.`,
            `Scan this QR from the Omniko mobile app (Settings → "Scan QR"): it will automatically fill in the server URL${getApiToken() ? ' and API token' : ''}.`,
          )}
        </p>
        <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-500/30 rounded-lg px-3 py-2 flex items-start gap-1.5">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5" />
          <span>
            {getApiToken()
              ? L('Il QR contiene il token API: non condividerlo né fotografarlo in luoghi pubblici.', 'This QR contains your API token: do not share or photograph it publicly.')
              : L("Nessun token salvato su questo dispositivo: il QR conterrà solo l'indirizzo del server.", 'No token saved on this device: the QR will contain only the server URL.')}
          </span>
        </p>
      </div>
    </div>
  );
}