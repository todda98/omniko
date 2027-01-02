import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { registerBackHandler, triggerAppBack } from '../src/lib/backNavigation.ts';
import { getNavBackTarget } from '../src/lib/navigation.ts';
import {
  createTabHistory,
  peekTabBackTarget,
  popTabHistory,
  pushTabHistory,
  syncTabHistoryToPopState,
} from '../src/lib/tabHistory.ts';

test('R1: chat -> profile -> journal -> back returns to profile without double-back or navigation loop', () => {
  const s0 = createTabHistory('chat');
  assert.equal(peekTabBackTarget(s0), null);

  const s1 = pushTabHistory(s0, 'profile');
  assert.equal(s1.current, 'profile');
  assert.deepEqual(s1.stack, ['chat']);
  assert.equal(s1.browserDepth, 1);
  assert.equal(peekTabBackTarget(s1), 'chat');

  const s2 = pushTabHistory(s1, 'journal');
  assert.equal(s2.current, 'journal');
  assert.deepEqual(s2.stack, ['chat', 'profile']);
  assert.equal(s2.browserDepth, 2);
  assert.equal(peekTabBackTarget(s2), 'profile');

  // HeaderBar / in-app back from journal -> profile
  const back1 = popTabHistory(s2);
  assert.equal(back1.target, 'profile');
  assert.equal(back1.poppedFromStack, true);
  assert.equal(back1.nextState.current, 'profile');
  assert.deepEqual(back1.nextState.stack, ['chat']);
  assert.equal(back1.nextState.browserDepth, 1);
  assert.ok(!back1.nextState.stack.includes('journal'));

  // Asynchronous popstate fired by window.history.back() is a clean no-op
  const syncedAfterHistoryBack = syncTabHistoryToPopState(back1.nextState, 'profile', 1);
  assert.deepEqual(syncedAfterHistoryBack, back1.nextState);

  // Next Browser Back immediately lands on 'chat' on the first press
  const afterSecondBrowserBack = syncTabHistoryToPopState(syncedAfterHistoryBack, 'chat', 0);
  assert.equal(afterSecondBrowserBack.current, 'chat');
  assert.deepEqual(afterSecondBrowserBack.stack, []);
  assert.equal(afterSecondBrowserBack.browserDepth, 0);
});

test('R1: direct browser back from profile -> journal lands cleanly on profile with no loop', () => {
  let state = createTabHistory('profile');
  state = pushTabHistory(state, 'journal');
  assert.equal(peekTabBackTarget(state), 'profile');

  const afterBrowserBack = syncTabHistoryToPopState(state, 'profile', 0);
  assert.equal(afterBrowserBack.current, 'profile');
  assert.deepEqual(afterBrowserBack.stack, []);
  assert.equal(afterBrowserBack.browserDepth, 0);

  // Must not push 'journal' back onto stack
  assert.equal(peekTabBackTarget(afterBrowserBack), getNavBackTarget('profile'));
});

test('R1: direct load on journal (empty stack) falls back to static NAV_ROUTES parent (apps)', () => {
  const direct = createTabHistory('journal');
  assert.equal(getNavBackTarget('journal'), 'apps');
  assert.equal(peekTabBackTarget(direct), 'apps');

  const popped = popTabHistory(direct);
  assert.equal(popped.target, 'apps');
  assert.equal(popped.poppedFromStack, false);
  assert.equal(popped.nextState.current, 'apps');
  assert.deepEqual(popped.nextState.stack, []);
  assert.equal(popped.nextState.browserDepth, 0);

  // From apps (parent === null), popTabHistory falls back to chat, then null at chat
  const poppedFromApps = popTabHistory(popped.nextState);
  assert.equal(poppedFromApps.target, 'chat');
  assert.equal(poppedFromApps.poppedFromStack, false);

  const poppedAtChat = popTabHistory(poppedFromApps.nextState);
  assert.equal(poppedAtChat.target, null);
  assert.equal(poppedAtChat.poppedFromStack, false);
});

