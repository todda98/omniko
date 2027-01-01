import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Loader2,
  MessageSquare,
  Save,
  Send,
  Trash2,
} from 'lucide-react';
import type { ApiUrlResolver } from '../lib/api';
import { useI18n } from '../lib/i18n';

type ChannelId = 'telegram' | 'discord' | 'whatsapp' | 'homeassistant' | 'webhook';

interface ChannelRecord {
  channel_id: ChannelId;
  enabled: boolean;
  configured: boolean;
  config: Record<string, string>;
  secrets_present: Record<string, boolean>;
  updated_at: number;
}

interface FieldDef {
  key: string;
  labelIt: string;
  labelEn: string;
  placeholder: string;
  secret?: boolean;
}

interface ChannelMeta {
  id: ChannelId;
  name: string;
  subtitleIt: string;
  subtitleEn: string;
  guideIt: string[];
  guideEn: string[];
  fields: FieldDef[];
}

const CHANNEL_META: ChannelMeta[] = [
  {
    id: 'telegram',
    name: 'Telegram Bot',
    subtitleIt: 'Ricevi notifiche e Scheduled Jobs sul telefono senza VPN né porte aperte.',
    subtitleEn: 'Receive notifications and Scheduled Jobs on your phone with zero VPN or open ports.',
    guideIt: [
      'Apri Telegram, cerca @BotFather, invia /newbot e copia il Bot Token.',
      'Incolla il token qui sotto e premi Salva.',
      'Scrivi "ciao" al tuo bot su Telegram, poi premi "Rileva Chat ID" per autorizzare solo la tua chat.',
    ],
    guideEn: [
      'Open Telegram, message @BotFather, run /newbot, and copy the Bot Token.',
      'Paste the token below and click Save.',
      'Send "hi" to your bot on Telegram, then click "Detect Chat ID" to allow only your chat.',
    ],
    fields: [
      { key: 'bot_token', labelIt: 'Bot Token', labelEn: 'Bot Token', placeholder: '123456:ABC-DEF...', secret: true },
      { key: 'chat_id', labelIt: 'Chat ID autorizzato', labelEn: 'Allowed Chat ID', placeholder: 'es. 123456789' },
    ],
  },
  {
    id: 'discord',
    name: 'Discord Webhook',
    subtitleIt: 'Invia report giornalieri, digest e avvisi direttamente in un canale Discord.',
    subtitleEn: 'Send daily briefs, digests, and alerts directly to a Discord channel.',
    guideIt: [
      'Apri Discord → Impostazioni del canale → Integrazioni → Webhook.',
      'Crea un nuovo Webhook e copia l’URL.',
      'Incollalo qui sotto, salva e premi "Test connessione".',
    ],
    guideEn: [
      'Open Discord → Channel Settings → Integrations → Webhooks.',
      'Create a new Webhook and copy its URL.',
      'Paste it below, save, and click "Test connection".',
    ],
    fields: [
      {
        key: 'webhook_url',
        labelIt: 'URL Webhook Discord',
        labelEn: 'Discord Webhook URL',
        placeholder: 'https://discord.com/api/webhooks/...',
        secret: true,
      },
    ],
  },
  {
    id: 'whatsapp',
    name: 'WhatsApp Cloud API',
    subtitleIt: 'Collegamento ufficiale Meta Cloud API per notifiche e automazioni WhatsApp.',
    subtitleEn: 'Official Meta Cloud API integration for WhatsApp alerts and automations.',
    guideIt: [
      'Crea un’app su Meta for Developers e aggiungi il prodotto WhatsApp.',
      'Copia Phone Number ID, Access Token e numero destinatario (formato internazionale senza +).',
      'Per ricevere messaggi in ingresso, imposta il Verify Token e registra il webhook HTTPS /api/messaging/whatsapp/webhook (es. via Cloudflare Tunnel).',
    ],
    guideEn: [
      'Create an app on Meta for Developers and add the WhatsApp product.',
      'Copy Phone Number ID, Access Token, and recipient number (international format without +).',
      'For inbound webhooks, set a Verify Token and point Meta to /api/messaging/whatsapp/webhook over HTTPS (e.g. via Cloudflare Tunnel).',
    ],
    fields: [
      { key: 'phone_number_id', labelIt: 'Phone Number ID', labelEn: 'Phone Number ID', placeholder: 'es. 1029384756' },
      { key: 'recipient_number', labelIt: 'Numero destinatario', labelEn: 'Recipient number', placeholder: 'es. 393401234567' },
      { key: 'access_token', labelIt: 'Access Token Meta', labelEn: 'Meta Access Token', placeholder: 'EAAG...', secret: true },
      { key: 'verify_token', labelIt: 'Verify Token (webhook)', labelEn: 'Verify Token (webhook)', placeholder: 'scegli-una-frase-segreta', secret: true },
    ],
  },
  {
    id: 'homeassistant',
    name: 'Home Assistant',
    subtitleIt: 'Collega la domotica di casa per inviare notifiche push e ricevere avvisi smart.',
    subtitleEn: 'Connect your smart home to send push notifications and smart alerts.',
    guideIt: [
      'Inserisci l’URL del tuo Home Assistant (es. http://homeassistant.local:8123 o IP LAN).',
      'Su HA vai su Profilo → Sicurezza → Token di accesso a lunga durata e creane uno.',
      'Inserisci il token e il servizio notify (default: notify o mobile_app_tuotelefono), poi premi Test.',
    ],
    guideEn: [
      'Enter your Home Assistant URL (e.g. http://homeassistant.local:8123 or LAN IP).',
      'In HA go to Profile → Security → Long-Lived Access Tokens and create one.',
      'Paste the token and notify service (default: notify or mobile_app_yourphone), then click Test.',
    ],
    fields: [
      { key: 'base_url', labelIt: 'URL Home Assistant', labelEn: 'Home Assistant URL', placeholder: 'http://homeassistant.local:8123' },
      { key: 'notify_service', labelIt: 'Servizio notify', labelEn: 'Notify service', placeholder: 'notify' },
      { key: 'access_token', labelIt: 'Long-Lived Access Token', labelEn: 'Long-Lived Access Token', placeholder: 'eyJhbGciOi...', secret: true },
    ],
  },
  {
    id: 'webhook',
    name: 'Webhook generico',
    subtitleIt: 'Invia JSON a n8n, Zapier, Make o qualsiasi automazione personale.',
    subtitleEn: 'Send JSON payloads to n8n, Zapier, Make, or any custom automation.',
    guideIt: [
      'Inserisci l’URL HTTP/HTTPS del tuo endpoint di ricezione.',
      'Opzionalmente imposta un segreto condiviso (inviato nell’header X-Omniko-Secret).',
      'Salva e clicca "Test connessione" per verificare il payload JSON.',
    ],
    guideEn: [
      'Enter the HTTP/HTTPS URL of your receiving endpoint.',
      'Optionally set a shared secret (sent via the X-Omniko-Secret header).',
      'Save and click "Test connection" to verify the JSON payload.',
    ],
    fields: [
      { key: 'webhook_url', labelIt: 'URL Webhook', labelEn: 'Webhook URL', placeholder: 'https://...', secret: true },
      { key: 'secret', labelIt: 'Segreto X-Omniko-Secret (opzionale)', labelEn: 'X-Omniko-Secret (optional)', placeholder: 'opzionale', secret: true },
    ],
  },
];

