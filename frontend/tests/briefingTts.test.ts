import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  formatBriefingForSpeech,
  latexToSpeech,
  stripMarkdownForSpeech,
} from '../src/lib/ttsPlayer.ts';

const FORBIDDEN_TOKENS = ['_', '*', '#', '`', '---', '[', ']', '|', '·', '~'];

function assertCleanSpeech(text: string): void {
  assert.ok(text.trim().length > 0, 'Expected non-empty speech text');
  for (const tok of FORBIDDEN_TOKENS) {
    assert.equal(text.includes(tok), false, `Found forbidden token ${JSON.stringify(tok)} in ${JSON.stringify(text)}`);
  }
  assert.equal(text.includes('morning_deep_work'), false);
  assert.equal(text.includes('active_block_then_light_admin'), false);
  assert.equal(text.includes('low_friction_maintenance'), false);
  assert.equal(text.includes('https://'), false);
  assert.equal(text.includes('http://'), false);
}

test('formatBriefingForSpeech (EN): strips formatting symbols, normalizes enums, and adds natural pauses', () => {
  const raw = [
    '## Morning Briefing · 07:30 — Executive',
    '',
    'Good morning — open [Agenda](https://omniko.local/cal?tab=1_2) and check `custom_flag_name` at 18.5°C.',
    '',
    '### Energy & Readiness',
    '- **Envelope:** 60/100 · **Readiness:** 65/100 | **Temp:** -5°C',
    '- *Strategy:* low-friction pacing for `morning_deep_work`',
    '',
    '### Preparation Steps',
    '- [high] Bring waterproof jacket',
    '- [medium] Pack charger',
    '- [low] Review notes',
    '',
    '### Top Priorities',
    '1. Finish **quarterly_report** draft',
    '2) Call _Elena_ about espresso',
    '',
    '```ts',
    'const debug_only = true;',
    '```',
    '',
    '---',
    'Window: active_block_then_light_admin & low_friction_maintenance · https://example.com/brief 🌤️🔥',
  ].join('\n');

  const out = formatBriefingForSpeech(raw, 'en');
  assertCleanSpeech(out);

  assert.ok(out.includes('07:30'));
  assert.ok(out.includes('18.5°C'));
  assert.ok(out.includes('60/100'));
  assert.ok(out.includes('65/100'));
  assert.ok(out.includes('-5°C'));
  assert.ok(out.includes('low-friction'));

  assert.ok(out.includes('Morning Briefing, 07:30, Executive.'));
  assert.ok(out.includes('Energy and Readiness.'));
  assert.ok(out.includes('Preparation Steps.'));
  assert.ok(out.includes('High priority: Bring waterproof jacket.'));
  assert.ok(out.includes('Medium priority: Pack charger.'));
  assert.ok(out.includes('Low priority: Review notes.'));
  assert.ok(out.includes('1, Finish quarterly report draft.'));
  assert.ok(out.includes('2, Call Elena about espresso.'));
  assert.ok(out.includes('Code block omitted.'));
  assert.ok(out.includes('morning deep work'));
  assert.ok(out.includes('active focus block followed by light admin'));
  assert.ok(out.includes('low-friction maintenance'));
  assert.ok(out.includes('custom flag name'));
  assert.ok(out.includes('Agenda'));
  assert.ok(out.includes('link'));

  // Idempotency
  assert.equal(formatBriefingForSpeech(out, 'en'), out);
});

test('formatBriefingForSpeech (IT): strips formatting symbols, normalizes enums, and adds natural pauses', () => {
  const raw = [
    '## Briefing Mattutino · 07:30 — Strategia',
    '',
    '### Energia & Prontezza',
    '- **Envelope:** 72/100 · **Prontezza:** 80/100 · 18.5°C',
    '- [high] Verifica `piano_giornaliero`',
    '- [medium] Controlla [Agenda](https://omniko.local/cal)',
    '- [low] Leggi note su _smart_casual_',
    '',
    '1. Sessione **morning_deep_work**',
    '2) Poi active_block_then_light_admin',
    '',
    '```bash',
    'echo test_code',
    '```',
    '---',
    'Stato: on_track | Ripresa: warming_up | Attenzione: drifting | Pausa: resting',
  ].join('\n');

  const out = formatBriefingForSpeech(raw, 'it');
  assertCleanSpeech(out);

  assert.ok(out.includes('07:30'));
  assert.ok(out.includes('72/100'));
  assert.ok(out.includes('18.5°C'));
  assert.ok(out.includes('Energia e Prontezza.'));
  assert.ok(out.includes('Priorità alta: Verifica piano giornaliero.'));
  assert.ok(out.includes('Priorità media: Controlla Agenda.'));
  assert.ok(out.includes('Priorità bassa: Leggi note su smart casual.'));
  assert.ok(out.includes('Blocco di codice omesso.'));
  assert.ok(out.includes('lavoro concentrato al mattino'));
  assert.ok(out.includes('blocco attivo seguito da attività leggere'));
  assert.ok(out.includes('in linea'));
  assert.ok(out.includes('in ripresa'));
  assert.ok(out.includes('da riprendere'));
  assert.ok(out.includes('a riposo'));
  assert.ok(out.includes('1, Sessione lavoro concentrato al mattino.'));
  assert.ok(out.includes('2, Poi blocco attivo seguito da attività leggere.'));

  // Idempotency
  assert.equal(formatBriefingForSpeech(out, 'it'), out);
});

