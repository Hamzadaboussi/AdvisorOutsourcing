import { useSyncExternalStore } from 'react';
import { Action, reducer } from './reducer';
import { initialState, State } from './types';

type Listener = () => void;

export class Store {
  private state: State = initialState;
  private listeners = new Set<Listener>();
  getState = () => this.state;
  dispatch = (a: Action) => {
    this.state = reducer(this.state, a);
    this.listeners.forEach((l) => l());
  };
  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
}

/** The whole state; derive what you need with useMemo. (Picking derived values here would never be stable.) */
export function useAppState(store: Store): State {
  return useSyncExternalStore(store.subscribe, store.getState);
}
