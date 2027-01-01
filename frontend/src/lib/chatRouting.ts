/**
 * Decisione pura di instradamento chat Telefono / PC / Ibrido (OL-10).
 *
 * Considera esplicitamente:
 * - preferenza utente (`device` | `server` | `hybrid`)
 * - disponibilita' hardware/rete (WebGPU, server raggiungibile, motore LLM online)
 * - allegati (foto vs documenti di testo)
 * - strumenti (agent_mode, pc_control) e ricerca web (`web_search`)
 * - limiti del motore locale (visione assente su WebLLM testuale, soglia 180 caratteri in Ibrido)
 *
 * Nessun invio esterno o cambio di destinazione non autorizzato avviene senza conferma.
 */

export const HYBRID_LOCAL_CHAR_LIMIT = 180;
export const MAX_LOCAL_DOC_CHARS = 8000;

function pickLang(it: string, en: string): string {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem('omnilocal-lang') === 'it' ? it : en;
  } catch {
    return en;
  }
}

export type ComputePreference = 'server' | 'device' | 'hybrid';
export type RouteTarget = 'device' | 'server' | 'blocked';
export type NetworkScope = 'none' | 'lan_server' | 'server_and_web';

export interface RouteAttachmentLike {
  kind: 'image' | 'text' | 'binary';
  name?: string;
  text_content?: string;
}

export interface ChatRouteInput {
  preference: ComputePreference;
  text: string;
  attachments: ReadonlyArray<RouteAttachmentLike>;
  webSearch: boolean;
  agentMode: boolean;
  pcControl: boolean;
  webgpuSupported: boolean;
  deviceVisionSupported?: boolean;
  serverOnline: boolean;
  engineOnline: boolean;
  deviceName?: string;
  serverName?: string;
  /** True solo dopo conferma esplicita dell'utente per un cambio di destinazione/rete. */
  confirmedDestinationChange?: boolean;
}

export type ChatRouteCode =
  | 'device_local_only'
  | 'device_document_local'
  | 'device_with_confirmed_web'
  | 'device_requires_web_confirm'
  | 'device_no_vision_confirm_server'
  | 'device_no_vision_blocked'
  | 'device_no_webgpu_confirm_server'
  | 'device_no_webgpu_blocked'
  | 'device_tools_confirm_server'
  | 'device_tools_blocked'
  | 'server_preferred'
  | 'server_with_web'
  | 'server_unreachable_confirm_device'
  | 'server_unreachable_blocked'
  | 'hybrid_device_short_text'
  | 'hybrid_device_server_offline'
  | 'hybrid_server_long_text'
  | 'hybrid_server_vision'
  | 'hybrid_server_document'
  | 'hybrid_server_web'
  | 'hybrid_server_tools'
  | 'hybrid_server_no_webgpu'
  | 'hybrid_unavailable_blocked';

export interface ChatRouteDecision {
  target: RouteTarget;
  code: ChatRouteCode;
  badgeLabel: string;
  reason: string;
  networkScope: NetworkScope;
  allowWebContextFetch: boolean;
  usesServerApi: boolean;
  requiresConfirmation: boolean;
  proposedTarget?: 'server' | 'device';
}

