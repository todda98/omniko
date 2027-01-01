import React from 'react';
import { useI18n } from '../../lib/i18n';

/**
 * Wrapper strutturale per la sezione Modelli estratta da SettingsView (OL-16).
 * Mantiene immutati formato e valori delle preferenze salvate.
 */
export function SettingsModelsGroup({ children }: { children: React.ReactNode }) {
  const { L } = useI18n();
  return (
    <section aria-label={L('Impostazioni Modelli', 'Model Settings')} className="space-y-4">
      <div className="flex items-center justify-between px-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          {L('Modelli e inferenza', 'Models & Inference')}
        </span>
      </div>
      {children}
    </section>
  );
}
