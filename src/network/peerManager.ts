import {
  NetworkPlayerState,
  PeerDataConnection,
  PeerInstance,
  PeerMessage,
  RoomStatus,
  RoundPhase,
} from '../types/game';

const ROOM_PREFIX = 'monketag-web-';

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';
  if (cleaned.startsWith('TAG-')) return cleaned;
  if (/^\d{4}$/.test(cleaned)) return `TAG-${cleaned}`;
  return cleaned;
}

export function generateRoomCode(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `TAG-${num}`;
}

export interface RoundEventPayload {
  phase: RoundPhase;
  infectedIds: string[];
  lastSurvivorName: string;
  victoryCountdown: number;
  roundTimeSeconds: number;
}

export class PeerMultiplayerManager {
  private peer: PeerInstance | null = null;
  private connections = new Map<string, PeerDataConnection>();
  private remotePlayers = new Map<string, NetworkPlayerState>();

  private localId = `p_${Math.random().toString(36).slice(2, 9)}`;
  private localName = 'Monke';
  private localColor = '#7c4a2d';
  private localIsLava = false;

  private status: RoomStatus = {
    state: 'idle',
    roomCode: '',
    isHost: false,
    peerCount: 0,
    error: null,
  };

  private onStatusChange: ((status: RoomStatus) => void) | null = null;
  private onRemotePlayersChange:
    | ((players: Map<string, NetworkPlayerState>) => void)
    | null = null;
  private onTagEvent: ((victimId: string, taggerId: string) => void) | null = null;
  private onRoundEvent: ((payload: RoundEventPayload) => void) | null = null;

  public getLocalId(): string {
    return this.localId;
  }

  public getStatus(): RoomStatus {
    return { ...this.status };
  }

  public getRemotePlayers(): Map<string, NetworkPlayerState> {
    return this.remotePlayers;
  }

  public setCallbacks(cbs: {
    onStatusChange?: (status: RoomStatus) => void;
    onRemotePlayersChange?: (players: Map<string, NetworkPlayerState>) => void;
    onTagEvent?: (victimId: string, taggerId: string) => void;
    onRoundEvent?: (payload: RoundEventPayload) => void;
  }): void {
    if (cbs.onStatusChange !== undefined) this.onStatusChange = cbs.onStatusChange;
    if (cbs.onRemotePlayersChange !== undefined)
      this.onRemotePlayersChange = cbs.onRemotePlayersChange;
    if (cbs.onTagEvent !== undefined) this.onTagEvent = cbs.onTagEvent;
    if (cbs.onRoundEvent !== undefined) this.onRoundEvent = cbs.onRoundEvent;
  }

  public updateLocalMeta(name: string, color: string, isLava: boolean): void {
    this.localName = name;
    this.localColor = color;
    this.localIsLava = isLava;
  }

  private updateStatus(partial: Partial<RoomStatus>): void {
    this.status = {
      ...this.status,
      ...partial,
      peerCount: this.remotePlayers.size,
    };
    if (this.onStatusChange) {
      this.onStatusChange({ ...this.status });
    }
  }

  public hostRoom(name: string, color: string): string {
    this.disconnect();
    this.localName = name;
    this.localColor = color;

    if (!window.Peer) {
      this.updateStatus({
        state: 'error',
        error: 'Biblioteca PeerJS não carregou via CDN. Verifique sua conexão.',
      });
      return '';
    }

    const code = generateRoomCode();
    const peerId = `${ROOM_PREFIX}${code}`;

    this.updateStatus({
      state: 'connecting',
      roomCode: code,
      isHost: true,
      error: null,
    });

    const peer = new window.Peer(peerId, { debug: 0 });
    this.peer = peer;

    peer.on('open', (id: unknown) => {
      if (typeof id === 'string') {
        this.localId = id;
      }
      this.updateStatus({
        state: 'hosting',
        roomCode: code,
        isHost: true,
        error: null,
      });
    });

    peer.on('connection', (conn: unknown) => {
      const dataConn = conn as PeerDataConnection;
      this.setupConnection(dataConn);
    });

    peer.on('error', (err: unknown) => {
      const e = err as { type?: string; message?: string };
      const msg =
        e?.type === 'unavailable-id'
          ? 'Código em uso, tente criar outra sala.'
          : e?.message || 'Erro de conexão P2P.';
      this.updateStatus({ state: 'error', error: msg });
    });

    return code;
  }

  public joinRoom(rawCode: string, name: string, color: string): void {
    this.disconnect();
    this.localName = name;
    this.localColor = color;

    const code = normalizeRoomCode(rawCode);
    if (!code) {
      this.updateStatus({ state: 'error', error: 'Digite um código de sala válido.' });
      return;
    }

    if (!window.Peer) {
      this.updateStatus({
        state: 'error',
        error: 'Biblioteca PeerJS não carregou via CDN. Verifique sua conexão.',
      });
      return;
    }

    this.updateStatus({
      state: 'connecting',
      roomCode: code,
      isHost: false,
      error: null,
    });

    const peer = new window.Peer(undefined, { debug: 0 });
    this.peer = peer;

    peer.on('open', (id: unknown) => {
      if (typeof id === 'string') this.localId = id;
      const targetPeerId = `${ROOM_PREFIX}${code}`;
      const conn = peer.connect(targetPeerId, { reliable: false });
      this.setupConnection(conn);
    });

    peer.on('error', (err: unknown) => {
      const e = err as { type?: string; message?: string };
      const msg =
        e?.type === 'peer-unavailable'
          ? `Sala ${code} não encontrada. Verifique o código.`
          : e?.message || 'Não foi possível entrar na sala.';
      this.updateStatus({ state: 'error', error: msg });
    });
  }