test('formatBriefingForSpeech handles empty and whitespace-only strings', () => {
  assert.equal(formatBriefingForSpeech('', 'en'), '');
  assert.equal(formatBriefingForSpeech('   \n\t  ', 'it'), '');
});

test('formatBriefingForSpeech cleans punctuation-only parens and inline separator chains idempotently', () => {
  for (const lang of ['en', 'it'] as const) {
    for (const sample of [
      'Check (---) and ( · ) at 07:30',
      'A | --- | B --- | --- C',
      '| Col1 | Col2 |\n| --- | --- |\n| val_1 | val_2 |',
    ]) {
      const p1 = formatBriefingForSpeech(sample, lang);
      const p2 = formatBriefingForSpeech(p1, lang);
      assert.equal(p1.includes('..'), false);
      assert.equal(p1.includes('(,'), false);
      assert.equal(p1.endsWith(','), false);
      assert.equal(p1, p2);
    }
    assert.equal(formatBriefingForSpeech('Check (---) and ( · ) at 07:30', lang), 'Check and at 07:30');
  }
});

test('stripMarkdownForSpeech supports EN/IT languages and preserves 1-arg compatibility', () => {
  const sample = '### Total\nEarned $75.66 and formula $\\frac{x^2}{y}$ with `my_token`.';
  const en1Arg = stripMarkdownForSpeech(sample);
  const en2Arg = stripMarkdownForSpeech(sample, 'en');
  const it2Arg = stripMarkdownForSpeech(sample, 'it');

  assert.equal(en1Arg, en2Arg);
  assertCleanSpeech(en2Arg);
  assertCleanSpeech(it2Arg);

  assert.ok(en2Arg.includes('dollars'));
  assert.ok(en2Arg.includes('over'));
  assert.ok(en2Arg.includes('squared'));
  assert.ok(it2Arg.includes('dollari'));
  assert.ok(it2Arg.includes('fratto'));
  assert.ok(it2Arg.includes('al quadrato'));

  assert.ok(latexToSpeech('\\sqrt{9}', 'en').includes('square root of'));
  assert.ok(latexToSpeech('\\sqrt{9}', 'it').includes('radice'));
});

test('BriefingBanner.tsx and ttsPlayer.ts wiring checks', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const bannerSrc = fs.readFileSync(path.resolve(here, '../src/components/BriefingBanner.tsx'), 'utf8');
  const ttsPlayerSrc = fs.readFileSync(path.resolve(here, '../src/lib/ttsPlayer.ts'), 'utf8');

  assert.match(bannerSrc, /import\s*\{[^}]*formatBriefingForSpeech[^}]*\}\s*from\s*'\.\.\/lib\/ttsPlayer'/);
  assert.match(bannerSrc, /briefing\.spoken_script\s*\|\|\s*briefing\.text_md/);
  assert.match(bannerSrc, /formatBriefingForSpeech\(/);
  assert.match(bannerSrc, /new SpeechSynthesisUtterance\(speechText\)/);
  assert.match(bannerSrc, /useEffect\(\(\)\s*=>\s*\(\)\s*=>\s*stopAudio\(\),\s*\[\]\)/);

  assert.match(ttsPlayerSrc, /utter\.lang\s*=\s*effLang\s*===\s*'it'\s*\?\s*'it-IT'\s*:\s*'en-US'/);
  assert.doesNotMatch(ttsPlayerSrc, /utter\.lang\s*=\s*'it-IT'\s*;/);
});