test('R1: repeated navigation to same tab is a no-op and maxDepth caps stack', () => {
  let s = createTabHistory('chat');
  const same = pushTabHistory(s, 'chat');
  assert.equal(same, s);

  s = pushTabHistory(s, 'profile', 2);
  s = pushTabHistory(s, 'journal', 2);
  s = pushTabHistory(s, 'calendar', 2);
  assert.equal(s.current, 'calendar');
  assert.deepEqual(s.stack, ['profile', 'journal']);
  assert.equal(s.browserDepth, 3);
});

test('R1: syncTabHistoryToPopState handles depth re-sync after overlay close and multi-step jump without mangling stack', () => {
  // chat -> profile -> chat, then overlay closed on chat re-pushed depth to 3, then depth sync + back to profile
  let s = createTabHistory('chat');
  s = pushTabHistory(s, 'profile');
  s = pushTabHistory(s, 'chat');
  assert.deepEqual(s.stack, ['chat', 'profile']);

  const resyncedSameTab = syncTabHistoryToPopState({ ...s, browserDepth: 3 }, 'chat', 2);
  assert.equal(resyncedSameTab.current, 'chat');
  assert.deepEqual(resyncedSameTab.stack, ['chat', 'profile']);
  assert.equal(resyncedSameTab.browserDepth, 2);

  const backToProfile = syncTabHistoryToPopState(resyncedSameTab, 'profile', 1);
  assert.equal(backToProfile.current, 'profile');
  assert.deepEqual(backToProfile.stack, ['chat']);
  assert.equal(backToProfile.browserDepth, 1);

  // Jumping back to an earlier entry in stack (e.g. journal -> chat skipping profile) slices stack up to that entry
  const atJournal = pushTabHistory(backToProfile, 'journal');
  assert.deepEqual(atJournal.stack, ['chat', 'profile']);
  const jumped = syncTabHistoryToPopState(atJournal, 'chat', 0);
  assert.equal(jumped.current, 'chat');
  assert.deepEqual(jumped.stack, []);
  assert.equal(jumped.browserDepth, 0);
});

test('R1: triggerAppBack({ minPriority: 21 }) runs overlay/iframe handlers without triggering priority 20 tab back', () => {
  let tabBackCalls = 0;
  let overlayCalls = 0;
  let iframeCalls = 0;

  const unregTab = registerBackHandler(20, () => {
    tabBackCalls += 1;
    return true;
  });
  const unregOverlay = registerBackHandler(95, () => {
    overlayCalls += 1;
    return false;
  });
  const unregIframe = registerBackHandler(100, () => {
    iframeCalls += 1;
    return true;
  });

  try {
    // High-priority filter skips priority 20 even if overlay/iframe handlers decline
    assert.equal(triggerAppBack({ minPriority: 21 }), true);
    assert.equal(iframeCalls, 1);
    assert.equal(overlayCalls, 0);
    assert.equal(tabBackCalls, 0);

    // Without iframe, overlay at 95 runs; if it returns false, priority 20 is NOT invoked under minPriority: 21
    unregIframe();
    assert.equal(triggerAppBack({ minPriority: 21 }), false);
    assert.equal(overlayCalls, 1);
    assert.equal(tabBackCalls, 0);

    // Zero-arg triggerAppBack() still falls through to priority 20
    assert.equal(triggerAppBack(), true);
    assert.equal(tabBackCalls, 1);
  } finally {
    unregIframe();
    unregOverlay();
    unregTab();
  }
});

