// Types for https://games.bilalguvenc.com/sdk/v1.js
export interface Who { name: string; username: string | null }
export interface Lobby {
  code: string; title: string; detail: string; version: string; visibility: 'public' | 'friends' | 'private'; state: 'waiting' | 'playing';
  players: number; max_players: number; created_at: string; host: Who; friend: boolean; mine: boolean; game: { slug: string; title: string; cover: string };
}
export type Data = unknown;   // anything JSON can carry, or bytes. Bytes arrive as a Uint8Array
export interface SendOptions { fast?: boolean }   // fast: may get lost, never waits. For positions and the like
export interface Player extends Who { id: number; send(data: Data, o?: SendOptions): boolean; close(): void; readonly waiting: number }
export interface Line extends Who { id: number; send(text: string): Promise<unknown>; receive(ms?: number): Promise<string> }
export interface HostOptions {
  maxPlayers?: number; title?: string; detail?: string; visibility?: Lobby['visibility']; state?: Lobby['state']; name?: string;
  signalOnly?: boolean;                 // you have your own network code: you get a 'guest' with send() and receive() for texts, nothing else
  iceServers?: RTCIceServer[];          // your own TURN server, for players behind strict routers
}
export interface Room { readonly code: string; readonly link: string; readonly isHost: boolean; lobby: Lobby; invite(): Promise<'opened' | 'copied'>; close(): void }
export interface HostRoom extends Room {
  readonly players: Player[]; send(data: Data, o?: SendOptions): void;
  update(o: { players?: number; maxPlayers?: number; state?: Lobby['state']; title?: string; detail?: string; visibility?: Lobby['visibility'] }): Promise<Lobby>;
  closeLobby(): void;
  handOver(): string;                   // for games with their own network code: gives the lobby away. Send the key to one player, they call hub.takeOver(key). It is a secret and works once
  on(name: 'player' | 'leave', fn: (p: Player) => void): () => void; on(name: 'update', fn: (lobby: Lobby) => void): () => void;   // update: the player changed the lobby in the overlay
  on(name: 'message', fn: (data: any, from: Player) => void): () => void; on(name: 'guest', fn: (line: Line) => void): () => void; on(name: 'closed', fn: (why: Error) => void): () => void;
}
export interface GuestRoom extends Room { host: Player; send(data: Data, o?: SendOptions): boolean; on(name: 'message', fn: (data: any, from: Player) => void): () => void; on(name: 'closed', fn: (why: Error) => void): () => void }
export interface SignalRoom extends Room { line: Line; on(name: 'closed', fn: (why: Error) => void): () => void }
// EasyQA (easyqa.io) in your own game, if you linked it on the page of the game
export interface EasyQANumbers {
  linked: true; project: string; name: string;                          // its page: https://app.easyqa.io/projects/ and the project
  state: 'ok' | 'refused' | 'closed' | 'silent';                        // not ok: the link has ended, the project is closed for you, no answer. The numbers are the last ones then
  stats: { reports: number | null; crashes: number | null; sessions: number | null; players: number | null; minutes: number | null; crash_free: number | null } | null;   // new feedback, open crashes, and the last 7 days
  stats_at: string | null;
}
export interface EasyQA {
  numbers(): Promise<EasyQANumbers | { linked: false }>;                // new every five minutes
  allow(code: string): Promise<{ ok: true } | { ok: false; why: 'unlinked' | 'old' | 'refused' | 'silent' }>;   // your game asks EasyQA for a sign-in and gives the code here instead of showing it. Not ok: show the code. old = they link it once more on the page of the game
}
export interface Hub {
  readonly inPortal: boolean; readonly online: boolean; readonly player: Who & { signedIn: boolean; id: string | null; owner?: boolean };   // id: of the account, stays when they change their name. null = a guest. owner: they put this game on the site. Only a hint for your menus, never a lock
  readonly canQuit: boolean; quit(): void;                              // only in the Windows app: closes the window of the game. On the web there is no quit, so show the button only when canQuit is true. Save first
  readonly easyqa: EasyQA | null;                                       // only for the owner of the game, null for everybody else. It can come a moment later, with 'player'
  readonly joinCode: string | null;
  on(name: 'player', fn: (p: Hub['player']) => void): () => void;       // somebody signed in or out. On your own page the account arrives a moment after init
  on(name: 'overlay', fn: (open: boolean) => void): () => void;         // stop the game while it is open
  on(name: 'mute', fn: (muted: boolean) => void): () => void;           // silence everything, voices too. Only a game that listens gets the mute button in the bar of the site
  on(name: 'join', fn: (code: string) => void): () => void;             // they pressed Join in the overlay. Without a listener the game starts again with the code
  mute(on: boolean): void;                                              // your game has a mute switch of its own and somebody used it: the button in the bar follows
  overlay(): boolean; readonly hasOverlay: boolean;                     // opens it, like Shift and Tab
  inLobby(code: string | null): void;                                   // only with signalOnly: the lobby this guest is in, null when they leave. The site shows it
  lobbies(o?: { sameVersion?: boolean }): Promise<Lobby[]>; host(o?: HostOptions): Promise<HostRoom>;
  takeOver(key: string, o?: Pick<HostOptions, 'signalOnly' | 'iceServers' | 'name'>): Promise<HostRoom>;   // go on with the lobby of a host who leaves: same code, same link
  join(code: string, o: { signalOnly: true; name?: string }): Promise<SignalRoom>; join(code: string, o?: { iceServers?: RTCIceServer[]; name?: string }): Promise<GuestRoom>;
  unlock(key: string): Promise<boolean>;
}
declare global { interface Window { GamesSDK: { init(o: { game: string; version?: string; name?: string; overlay?: boolean }): Promise<Hub>; home: string; version: 1 } } }
