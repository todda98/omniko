import type { AppTab } from '../types.ts';
import { getNavBackTarget } from './navigation.ts';

export interface TabHistoryState {
  current: AppTab;
  stack: AppTab[];
  browserDepth: number;
}

export function createTabHistory(initialTab: AppTab): TabHistoryState {
  return {
    current: initialTab,
    stack: [],
    browserDepth: 0,
  };
}

export function pushTabHistory(
  state: TabHistoryState,
  nextTab: AppTab,
  maxDepth = 40,
): TabHistoryState {
  if (nextTab === state.current) {
    return state;
  }
  const cap = Math.max(0, Math.floor(maxDepth));
  const nextStack = cap === 0 ? [] : [...state.stack, state.current].slice(-cap);
  return {
    current: nextTab,
    stack: nextStack,
    browserDepth: state.browserDepth + 1,
  };
}

export function peekTabBackTarget(state: TabHistoryState): AppTab | null {
  if (state.stack.length > 0) {
    return state.stack[state.stack.length - 1];
  }
  return getNavBackTarget(state.current);
}

export function popTabHistory(state: TabHistoryState): {
  nextState: TabHistoryState;
  target: AppTab | null;
  poppedFromStack: boolean;
} {
  if (state.stack.length > 0) {
    const target = state.stack[state.stack.length - 1];
    return {
      nextState: {
        current: target,
        stack: state.stack.slice(0, -1),
        browserDepth: Math.max(0, state.browserDepth - 1),
      },
      target,
      poppedFromStack: true,
    };
  }
  const parent = getNavBackTarget(state.current);
  if (parent && parent !== state.current) {
    return {
      nextState: {
        current: parent,
        stack: [],
        browserDepth: state.browserDepth,
      },
      target: parent,
      poppedFromStack: false,
    };
  }
  if (state.current !== 'chat') {
    return {
      nextState: {
        current: 'chat',
        stack: [],
        browserDepth: state.browserDepth,
      },
      target: 'chat',
      poppedFromStack: false,
    };
  }
  return {
    nextState: state,
    target: null,
    poppedFromStack: false,
  };
}

export function syncTabHistoryToPopState(
  state: TabHistoryState,
  popTab: AppTab,
  popDepth?: number,
): TabHistoryState {
  if (popTab === state.current && (popDepth === undefined || popDepth === state.browserDepth)) {
    return state;
  }
  const nextDepth =
    typeof popDepth === 'number' && Number.isFinite(popDepth) && popDepth >= 0
      ? Math.floor(popDepth)
      : Math.max(0, state.browserDepth - 1);

  if (typeof popDepth === 'number' && Number.isFinite(popDepth) && popDepth > state.browserDepth) {
    const nextStack =
      popTab === state.current
        ? state.stack
        : [...state.stack, state.current].slice(-40);
    return {
      current: popTab,
      stack: nextStack,
      browserDepth: nextDepth,
    };
  }

  if (popTab === state.current) {
    return {
      current: state.current,
      stack: state.stack,
      browserDepth: nextDepth,
    };
  }
  if (state.stack.length > 0 && state.stack[state.stack.length - 1] === popTab) {
    return {
      current: popTab,
      stack: state.stack.slice(0, -1),
      browserDepth: nextDepth,
    };
  }
  if (state.stack.includes(popTab)) {
    const idx = state.stack.lastIndexOf(popTab);
    return {
      current: popTab,
      stack: state.stack.slice(0, idx),
      browserDepth: nextDepth,
    };
  }
  return {
    current: popTab,
    stack: state.stack,
    browserDepth: nextDepth,
  };
}