test('R1 wiring check: App.tsx & HeaderBar.tsx wire tabHistory, minPriority popstate guard, and eliminate raw setActiveTab', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const appSrc = fs.readFileSync(path.resolve(here, '../src/App.tsx'), 'utf8');
  const headerSrc = fs.readFileSync(path.resolve(here, '../src/components/HeaderBar.tsx'), 'utf8');

  assert.ok(appSrc.includes('createTabHistory'), 'App.tsx must initialize state via createTabHistory');
  assert.ok(appSrc.includes('pushTabHistory'), 'App.tsx must push transitions via pushTabHistory');
  assert.ok(appSrc.includes('peekTabBackTarget(tabHistory)'), 'App.tsx must pass peekTabBackTarget(tabHistory) to HeaderBar');
  assert.ok(appSrc.includes('popTabHistory'), 'App.tsx must pop via popTabHistory');
  assert.ok(appSrc.includes('syncTabHistoryToPopState'), 'App.tsx must sync browser popstate via syncTabHistoryToPopState');
  assert.ok(appSrc.includes('triggerAppBack({ minPriority: 21 })'), 'App.tsx onPopState must filter overlays via minPriority: 21');
  assert.ok(appSrc.includes('window.history.back()'), 'App.tsx handleBackStep must sync browser cursor via window.history.back()');
  assert.ok(
    appSrc.includes('handleBackStep({ syncBrowserHistory: false })'),
    'App.tsx onPopState fallback for !isAppTab(next) must disable syncBrowserHistory to avoid double window.history.back()',
  );
  assert.ok(!/\bsetActiveTab\s*\(/.test(appSrc), 'App.tsx must not contain raw setActiveTab(...) calls');

  assert.ok(headerSrc.includes('backTargetOverride?: AppTab | null'), 'HeaderBarProps must accept backTargetOverride');
  assert.ok(headerSrc.includes('onBack?: () => void'), 'HeaderBarProps must accept onBack');
  assert.ok(headerSrc.includes('if (onBack) onBack()'), 'HeaderBar back button must invoke onBack when provided');
});

test('R1: syncTabHistoryToPopState handles browser Forward navigation without duplicating consecutive tabs or exceeding maxDepth', () => {
  let s = createTabHistory('chat');
  // Forward from chat (0) -> profile (1) -> journal (2)
  s = syncTabHistoryToPopState(s, 'profile', 1);
  assert.equal(s.current, 'profile');
  assert.deepEqual(s.stack, ['chat']);
  assert.equal(s.browserDepth, 1);

  s = syncTabHistoryToPopState(s, 'journal', 2);
  assert.equal(s.current, 'journal');
  assert.deepEqual(s.stack, ['chat', 'profile']);
  assert.equal(s.browserDepth, 2);
  assert.equal(peekTabBackTarget(s), 'profile');

  // Same-tab forward depth jump must not duplicate current tab onto stack
  const sameTabFwd = syncTabHistoryToPopState(s, 'journal', 3);
  assert.equal(sameTabFwd.current, 'journal');
  assert.deepEqual(sameTabFwd.stack, ['chat', 'profile']);
  assert.equal(sameTabFwd.browserDepth, 3);
});

test('R1: onPopState !isAppTab fallback does not double-pop window.history.back()', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const appSrc = fs.readFileSync(path.resolve(here, '../src/App.tsx'), 'utf8');

  const handleBackMatch = appSrc.match(/const handleBackStep = useCallback\(([\s\S]*?)\n  \}, \[applyTabHistory\]\);/);
  assert.ok(handleBackMatch, 'Could not locate handleBackStep in App.tsx');
  assert.match(handleBackMatch[1], /syncBrowserHistory\s*&&\s*res\.poppedFromStack\s*&&\s*prevDepth\s*>\s*0/);
  assert.match(handleBackMatch[1], /window\.history\.replaceState\(\{\s*tab:\s*res\.target,\s*depth:\s*res\.nextState\.browserDepth\s*\}/);

  const onPopStateMatch = appSrc.match(/const onPopState = \(ev: PopStateEvent\) => \{([\s\S]*?)\n    \};/);
  assert.ok(onPopStateMatch, 'Could not locate onPopState in App.tsx');
  assert.match(
    onPopStateMatch[1],
    /if\s*\(isAppTab\(next\)\)\s*\{[\s\S]*?\}\s*else\s*\{\s*handleBackStep\(\{\s*syncBrowserHistory:\s*false\s*\}\);\s*\}/,
  );
});
