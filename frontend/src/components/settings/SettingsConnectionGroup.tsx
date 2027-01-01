import React from 'react';
import { useI18n } from '../../lib/i18n';

/**
 * Wrapper strutturale per la sezione Connessione estratta da SettingsView (OL-16).
 * Mantiene immutati chiavi, valori e componenti esistenti consentendo
 * isolamento progressivo e navigazione per gruppo.
 */
export function SettingsConnectionGroup({ children }: { children: React.ReactNode }) {
  const { L } = useI18n();
  return (
    <section aria-label={L('Impostazioni Connessione', 'Connection Settings')} className="space-y-4">
      <div className="flex items-center justify-between px-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          {L('Connessione', 'Connection')}
        </span>
      </div>
      {children}
    </section>
  );
}