export function decideChatRoute(input: ChatRouteInput): ChatRouteDecision {
  const deviceLabel = (input.deviceName || pickLang('Telefono', 'Phone')).trim();
  const serverLabel = (input.serverName || 'PC Server').trim();
  const trimmedText = (input.text || '').trim();
  const hasImage = input.attachments.some(a => a.kind === 'image');
  const hasDocument = input.attachments.some(a => a.kind === 'text' || a.kind === 'binary');
  const deviceCanSeeImages = Boolean(input.deviceVisionSupported);
  const serverReady = Boolean(input.serverOnline && input.engineOnline);
  const confirmed = Boolean(input.confirmedDestinationChange);

  // ── 1) Modalita' SOLO DISPOSITIVO (Telefono / WebGPU) ─────────────────────
  if (input.preference === 'device') {
    if (hasImage && !deviceCanSeeImages) {
      if (serverReady) {
        if (confirmed) {
          return {
            target: 'server',
            code: 'server_preferred',
            badgeLabel: `${serverLabel} · ${pickLang('Visione', 'Vision')}`,
            reason: pickLang(
              `Inviato a ${serverLabel} su tua conferma per analizzare la foto.`,
              `Sent to ${serverLabel} after your confirmation to analyze the photo.`,
            ),
            networkScope: input.webSearch ? 'server_and_web' : 'lan_server',
            allowWebContextFetch: false,
            usesServerApi: true,
            requiresConfirmation: false,
          };
        }
        return {
          target: 'blocked',
          code: 'device_no_vision_confirm_server',
          badgeLabel: pickLang('Conferma richiesta · Visione', 'Confirmation needed · Vision'),
          reason: pickLang(
            `Il modello su ${deviceLabel} non può leggere immagini. Vuoi inviare questo messaggio a ${serverLabel}?`,
            `The model on ${deviceLabel} cannot read images. Send this message to ${serverLabel}?`,
          ),
          networkScope: 'none',
          allowWebContextFetch: false,
          usesServerApi: false,
          requiresConfirmation: true,
          proposedTarget: 'server',
        };
      }
      return {
        target: 'blocked',
        code: 'device_no_vision_blocked',
        badgeLabel: pickLang('Non supportato sul dispositivo', 'Not supported on device'),
        reason: pickLang(
          `Il modello su ${deviceLabel} non può leggere foto e ${serverLabel} non è raggiungibile. Rimuovi l'immagine o collega il PC.`,
          `The model on ${deviceLabel} cannot read photos and ${serverLabel} is unreachable. Remove the image or connect your PC.`,
        ),
        networkScope: 'none',
        allowWebContextFetch: false,
        usesServerApi: false,
        requiresConfirmation: false,
      };
    }

    if (!input.webgpuSupported) {
      if (serverReady) {
        if (confirmed) {
          return {
            target: 'server',
            code: 'server_preferred',
            badgeLabel: `${serverLabel} · ${pickLang('Fallback confermato', 'Confirmed fallback')}`,
            reason: pickLang(
              `WebGPU non disponibile su ${deviceLabel}: invio a ${serverLabel} su tua conferma.`,
              `WebGPU unavailable on ${deviceLabel}: sending to ${serverLabel} as confirmed.`,
            ),
            networkScope: input.webSearch ? 'server_and_web' : 'lan_server',
            allowWebContextFetch: false,
            usesServerApi: true,
            requiresConfirmation: false,
          };
        }
        return {
          target: 'blocked',
          code: 'device_no_webgpu_confirm_server',
          badgeLabel: pickLang('Conferma richiesta · No WebGPU', 'Confirmation needed · No WebGPU'),
          reason: pickLang(
            `${deviceLabel} non supporta WebGPU per l'inferenza locale. Vuoi inviare il messaggio a ${serverLabel}?`,
            `${deviceLabel} does not support WebGPU for local inference. Send this message to ${serverLabel}?`,
          ),
          networkScope: 'none',
          allowWebContextFetch: false,
          usesServerApi: false,
          requiresConfirmation: true,
          proposedTarget: 'server',
        };
      }
      return {
        target: 'blocked',
        code: 'device_no_webgpu_blocked',
        badgeLabel: pickLang('WebGPU non disponibile', 'WebGPU unavailable'),
        reason: pickLang(
          `${deviceLabel} non supporta WebGPU e ${serverLabel} non è raggiungibile.`,
          `${deviceLabel} does not support WebGPU and ${serverLabel} is unreachable.`,
        ),
        networkScope: 'none',
        allowWebContextFetch: false,
        usesServerApi: false,
        requiresConfirmation: false,
      };
    }

    if (input.pcControl) {
      if (serverReady) {
        if (confirmed) {
          return {
            target: 'server',
            code: 'server_preferred',
            badgeLabel: `${serverLabel} · ${pickLang('Controllo PC', 'PC Control')}`,
            reason: pickLang(
              `Controllo PC eseguito su ${serverLabel} su tua conferma.`,
              `PC Control executed on ${serverLabel} after your confirmation.`,
            ),
            networkScope: input.webSearch ? 'server_and_web' : 'lan_server',
            allowWebContextFetch: false,
            usesServerApi: true,
            requiresConfirmation: false,
          };
        }
        return {
          target: 'blocked',
          code: 'device_tools_confirm_server',
          badgeLabel: pickLang('Conferma richiesta · Controllo PC', 'Confirmation needed · PC Control'),
          reason: pickLang(
            `Il Controllo PC richiede ${serverLabel}. Vuoi inviare questo messaggio al PC?`,
            `PC Control requires ${serverLabel}. Send this message to your PC?`,
          ),
          networkScope: 'none',
          allowWebContextFetch: false,
          usesServerApi: false,
          requiresConfirmation: true,
          proposedTarget: 'server',
        };
      }
      return {
        target: 'blocked',
        code: 'device_tools_blocked',
        badgeLabel: pickLang('PC non raggiungibile', 'PC unreachable'),
        reason: pickLang(
          `Il Controllo PC richiede ${serverLabel}, che al momento non è raggiungibile.`,
          `PC Control requires ${serverLabel}, which is currently unreachable.`,
        ),
        networkScope: 'none',
        allowWebContextFetch: false,
        usesServerApi: false,
        requiresConfirmation: false,
      };
    }

    if (input.webSearch) {
      if (input.serverOnline) {
        if (!confirmed) {
          return {
            target: 'blocked',
            code: 'device_requires_web_confirm',
            badgeLabel: pickLang('Conferma rete · Web attivo', 'Network confirm · Web enabled'),
            reason: pickLang(
              `La ricerca Web è attiva: anche in modalità ${deviceLabel} la query passerà da ${serverLabel} verso Internet. Confermi l'invio con ricerca Web?`,
              `Web search is enabled: even in ${deviceLabel} mode, the query will route through ${serverLabel} to the Internet. Proceed with web search?`,
            ),
            networkScope: 'server_and_web',
            allowWebContextFetch: false,
            usesServerApi: false,
            requiresConfirmation: true,
            proposedTarget: 'device',
          };
        }
        return {
          target: 'device',
          code: 'device_with_confirmed_web',
          badgeLabel: `${deviceLabel} + Web (via ${serverLabel})`,
          reason: pickLang(
            `Inferenza su ${deviceLabel} con ricerca Web via ${serverLabel} confermata.`,
            `Inference on ${deviceLabel} with confirmed web search via ${serverLabel}.`,
          ),
          networkScope: 'server_and_web',
          allowWebContextFetch: true,
          usesServerApi: false,
          requiresConfirmation: false,
        };
      }
      // Server offline con webSearch attivo: niente chiamate di rete, resta 100% locale.
      return {
        target: 'device',
        code: hasDocument ? 'device_document_local' : 'device_local_only',
        badgeLabel: pickLang(`${deviceLabel} · Solo locale (Web offline)`, `${deviceLabel} · Local only (Web offline)`),
        reason: pickLang(
          `Elaborazione 100% su ${deviceLabel} senza rete (${serverLabel} non raggiungibile per la ricerca Web).`,
          `100% local processing on ${deviceLabel} with no network (${serverLabel} unreachable for web search).`,
        ),
        networkScope: 'none',
        allowWebContextFetch: false,
        usesServerApi: false,
        requiresConfirmation: false,
      };
    }

    if (hasDocument) {
      return {
        target: 'device',
        code: 'device_document_local',
        badgeLabel: pickLang(`${deviceLabel} · Solo locale (documento)`, `${deviceLabel} · Local only (document)`),
        reason: pickLang(
          `Elaborazione 100% su ${deviceLabel} senza rete (estratto documento incluso nel contesto locale).`,
          `100% local processing on ${deviceLabel} with no network (document excerpt included locally).`,
        ),
        networkScope: 'none',
        allowWebContextFetch: false,
        usesServerApi: false,
        requiresConfirmation: false,
      };
    }

    return {
      target: 'device',
      code: 'device_local_only',
      badgeLabel: pickLang(`${deviceLabel} · Solo locale`, `${deviceLabel} · Local only`),
      reason: pickLang(
        `Elaborazione 100% su ${deviceLabel} via WebGPU, nessuna chiamata di rete.`,
        `100% local processing on ${deviceLabel} via WebGPU, no network calls.`,
      ),
      networkScope: 'none',
      allowWebContextFetch: false,
      usesServerApi: false,
      requiresConfirmation: false,
    };
  }

  // ── 2) Modalita' SOLO PC / SERVER GPU ─────────────────────────────────────
  if (input.preference === 'server') {
    if (serverReady) {
      if (input.webSearch) {
        return {
          target: 'server',
          code: 'server_with_web',
          badgeLabel: `${serverLabel} + Web`,
          reason: pickLang(
            `Elaborazione su ${serverLabel} con ricerca Web attiva.`,
            `Running on ${serverLabel} with web search enabled.`,
          ),
          networkScope: 'server_and_web',
          allowWebContextFetch: false,
          usesServerApi: true,
          requiresConfirmation: false,
        };
      }
      return {
        target: 'server',
        code: 'server_preferred',
        badgeLabel: `${serverLabel} · LAN`,
        reason: pickLang(
          `Elaborazione su ${serverLabel} nella tua rete locale (nessun accesso Web).`,
          `Running on ${serverLabel} over your local network (no web access).`,
        ),
        networkScope: 'lan_server',
        allowWebContextFetch: false,
        usesServerApi: true,
        requiresConfirmation: false,
      };
    }

    // Server irraggiungibile: non cambiare destinazione silenziosamente.
    if (input.webgpuSupported && !hasImage && !input.pcControl) {
      if (confirmed) {
        return {
          target: 'device',
          code: hasDocument ? 'device_document_local' : 'device_local_only',
          badgeLabel: pickLang(`${deviceLabel} · Fallback confermato`, `${deviceLabel} · Confirmed fallback`),
          reason: pickLang(
            `${serverLabel} irraggiungibile: elaborazione 100% su ${deviceLabel} su tua conferma.`,
            `${serverLabel} unreachable: running 100% locally on ${deviceLabel} as confirmed.`,
          ),
          networkScope: 'none',
          allowWebContextFetch: false,
          usesServerApi: false,
          requiresConfirmation: false,
        };
      }
      return {
        target: 'blocked',
        code: 'server_unreachable_confirm_device',
        badgeLabel: pickLang(`${serverLabel} irraggiungibile`, `${serverLabel} unreachable`),
        reason: pickLang(
          `${serverLabel} non è raggiungibile. Vuoi elaborare il messaggio in locale su ${deviceLabel}?`,
          `${serverLabel} is unreachable. Process this message locally on ${deviceLabel}?`,
        ),
        networkScope: 'none',
        allowWebContextFetch: false,
        usesServerApi: false,
        requiresConfirmation: true,
        proposedTarget: 'device',
      };
    }

    return {
      target: 'blocked',
      code: 'server_unreachable_blocked',
      badgeLabel: pickLang(`${serverLabel} irraggiungibile`, `${serverLabel} unreachable`),
      reason: hasImage
        ? pickLang(
            `${serverLabel} non è raggiungibile e il modello su ${deviceLabel} non supporta la lettura di immagini.`,
            `${serverLabel} is unreachable and the model on ${deviceLabel} does not support image input.`,
          )
        : pickLang(
            `${serverLabel} non è raggiungibile e non è disponibile un fallback locale compatibile su ${deviceLabel}.`,
            `${serverLabel} is unreachable and no compatible local fallback is available on ${deviceLabel}.`,
          ),
      networkScope: 'none',
      allowWebContextFetch: false,
      usesServerApi: false,
      requiresConfirmation: false,
    };
  }

  // ── 3) Modalita' IBRIDO (Telefono + PC) ───────────────────────────────────
  if (hasImage && !deviceCanSeeImages) {
    if (serverReady) {
      return {
        target: 'server',
        code: 'hybrid_server_vision',
        badgeLabel: `${serverLabel} · ${pickLang('Visione', 'Vision')}`,
        reason: pickLang(
          `Instradato a ${serverLabel} perché contiene una foto non leggibile dal modello locale.`,
          `Routed to ${serverLabel} because it includes a photo the local model cannot read.`,
        ),
        networkScope: input.webSearch ? 'server_and_web' : 'lan_server',
        allowWebContextFetch: false,
        usesServerApi: true,
        requiresConfirmation: false,
      };
    }
    return {
      target: 'blocked',
      code: 'device_no_vision_blocked',
      badgeLabel: pickLang('Visione non disponibile', 'Vision unavailable'),
      reason: pickLang(
        `Il modello su ${deviceLabel} non può leggere foto e ${serverLabel} non è raggiungibile.`,
        `The model on ${deviceLabel} cannot read photos and ${serverLabel} is unreachable.`,
      ),
      networkScope: 'none',
      allowWebContextFetch: false,
      usesServerApi: false,
      requiresConfirmation: false,
    };
  }

  if (input.pcControl) {
    if (serverReady) {
      return {
        target: 'server',
        code: 'hybrid_server_tools',
        badgeLabel: `${serverLabel} · ${pickLang('Controllo PC', 'PC Control')}`,
        reason: pickLang(
          `Instradato a ${serverLabel} perché il Controllo PC richiede il server.`,
          `Routed to ${serverLabel} because PC Control requires the server.`,
        ),
        networkScope: input.webSearch ? 'server_and_web' : 'lan_server',
        allowWebContextFetch: false,
        usesServerApi: true,
        requiresConfirmation: false,
      };
    }
    return {
      target: 'blocked',
      code: 'device_tools_blocked',
      badgeLabel: pickLang('Controllo PC non disponibile', 'PC Control unavailable'),
      reason: pickLang(
        `Il Controllo PC richiede ${serverLabel}, che non è raggiungibile.`,
        `PC Control requires ${serverLabel}, which is unreachable.`,
      ),
      networkScope: 'none',
      allowWebContextFetch: false,
      usesServerApi: false,
      requiresConfirmation: false,
    };
  }

  if (hasDocument) {
    if (serverReady) {
      return {
        target: 'server',
        code: 'hybrid_server_document',
        badgeLabel: pickLang(`${serverLabel} · Documento`, `${serverLabel} · Document`),
        reason: pickLang(
          `Instradato a ${serverLabel} per analizzare il documento allegato.`,
          `Routed to ${serverLabel} to analyze the attached document.`,
        ),
        networkScope: input.webSearch ? 'server_and_web' : 'lan_server',
        allowWebContextFetch: false,
        usesServerApi: true,
        requiresConfirmation: false,
      };
    }
    if (input.webgpuSupported) {
      return {
        target: 'device',
        code: 'hybrid_device_server_offline',
        badgeLabel: pickLang(`${deviceLabel} · PC offline`, `${deviceLabel} · PC offline`),
        reason: pickLang(
          `${serverLabel} non raggiungibile: elaborazione locale del documento su ${deviceLabel}.`,
          `${serverLabel} unreachable: processing document locally on ${deviceLabel}.`,
        ),
        networkScope: 'none',
        allowWebContextFetch: false,
        usesServerApi: false,
        requiresConfirmation: false,
      };
    }
    return {
      target: 'blocked',
      code: 'hybrid_unavailable_blocked',
      badgeLabel: pickLang('Nessun motore disponibile', 'No engine available'),
      reason: pickLang(
        `${serverLabel} non è raggiungibile e ${deviceLabel} non supporta WebGPU.`,
        `${serverLabel} is unreachable and ${deviceLabel} does not support WebGPU.`,
      ),
      networkScope: 'none',
      allowWebContextFetch: false,
      usesServerApi: false,
      requiresConfirmation: false,
    };
  }

  if (input.webSearch) {
    if (serverReady) {
      return {
        target: 'server',
        code: 'hybrid_server_web',
        badgeLabel: `${serverLabel} + Web`,
        reason: pickLang(
          `Instradato a ${serverLabel} perché la ricerca Web è attiva.`,
          `Routed to ${serverLabel} because web search is enabled.`,
        ),
        networkScope: 'server_and_web',
        allowWebContextFetch: false,
        usesServerApi: true,
        requiresConfirmation: false,
      };
    }
    if (input.webgpuSupported) {
      return {
        target: 'device',
        code: 'hybrid_device_server_offline',
        badgeLabel: pickLang(`${deviceLabel} · Solo locale (PC offline)`, `${deviceLabel} · Local only (PC offline)`),
        reason: pickLang(
          `${serverLabel} non raggiungibile: risposta locale su ${deviceLabel} senza ricerca Web.`,
          `${serverLabel} unreachable: answering locally on ${deviceLabel} without web search.`,
        ),
        networkScope: 'none',
        allowWebContextFetch: false,
        usesServerApi: false,
        requiresConfirmation: false,
      };
    }
    return {
      target: 'blocked',
      code: 'hybrid_unavailable_blocked',
      badgeLabel: pickLang('Nessun motore disponibile', 'No engine available'),
      reason: pickLang(
        `${serverLabel} non è raggiungibile e ${deviceLabel} non supporta WebGPU.`,
        `${serverLabel} is unreachable and ${deviceLabel} does not support WebGPU.`,
      ),
      networkScope: 'none',
      allowWebContextFetch: false,
      usesServerApi: false,
      requiresConfirmation: false,
    };
  }

  if (input.agentMode) {
    if (serverReady) {
      return {
        target: 'server',
        code: 'hybrid_server_tools',
        badgeLabel: pickLang(`${serverLabel} · Strumenti`, `${serverLabel} · Tools`),
        reason: pickLang(
          `Instradato a ${serverLabel} perché gli strumenti agente sono attivi.`,
          `Routed to ${serverLabel} because agent tools are enabled.`,
        ),
        networkScope: 'lan_server',
        allowWebContextFetch: false,
        usesServerApi: true,
        requiresConfirmation: false,
      };
    }
    if (input.webgpuSupported) {
      return {
        target: 'device',
        code: 'hybrid_device_server_offline',
        badgeLabel: `${deviceLabel} · PC offline`,
        reason: pickLang(
          `${serverLabel} non raggiungibile: risposta locale su ${deviceLabel} senza strumenti server.`,
          `${serverLabel} unreachable: answering locally on ${deviceLabel} without server tools.`,
        ),
        networkScope: 'none',
        allowWebContextFetch: false,
        usesServerApi: false,
        requiresConfirmation: false,
      };
    }
    return {
      target: 'blocked',
      code: 'hybrid_unavailable_blocked',
      badgeLabel: pickLang('Nessun motore disponibile', 'No engine available'),
      reason: pickLang(
        `${serverLabel} non è raggiungibile e ${deviceLabel} non supporta WebGPU.`,
        `${serverLabel} is unreachable and ${deviceLabel} does not support WebGPU.`,
      ),
      networkScope: 'none',
      allowWebContextFetch: false,
      usesServerApi: false,
      requiresConfirmation: false,
    };
  }

  if (!input.webgpuSupported) {
    if (serverReady) {
      return {
        target: 'server',
        code: 'hybrid_server_no_webgpu',
        badgeLabel: `${serverLabel} · No WebGPU`,
        reason: pickLang(
          `Instradato a ${serverLabel} perché ${deviceLabel} non supporta WebGPU.`,
          `Routed to ${serverLabel} because ${deviceLabel} does not support WebGPU.`,
        ),
        networkScope: 'lan_server',
        allowWebContextFetch: false,
        usesServerApi: true,
        requiresConfirmation: false,
      };
    }
    return {
      target: 'blocked',
      code: 'hybrid_unavailable_blocked',
      badgeLabel: pickLang('Nessun motore disponibile', 'No engine available'),
      reason: pickLang(
        `${serverLabel} non è raggiungibile e ${deviceLabel} non supporta WebGPU.`,
        `${serverLabel} is unreachable and ${deviceLabel} does not support WebGPU.`,
      ),
      networkScope: 'none',
      allowWebContextFetch: false,
      usesServerApi: false,
      requiresConfirmation: false,
    };
  }

  if (!serverReady) {
    return {
      target: 'device',
      code: 'hybrid_device_server_offline',
      badgeLabel: `${deviceLabel} · PC offline`,
      reason: pickLang(
        `${serverLabel} non raggiungibile: elaborazione 100% su ${deviceLabel} via WebGPU.`,
        `${serverLabel} unreachable: running 100% locally on ${deviceLabel} via WebGPU.`,
      ),
      networkScope: 'none',
      allowWebContextFetch: false,
      usesServerApi: false,
      requiresConfirmation: false,
    };
  }

  if (trimmedText.length < HYBRID_LOCAL_CHAR_LIMIT) {
    return {
      target: 'device',
      code: 'hybrid_device_short_text',
      badgeLabel: pickLang(`${deviceLabel} · Messaggio breve`, `${deviceLabel} · Short message`),
      reason: pickLang(
        `Messaggio breve (< ${HYBRID_LOCAL_CHAR_LIMIT} caratteri) senza allegati/web: elaborato localmente su ${deviceLabel}.`,
        `Short message (< ${HYBRID_LOCAL_CHAR_LIMIT} chars) with no attachments/web: processed locally on ${deviceLabel}.`,
      ),
      networkScope: 'none',
      allowWebContextFetch: false,
      usesServerApi: false,
      requiresConfirmation: false,
    };
  }

  return {
    target: 'server',
    code: 'hybrid_server_long_text',
    badgeLabel: pickLang(`${serverLabel} · Messaggio lungo`, `${serverLabel} · Long message`),
    reason: pickLang(
      `Messaggio di ${trimmedText.length} caratteri (>= ${HYBRID_LOCAL_CHAR_LIMIT}): instradato a ${serverLabel}.`,
      `Message of ${trimmedText.length} chars (>= ${HYBRID_LOCAL_CHAR_LIMIT}): routed to ${serverLabel}.`,
    ),
    networkScope: 'lan_server',
    allowWebContextFetch: false,
    usesServerApi: true,
    requiresConfirmation: false,
  };
}

