export type Presence = 'OFFLINE' | 'ONLINE' | 'PAUSED' | 'BUSY';
export type ChannelState = 'LIVE' | 'RECOVERING' | 'DOWN';
export type Link = 'connecting' | 'live' | 'recovering';

export interface Msg {
  id: string;
  dir: 'in' | 'out' | 'sys';
  text: string;
  ts: string;
  status?: 'QUEUED' | 'SENT' | 'LOST' | 'FAILED';
  /** Typed here, not yet confirmed by the server. */
  pending?: boolean;
  /** The id this app made up so a repeated send is recognised. */
  clientMsgId?: string;
  reason?: string;
}

export interface Sess {
  id: string;
  clientName: string;
  market?: string;
  /** The kind of marketplace the chat runs on, for example 'mock-nebula'. Automatic reply exists only on the simulated one. */
  channel?: string;
  state: 'ACTIVE' | 'OVER' | 'ENDED';
  startedAt: string;
  endAt: string;
  packMs: number;
  overReason?: string | null;
  messages: Msg[];
  typing: boolean;
  warned: number;
}

export interface Offer {
  sessionId: string;
  clientName: string;
  market?: string;
  clientHint: string;
  offerExpiresAt: string;
}

export interface Toast {
  id: number;
  kind: 'info' | 'warn' | 'bad';
  text: string;
}

export interface State {
  me: { id: string; name: string } | null;
  presence: Presence;
  channel: ChannelState;
  link: Link;
  lastSeq: number;
  clockOffsetMs: number;
  offers: Offer[];
  passed: string[]; // requests this advisor chose to pass on (hidden here only)
  sessions: Record<string, Sess>;
  selected: string | null;
  toasts: Toast[];
  instructions: Record<string, { version: number; content: string }>;
}

export const initialState: State = {
  me: null,
  presence: 'OFFLINE',
  channel: 'LIVE',
  link: 'connecting',
  lastSeq: 0,
  clockOffsetMs: 0,
  offers: [],
  passed: [],
  sessions: {},
  selected: null,
  toasts: [],
  instructions: {},
};