  private setupConnection(conn: PeerDataConnection): void {
    conn.on('open', () => {
      this.connections.set(conn.peer, conn);
      if (!this.status.isHost) {
        this.updateStatus({ state: 'connected', error: null });
      }
      // Introduce self
      this.sendTo(conn, {
        type: 'hello',
        senderId: this.localId,
        payload: {
          id: this.localId,
          name: this.localName,
          color: this.localColor,
          isLava: this.localIsLava,
        },
      });
    });

    conn.on('data', (raw: unknown) => {
      const msg = raw as PeerMessage;
      if (!msg || !msg.type) return;
      this.handleMessage(conn, msg);
    });

    conn.on('close', () => {
      this.connections.delete(conn.peer);
      // Remove any player mapped to this peer connection
      for (const [pid, pState] of this.remotePlayers.entries()) {
        if (pid === conn.peer || pState.id === conn.peer) {
          this.remotePlayers.delete(pid);
        }
      }
      if (this.status.isHost) {
        this.broadcast({
          type: 'peer_left',
          senderId: this.localId,
          payload: { id: conn.peer },
        });
      }
      this.updateStatus({});
      this.onRemotePlayersChange?.(this.remotePlayers);
    });
  }

  private handleMessage(conn: PeerDataConnection, msg: PeerMessage): void {
    switch (msg.type) {
      case 'hello': {
        const info = msg.payload as {
          id: string;
          name: string;
          color: string;
          isLava: boolean;
        };
        const existing = this.remotePlayers.get(info.id);
        this.remotePlayers.set(info.id, {
          id: info.id,
          name: info.name,
          color: info.color,
          isLava: info.isLava,
          pos: existing?.pos || [0, 1.5, 14],
          yaw: existing?.yaw || 0,
          pitch: existing?.pitch || 0,
          leftHand: existing?.leftHand || [-0.4, 1.2, 13.6],
          rightHand: existing?.rightHand || [0.4, 1.2, 13.6],
        });
        this.updateStatus({});
        this.onRemotePlayersChange?.(this.remotePlayers);

        if (this.status.isHost) {
          // Send existing peers snapshot to newcomer
          const allPlayers: NetworkPlayerState[] = [];
          this.remotePlayers.forEach((p) => {
            if (p.id !== info.id) allPlayers.push(p);
          });
          this.sendTo(conn, {
            type: 'world_snapshot',
            senderId: this.localId,
            payload: { players: allPlayers },
          });
          // Announce newcomer to everyone else
          this.broadcastExcept(conn.peer, msg);
        }
        break;
      }

      case 'world_snapshot': {
        const data = msg.payload as { players: NetworkPlayerState[] };
        for (const p of data.players) {
          if (p.id !== this.localId) {
            this.remotePlayers.set(p.id, p);
          }
        }
        this.updateStatus({});
        this.onRemotePlayersChange?.(this.remotePlayers);
        break;
      }

      case 'state': {
        const p = msg.payload as NetworkPlayerState;
        if (p.id !== this.localId) {
          this.remotePlayers.set(p.id, p);
        }
        // Host relays state updates to other peers
        if (this.status.isHost) {
          this.broadcastExcept(conn.peer, msg);
        }
        break;
      }

      case 'tag_event': {
        const { victimId, taggerId } = msg.payload as {
          victimId: string;
          taggerId: string;
        };
        const victim = this.remotePlayers.get(victimId);
        if (victim) victim.isLava = true;
        this.onTagEvent?.(victimId, taggerId);
        if (this.status.isHost) {
          this.broadcastExcept(conn.peer, msg);
        }
        break;
      }

      case 'round_event': {
        const payload = msg.payload as RoundEventPayload;
        this.onRoundEvent?.(payload);
        break;
      }

      case 'peer_left': {
        const { id } = msg.payload as { id: string };
        this.remotePlayers.delete(id);
        this.updateStatus({});
        this.onRemotePlayersChange?.(this.remotePlayers);
        break;
      }
    }
  }

  public sendLocalState(state: Omit<NetworkPlayerState, 'id'>): void {
    if (this.connections.size === 0) return;
    const msg: PeerMessage = {
      type: 'state',
      senderId: this.localId,
      payload: { id: this.localId, ...state },
    };
    this.broadcast(msg);
  }

  public sendTagEvent(victimId: string, taggerId: string): void {
    const msg: PeerMessage = {
      type: 'tag_event',
      senderId: this.localId,
      payload: { victimId, taggerId },
    };
    this.broadcast(msg);
  }

  public sendRoundEvent(payload: RoundEventPayload): void {
    if (!this.status.isHost) return;
    this.broadcast({
      type: 'round_event',
      senderId: this.localId,
      payload,
    });
  }

  private sendTo(conn: PeerDataConnection, msg: PeerMessage): void {
    if (conn.open) {
      conn.send(msg);
    }
  }

  private broadcast(msg: PeerMessage): void {
    this.connections.forEach((conn) => {
      if (conn.open) conn.send(msg);
    });
  }

  private broadcastExcept(excludePeerId: string, msg: PeerMessage): void {
    this.connections.forEach((conn) => {
      if (conn.peer !== excludePeerId && conn.open) conn.send(msg);
    });
  }

  public disconnect(): void {
    this.connections.forEach((c) => c.close());
    this.connections.clear();
    this.remotePlayers.clear();
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.updateStatus({
      state: 'idle',
      roomCode: '',
      isHost: false,
      error: null,
    });
    this.onRemotePlayersChange?.(this.remotePlayers);
  }
}