export function MessagingChannelsPanel({ getApi }: { getApi: ApiUrlResolver }) {
  const { lang, L } = useI18n();
  const [channels, setChannels] = useState<Record<string, ChannelRecord>>({});
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [enabledDraft, setEnabledDraft] = useState<Record<string, boolean>>({});
  const [openGuide, setOpenGuide] = useState<Record<string, boolean>>({ telegram: true });
  const [busyId, setBusyId] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<Record<string, { ok: boolean; text: string }>>({});

  const load = useCallback(async () => {
    try {
      const r = await fetch(getApi('/api/messaging/channels'));
      if (!r.ok) return;
      const d = await r.json();
      const map: Record<string, ChannelRecord> = {};
      const nextDrafts: Record<string, Record<string, string>> = {};
      const nextEnabled: Record<string, boolean> = {};
      for (const ch of (d?.channels || []) as ChannelRecord[]) {
        map[ch.channel_id] = ch;
        nextDrafts[ch.channel_id] = { ...(ch.config || {}) };
        nextEnabled[ch.channel_id] = Boolean(ch.enabled);
      }
      setChannels(map);
      setDrafts(nextDrafts);
      setEnabledDraft(nextEnabled);
    } catch {
      /* offline */
    }
  }, [getApi]);

  useEffect(() => {
    void load();
  }, [load]);

  const setField = (channelId: string, key: string, value: string) => {
    setDrafts(prev => ({ ...prev, [channelId]: { ...(prev[channelId] || {}), [key]: value } }));
  };

  const handleSave = async (channelId: ChannelId) => {
    setBusyId(channelId);
    try {
      const r = await fetch(getApi(`/api/messaging/channels/${channelId}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled: Boolean(enabledDraft[channelId]),
          config: drafts[channelId] || {},
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.detail || `HTTP ${r.status}`);
      setStatusMsg(prev => ({ ...prev, [channelId]: { ok: true, text: L('Salvato in locale.', 'Saved locally.') } }));
      await load();
    } catch (e: any) {
      setStatusMsg(prev => ({ ...prev, [channelId]: { ok: false, text: String(e?.message || e) } }));
    } finally {
      setBusyId('');
    }
  };

  const handleTest = async (channelId: ChannelId) => {
    setBusyId(channelId);
    try {
      const r = await fetch(getApi(`/api/messaging/channels/${channelId}/test`), { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.detail || `HTTP ${r.status}`);
      setStatusMsg(prev => ({
        ...prev,
        [channelId]: {
          ok: true,
          text: d?.location_name
            ? L(`Connesso a ${d.location_name}!`, `Connected to ${d.location_name}!`)
            : L('Messaggio di test inviato!', 'Test message sent!'),
        },
      }));
    } catch (e: any) {
      setStatusMsg(prev => ({ ...prev, [channelId]: { ok: false, text: String(e?.message || e) } }));
    } finally {
      setBusyId('');
    }
  };

  const handleDetectTelegram = async () => {
    setBusyId('telegram');
    try {
      const r = await fetch(getApi('/api/messaging/telegram/detect-chat'), { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d?.detail || `HTTP ${r.status}`);
      setField('telegram', 'chat_id', String(d.chat_id || ''));
      setStatusMsg(prev => ({
        ...prev,
        telegram: {
          ok: true,
          text: L(
            `Chat ID rilevato: ${d.chat_id}${d.username ? ` (${d.username})` : ''}. Premi Salva!`,
            `Detected Chat ID: ${d.chat_id}${d.username ? ` (${d.username})` : ''}. Click Save!`,
          ),
        },
      }));
    } catch (e: any) {
      setStatusMsg(prev => ({ ...prev, telegram: { ok: false, text: String(e?.message || e) } }));
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = async (channelId: ChannelId) => {
    setBusyId(channelId);
    try {
      const r = await fetch(getApi(`/api/messaging/channels/${channelId}`), { method: 'DELETE' });
      if (r.ok) {
        setStatusMsg(prev => ({ ...prev, [channelId]: { ok: true, text: L('Canale rimosso.', 'Channel removed.') } }));
        await load();
      }
    } finally {
      setBusyId('');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-emerald-600" />
          <span>{L('Messaging Gateway', 'Messaging Gateway')}</span>
        </h3>
        <p className="text-xs text-zinc-500 mt-0.5">
          {L(
            'Collega canali esterni per ricevere report degli Scheduled Jobs e avvisi. Tutte le credenziali restano salvate solo sul tuo PC.',
            'Connect external channels to receive Scheduled Job reports and alerts. All credentials stay stored strictly on your PC.',
          )}
        </p>
      </div>

      <div className="space-y-3">
        {CHANNEL_META.map(meta => {
          const rec = channels[meta.id];
          const isGuideOpen = Boolean(openGuide[meta.id]);
          const msg = statusMsg[meta.id];
          const busy = busyId === meta.id;

          return (
            <div key={meta.id} className="rounded-3xl border border-zinc-200 bg-white p-4 space-y-3 shadow-[0_1px_2px_rgba(16,16,16,0.03)]">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-zinc-900">{meta.name}</span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border ${
                        rec?.enabled && rec?.configured
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : rec?.configured
                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                            : 'bg-zinc-100 text-zinc-600 border-zinc-200'
                      }`}
                    >
                      {rec?.enabled && rec?.configured
                        ? L('● Attivo', '● Active')
                        : rec?.configured
                          ? L('Configurato', 'Configured')
                          : L('○ Non collegato', '○ Not connected')}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    {lang === 'it' ? meta.subtitleIt : meta.subtitleEn}
                  </p>
                </div>

                <label className="flex items-center gap-1.5 text-xs text-zinc-700 cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={Boolean(enabledDraft[meta.id])}
                    onChange={e => setEnabledDraft(prev => ({ ...prev, [meta.id]: e.target.checked }))}
                  />
                  <span>{L('Attivo', 'Enabled')}</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => setOpenGuide(prev => ({ ...prev, [meta.id]: !isGuideOpen }))}
                className="text-[11px] font-semibold text-blue-600 hover:text-blue-700 flex items-center gap-1 cursor-pointer"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                <span>{L('Come collegare', 'How to connect')}</span>
                {isGuideOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
              </button>

              {isGuideOpen && (
                <ol className="list-decimal list-inside space-y-1 rounded-2xl bg-[#FBFAF7] border border-[#ECE9E2] px-3.5 py-2.5 text-[11px] text-zinc-700">
                  {(lang === 'it' ? meta.guideIt : meta.guideEn).map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {meta.fields.map(field => (
                  <label key={field.key} className="text-[11px] text-zinc-700 space-y-1">
                    <span className="font-semibold">
                      {lang === 'it' ? field.labelIt : field.labelEn}
                    </span>
                    <input
                      type={field.secret ? 'password' : 'text'}
                      value={drafts[meta.id]?.[field.key] ?? ''}
                      onChange={e => setField(meta.id, field.key, e.target.value)}
                      placeholder={
                        rec?.secrets_present?.[field.key]
                          ? L('Già salvato — lascia vuoto per mantenerlo', 'Saved — leave blank to keep')
                          : field.placeholder
                      }
                      autoComplete="off"
                      className="w-full rounded-xl border border-zinc-200 bg-[#FBFAF7] px-3 py-2 text-xs font-mono text-zinc-800 outline-none focus:border-blue-600"
                    />
                  </label>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handleSave(meta.id)}
                  disabled={busy}
                  className="px-3.5 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                  <span>{L('Salva', 'Save')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleTest(meta.id)}
                  disabled={busy}
                  className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>{L('Test connessione', 'Test connection')}</span>
                </button>
                {meta.id === 'telegram' && (
                  <button
                    type="button"
                    onClick={() => void handleDetectTelegram()}
                    disabled={busy}
                    className="px-3 py-1.5 rounded-xl bg-[#F3F1EA] hover:bg-[#ECE9E2] border border-[#E3E0D6] text-zinc-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {L('Rileva Chat ID', 'Detect Chat ID')}
                  </button>
                )}
                {rec?.configured && (
                  <button
                    type="button"
                    onClick={() => void handleDelete(meta.id)}
                    disabled={busy}
                    className="p-1.5 rounded-xl border border-zinc-200 text-zinc-500 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                    title={L('Rimuovi credenziali', 'Remove credentials')}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {msg && (
                <div
                  className={`text-[11px] rounded-xl px-3 py-1.5 border flex items-center gap-1.5 ${
                    msg.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {msg.ok && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                  <span>{msg.text}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
