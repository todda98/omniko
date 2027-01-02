import assert from 'node:assert/strict';
import test from 'node:test';

import { formatBriefingForSpeech } from '../src/lib/ttsPlayer.ts';

test('Challenger R2: formatBriefingForSpeech collapses table/piped HRs cleanly and stays idempotent', () => {
  const tableMd = '| Col1 | Col2 |\n| --- | --- |\n| val_1 | val_2 |';
  const pass1 = formatBriefingForSpeech(tableMd, 'en');
  const pass2 = formatBriefingForSpeech(pass1, 'en');

  assert.equal(pass1.includes('..'), false, `Double dot survived in ${JSON.stringify(pass1)}`);
  assert.equal(pass1, pass2, `Not idempotent: ${JSON.stringify(pass1)} !== ${JSON.stringify(pass2)}`);

  const pipedHr = 'A | B | C\n--- | --- | ---\n1 | 2 | 3';
  const p1 = formatBriefingForSpeech(pipedHr, 'it');
  const p2 = formatBriefingForSpeech(p1, 'it');
  assert.equal(p1.includes('..'), false, `Double dot survived in ${JSON.stringify(p1)}`);
  assert.equal(p1, p2, `Not idempotent: ${JSON.stringify(p1)} !== ${JSON.stringify(p2)}`);
});
