import { useCallback, useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { LobbyModal } from './components/LobbyModal';
import { SettingsModal } from './components/SettingsModal';
import { GameEngine } from './game/GameEngine';
import { PeerMultiplayerManager } from './network/peerManager';
import {
  FUR_PALETTE,
  GameSettings,
  PlayerHudSnapshot,
  RoomStatus,
  SensorStatus,
} from './types/game';
import { VRSensorManager } from './vr/vrSensors';

const STORAGE_KEY = 'monketag_web_settings_v1';

function loadInitialSettings(): GameSettings {
  const defaults: GameSettings = {
    controlMode: 'pc',
    playMode: 'offline',
    nickname: 'Monke',
    furColor: FUR_PALETTE[0].hex,
    botCount: 4,
    vrHandTrackingEnabled: true,
    vrShowDebugCam: true,
    soundEnabled: true,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const debugCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const engineRef = useRef<GameEngine | null>(null);
  const vrSensorsRef = useRef<VRSensorManager | null>(null);
  const peerManagerRef = useRef<PeerMultiplayerManager | null>(null);

  const [settings, setSettings] = useState<GameSettings>(loadInitialSettings);
  const [viewMode, setViewMode] = useState<'lobby' | 'playing'>('lobby');
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [roomStatus, setRoomStatus] = useState<RoomStatus>({
    state: 'idle',
    roomCode: '',
    isHost: false,
    peerCount: 0,
    error: null,
  });

  const [sensorStatus, setSensorStatus] = useState<SensorStatus>({
    gyroSupported:
      typeof window !== 'undefined' && 'DeviceOrientationEvent' in window,
    gyroPermission: 'prompt',
    cameraStatus: 'idle',
    cameraError: null,
    handsDetected: 0,
    isSecureContext: typeof window !== 'undefined' ? window.isSecureContext : true,
  });

  const [hud, setHud] = useState<PlayerHudSnapshot>({
    isPlaying: false,
    isPointerLocked: false,
    phase: 'waiting',
    localIsLava: false,
    infectedCount: 0,
    totalCount: 1,
    roundTimeSeconds: 0,
    victoryCountdown: 0,
    lastSurvivorName: '',
    handReachTarget: false,
    speedMps: 0,
    leftHandTouching: false,
    rightHandTouching: false,
    participants: [],
  });

  // Mount Three.js engine once cleanly
  useEffect(() => {
    if (!canvasMountRef.current) return;

    const vrSensors = new VRSensorManager();
    const peerManager = new PeerMultiplayerManager();
    vrSensorsRef.current = vrSensors;
    peerManagerRef.current = peerManager;

    peerManager.setCallbacks({
      onStatusChange: (s) => setRoomStatus(s),
    });

    const engine = new GameEngine(
      canvasMountRef.current,
      settings,
      vrSensors,
      peerManager,
      (snap) => setHud(snap),
      () => {
        setSettingsOpen(true);
      },
    );
    engineRef.current = engine;

    const statusPoll = window.setInterval(() => {
      if (vrSensorsRef.current) {
        setSensorStatus(vrSensorsRef.current.getStatus());
      }
    }, 250);

    return () => {
      window.clearInterval(statusPoll);
      engine.dispose();
      vrSensors.dispose();
      peerManager.disconnect();
      engineRef.current = null;
      vrSensorsRef.current = null;
      peerManagerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Attach debug canvas reference whenever VR debug view mounts
  useEffect(() => {
    if (vrSensorsRef.current) {
      vrSensorsRef.current.setDebugCanvas(debugCanvasRef.current);
    }
  }, [viewMode, settings.controlMode, settings.vrShowDebugCam, settings.vrHandTrackingEnabled]);

  const handleUpdateSettings = useCallback((next: GameSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    engineRef.current?.updateSettings(next);
  }, []);

  const handleRequestSensors = useCallback(async () => {
    if (!vrSensorsRef.current) return;
    await vrSensorsRef.current.requestMotionPermissions();
    setSensorStatus(vrSensorsRef.current.getStatus());
  }, []);

  const handleRecenterVR = useCallback(() => {
    vrSensorsRef.current?.recenter();
  }, []);

  const handleHostRoom = useCallback(() => {
    peerManagerRef.current?.hostRoom(settings.nickname, settings.furColor);
  }, [settings.nickname, settings.furColor]);

  const handleJoinRoom = useCallback(
    (code: string) => {
      peerManagerRef.current?.joinRoom(code, settings.nickname, settings.furColor);
    },
    [settings.nickname, settings.furColor],
  );

  const handleDisconnectRoom = useCallback(() => {
    peerManagerRef.current?.disconnect();
  }, []);

  const handleStartGame = useCallback(async () => {
    if (settings.controlMode === 'vr' && vrSensorsRef.current) {
      await vrSensorsRef.current.requestMotionPermissions();
    }
    setSettingsOpen(false);
    setViewMode('playing');
    engineRef.current?.startGame();
  }, [settings.controlMode]);

  const handleResumeGame = useCallback(() => {
    setSettingsOpen(false);
    if (settings.controlMode === 'pc') {
      engineRef.current?.requestPointerLock();
    }
  }, [settings.controlMode]);

  const handleReturnToLobby = useCallback(() => {
    setSettingsOpen(false);
    setViewMode('lobby');
    engineRef.current?.stopToLobby();
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0d1410]">
      {/* Dedicated WebGL Mount Container */}
      <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

      {/* Lobby Overlay */}
      {viewMode === 'lobby' && (
        <LobbyModal
          settings={settings}
          roomStatus={roomStatus}
          sensorStatus={sensorStatus}
          onUpdateSettings={handleUpdateSettings}
          onHostRoom={handleHostRoom}
          onJoinRoom={handleJoinRoom}
          onDisconnectRoom={handleDisconnectRoom}
          onRequestSensors={handleRequestSensors}
          onOpenSettings={() => setSettingsOpen(true)}
          onStartGame={handleStartGame}
        />
      )}

      {/* In-Game HUD */}
      {viewMode === 'playing' && (
        <GameHud
          hud={hud}
          settings={settings}
          roomStatus={roomStatus}
          sensorStatus={sensorStatus}
          debugCanvasRef={debugCanvasRef}
          onOpenSettings={() => {
            engineRef.current?.exitPointerLock();
            setSettingsOpen(true);
          }}
          onRecenterVR={handleRecenterVR}
          onResumePointerLock={() => engineRef.current?.requestPointerLock()}
          onExitToLobby={handleReturnToLobby}
        />
      )}

      {/* Settings Modal (available before and during gameplay) */}
      {settingsOpen && (
        <SettingsModal
          isPlaying={viewMode === 'playing'}
          settings={settings}
          roomStatus={roomStatus}
          sensorStatus={sensorStatus}
          onUpdateSettings={handleUpdateSettings}
          onRequestSensors={handleRequestSensors}
          onRecenterVR={handleRecenterVR}
          onResumeGame={handleResumeGame}
          onReturnToLobby={handleReturnToLobby}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
