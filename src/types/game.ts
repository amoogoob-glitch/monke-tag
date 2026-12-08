export type ControlMode = 'pc' | 'vr';
export type PlayMode = 'offline' | 'online';
export type RoundPhase = 'waiting' | 'playing' | 'victory';
export type SurfaceMaterialType = 'grass' | 'wood' | 'stone' | 'bark';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface GameSettings {
  controlMode: ControlMode;
  playMode: PlayMode;
  nickname: string;
  furColor: string;
  botCount: number;
  vrHandTrackingEnabled: boolean;
  vrShowDebugCam: boolean;
  soundEnabled: boolean;
}

export interface ColliderBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  surface: SurfaceMaterialType;
  climbable: boolean;
}

export interface ColliderCylinder {
  id: string;
  x: number;
  z: number;
  radius: number;
  minY: number;
  maxY: number;
  surface: SurfaceMaterialType;
  climbable: boolean;
}

export interface PlayerHudSnapshot {
  isPlaying: boolean;
  isPointerLocked: boolean;
  phase: RoundPhase;
  localIsLava: boolean;
  infectedCount: number;
  totalCount: number;
  roundTimeSeconds: number;
  victoryCountdown: number;
  lastSurvivorName: string;
  handReachTarget: boolean;
  speedMps: number;
  leftHandTouching: boolean;
  rightHandTouching: boolean;
  participants: Array<{
    id: string;
    name: string;
    color: string;
    isLava: boolean;
    isLocal: boolean;
    isBot: boolean;
  }>;
}

export interface SensorStatus {
  gyroSupported: boolean;
  gyroPermission: 'prompt' | 'granted' | 'denied' | 'unsupported';
  cameraStatus: 'idle' | 'starting' | 'active' | 'error';
  cameraError: string | null;
  handsDetected: number;
  isSecureContext: boolean;
}

export interface NetworkPlayerState {
  id: string;
  name: string;
  color: string;
  isLava: boolean;
  pos: [number, number, number];
  yaw: number;
  pitch: number;
  leftHand: [number, number, number];
  rightHand: [number, number, number];
}

export interface PeerMessage {
  type:
    | 'hello'
    | 'state'
    | 'world_snapshot'
    | 'tag_event'
    | 'round_event'
    | 'peer_left';
  senderId: string;
  payload: unknown;
}

export interface RoomStatus {
  state: 'idle' | 'connecting' | 'hosting' | 'connected' | 'error';
  roomCode: string;
  isHost: boolean;
  peerCount: number;
  error: string | null;
}

export const FUR_PALETTE = [
  { name: 'Castanho Selva', hex: '#7c4a2d' },
  { name: 'Verde Musgo', hex: '#3d7a47' },
  { name: 'Azul Rio', hex: '#2e6f95' },
  { name: 'Amarelo Banana', hex: '#d4a12a' },
  { name: 'Roxo Orquídea', hex: '#7c4d96' },
  { name: 'Rosa Tropical', hex: '#c74c78' },
  { name: 'Ciano Lagoa', hex: '#2a9d8f' },
  { name: 'Carvão Pedra', hex: '#434a47' },
];

export interface MediaPipeLandmark {
  x: number;
  y: number;
  z: number;
}

export interface MediaPipeResults {
  multiHandLandmarks?: MediaPipeLandmark[][];
  multiHandedness?: Array<{
    index: number;
    score: number;
    label: 'Left' | 'Right';
  }>;
}

declare global {
  interface Window {
    Peer?: new (id?: string, options?: Record<string, unknown>) => PeerInstance;
    Hands?: new (config: { locateFile: (file: string) => string }) => {
      setOptions: (options: Record<string, unknown>) => void;
      onResults: (cb: (results: MediaPipeResults) => void) => void;
      send: (input: { image: HTMLVideoElement }) => Promise<void>;
      close: () => Promise<void>;
    };
    Camera?: new (
      videoElement: HTMLVideoElement,
      options: {
        onFrame: () => Promise<void>;
        width?: number;
        height?: number;
        facingMode?: string;
      },
    ) => {
      start: () => Promise<void>;
      stop: () => void;
    };
  }
}

export interface PeerDataConnection {
  peer: string;
  open: boolean;
  send: (data: unknown) => void;
  close: () => void;
  on: (event: string, cb: (...args: unknown[]) => void) => void;
}

export interface PeerInstance {
  id: string;
  destroyed: boolean;
  connect: (id: string, options?: Record<string, unknown>) => PeerDataConnection;
  destroy: () => void;
  on: (event: string, cb: (...args: unknown[]) => void) => void;
}
