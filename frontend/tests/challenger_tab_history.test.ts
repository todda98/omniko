import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createTabHistory,
  peekTabBackTarget,
  popTabHistory,
  pushTabHistory,
  syncTabHistoryToPopState,
} from '../src/lib/tabHistory.ts';

test('Challenger R1: browser Forward popstate preserves prior tab in stack for HeaderBar back', () => {
  // chat -> profile -> journal -> back -> back -> forward -> forward
  let s = createTabHistory('chat');
  s = pushTabHistory(s, 'profile');
  s = pushTabHistory(s, 'journal');

  const b1 = popTabHistory(s);
  assert.equal(b1.target, 'profile');
  const b2 = popTabHistory(b1.nextState);
  assert.equal(b2.target, 'chat');
  assert.equal(b2.nextState.browserDepth, 0);

  // Browser Forward to profile (depth=1), then journal (depth=2)
  const f1 = syncTabHistoryToPopState(b2.nextState, 'profile', 1);
  assert.equal(f1.current, 'profile');
  assert.equal(peekTabBackTarget(f1), 'chat');

  const f2 = syncTabHistoryToPopState(f1, 'journal', 2);
  assert.equal(f2.current, 'journal');
  assert.equal(peekTabBackTarget(f2), 'profile');
});