/**
 * Costruisce il testo utente per l'esecuzione locale includendo eventuali
 * allegati testuali (documenti) entro un limite sicuro.
 */
export function buildLocalUserPrompt(
  text: string,
  attachments: ReadonlyArray<RouteAttachmentLike>,
  maxDocChars = MAX_LOCAL_DOC_CHARS,
): string {
  const docs = attachments.filter(a => a.kind === 'text' && (a.text_content || '').trim());
  if (docs.length === 0) return text;
  const parts = docs.map(d => {
    const content = (d.text_content || '').slice(0, maxDocChars);
    return `[Documento allegato: ${d.name || 'documento'}]\n${content}`;
  });
  return `${text}\n\n${parts.join('\n\n')}`;
}

export interface RoutedExecutionDeps {
  createConversation: () => Promise<string>;
  fetchWebContext: (query: string) => Promise<string>;
  runLocalLlm: (prompt: string, webContext: string) => Promise<string>;
  openServerStream: (convId: string, text: string) => Promise<void>;
}

export type RoutedExecutionResult =
  | { status: 'needs_confirmation'; decision: ChatRouteDecision }
  | { status: 'blocked'; decision: ChatRouteDecision }
  | { status: 'executed_device'; decision: ChatRouteDecision; output: string; convId: string }
  | { status: 'executed_server'; decision: ChatRouteDecision; convId: string };

/**
 * Esecutore testabile del piano di instradamento: verifica che nessuna chiamata
 * di rete non autorizzata venga mai effettuata (ne' /api/conversations, ne' /api/search,
 * ne' stream server).
 */
export async function executeChatRoutePlan(params: {
  input: ChatRouteInput;
  activeConvId: string | null;
  deps: RoutedExecutionDeps;
}): Promise<RoutedExecutionResult> {
  const { input, activeConvId, deps } = params;
  const decision = decideChatRoute(input);

  if (decision.target === 'blocked') {
    return decision.requiresConfirmation
      ? { status: 'needs_confirmation', decision }
      : { status: 'blocked', decision };
  }

  if (decision.target === 'device') {
    const convId = activeConvId || `local-conv-${Date.now()}`;
    const webCtx = decision.allowWebContextFetch ? await deps.fetchWebContext(input.text) : '';
    const localPrompt = buildLocalUserPrompt(input.text, input.attachments);
    const output = await deps.runLocalLlm(localPrompt, webCtx);
    return { status: 'executed_device', decision, output, convId };
  }

  const convId = activeConvId || (await deps.createConversation());
  await deps.openServerStream(convId, input.text);
  return { status: 'executed_server', decision, convId };
}
