/**
 * Token API per OmniLocal.
 *
 * Il token è una stringa segreta scelta dall'utente (es. generata con
 * [guid]::NewGuid().ToString('N') su PowerShell) e configurata sul server
 * tramite OMNILOCAL_API_TOKEN o il campo "api_token" di config.json.
 *
 * Qui viene salvato in localStorage (solo sul dispositivo) e allegato
 * automaticamente a ogni richiesta /api/ tramite il wrapper fetch globale
 * installato all'avvio dell'app (installApiTokenFetch). così la web UI — e
 * l'APK, che è un wrapper Capacitor della stessa UI — possono autenticarsi
 * verso un server protetto.
 */
const TOKEN_KEY = 'omnilocal_api_token';
const SESSION_KEY = 'omniko_session_token';

export const SESSION_CHANGED_EVENT = 'omniko-session-changed';

export function getSessionToken(): string {
  try {
    return localStorage.getItem(SESSION_KEY) || '';
  } catch {
    return '';
  }
}

export function setSessionToken(token: string): void {
  try {
    const trimmed = token.trim();
    if (trimmed) {
      localStorage.setItem(SESSION_KEY, trimmed);
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new Event(SESSION_CHANGED_EVENT));
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* ignore */
  }
}

export function clearSessionToken(): void {
  setSessionToken('');
}

export function getApiToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

/** Allega ?token=... a URL di tag <img>/<iframe>/<a> verso /api/workspace/raw/ o /api/media/file/. */
export function appendApiTokenQuery(url: string): string {
  if (!url) return url;
  const tok = getApiToken();
  if (!tok) return url;
  if (!/\/api\/(workspace\/raw\/|media\/file\/|cad\/projects\/[^/]+\/file\/|cad\/fusion\/package\.zip)/i.test(url)) return url;
  if (/[?&]token=/i.test(url)) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}token=${encodeURIComponent(tok)}`;
}

export const API_TOKEN_CHANGED_EVENT = 'omnilocal-api-token-changed';

export function setApiToken(token: string): void {
  try {
    const trimmed = token.trim();
    const previous = getApiToken();
    if (trimmed) {
      localStorage.setItem(TOKEN_KEY, trimmed);
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
    // Notifica l'app quando il token viene impostato/cambiato (es. da
    // Impostazioni o pairing QR) cosi' puo' rifare subito le richieste
    // autenticate fallite al primo avvio (es. cronologia chat vuota).
    if (previous !== trimmed && typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new Event(API_TOKEN_CHANGED_EVENT));
      } catch {
        // CustomEvent/Event non disponibile: ignora
      }
    }
  } catch {
    // storage non disponibile (es. modalità privata): il token non viene persistito
  }
}

let installed = false;

/** Endpoint di polling leggero che non devono mai occupare slot TCP indefinitamente su Android WebView. */
const FAST_POLL_PATH_RE =
  /\/api\/(status|agent\/approvals\/pending|agent\/tasks|extension\/latest|agents\/notifications|loop\/latest|voice\/status|version|conversations\/[^/]+\/active)(\?|$)/i;

/** Endpoint lunghi (streaming SSE, modelli, media, backup, sync) che NON devono ricevere timeout brevi. */
const LONG_RUNNING_PATH_RE =
  /\/api\/(conversations\/[^/]+\/chat|media\/generate|media\/enhance|models\/(load|download)|engines\/|voice\/(tts|stt|qwen3|omni)|backup\/|memories\/reindex|integrations\/.*sync|programs\/.*run|training\/|pantry\/import\/)/i;

const _inFlightPollControllers = new Map<string, AbortController>();

function _abortStuckPollRequests(): void {
  for (const [key, ctrl] of _inFlightPollControllers.entries()) {
    try {
      ctrl.abort();
    } catch {
      /* ignore */
    }
    _inFlightPollControllers.delete(key);
  }
}

/**
 * Installa una sola volta un wrapper di window.fetch che:
 * 1) aggiunge l'header X-OmniLocal-Token a tutte le richieste verso /api/;
 * 2) evita che i polling in background saturino il pool di 6 connessioni HTTP/1.1
 *    di Android WebView (timeout automatico + single-flight + pulizia al resume).
 */
export function installApiTokenFetch(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  // Al rientro dal background su mobile, libera subito eventuali socket di polling
  // rimasti half-open mentre Android sospendeva la WebView.
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        _abortStuckPollRequests();
      }
    });
  }
  window.addEventListener('online', _abortStuckPollRequests);

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : (input as Request).url;
      if (!url.includes('/api/')) return originalFetch(input, init);

      const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      const isFastPoll = method === 'GET' && FAST_POLL_PATH_RE.test(url);
      const isLongRunning = LONG_RUNNING_PATH_RE.test(url);

      // Non lanciare polling di stato mentre l'app e' in background su Android
      if (isFastPoll && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return Promise.reject(new DOMException('Skipped background poll', 'AbortError'));
      }

      const token = getApiToken();
      const sessionToken = getSessionToken();
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined),
      );
      // Security: NEVER leak host master API token or local user session to a remote Team Hub!
      const isRemoteTeamHubCall = headers.has('X-Omniko-Team-Token') || headers.has('X-Omniko-Remote-Hub');
      if (isRemoteTeamHubCall) {
        headers.delete('X-Omniko-Remote-Hub');
      } else {
        if (token && !headers.has('X-OmniLocal-Token')) {
          headers.set('X-OmniLocal-Token', token);
        }
        if (sessionToken && !headers.has('X-Omniko-Session')) {
          headers.set('X-Omniko-Session', sessionToken);
        }
      }

      // Se il chiamante non ha gia' un signal, applica un timeout di sicurezza per
      // non lasciare mai socket appesi su reti mobili/Tailscale.
      if (!init?.signal && !isLongRunning) {
        const timeoutMs = isFastPoll ? 10000 : 15000;
        const ctrl = new AbortController();
        const pollKey = isFastPoll ? url : '';
        if (pollKey) {
          // Single-flight: se un poll identico era appeso, chiudilo prima di aprirne un altro
          const prev = _inFlightPollControllers.get(pollKey);
          if (prev) {
            try {
              prev.abort();
            } catch {
              /* ignore */
            }
          }
          _inFlightPollControllers.set(pollKey, ctrl);
        }
        const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
        return originalFetch(input, { ...init, headers, signal: ctrl.signal }).finally(() => {
          window.clearTimeout(timer);
          if (pollKey && _inFlightPollControllers.get(pollKey) === ctrl) {
            _inFlightPollControllers.delete(pollKey);
          }
        });
      }

      return originalFetch(input, { ...init, headers });
    } catch {
      return originalFetch(input, init);
    }
  };
}