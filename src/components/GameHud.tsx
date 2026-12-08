import React, { useState } from 'react';
import {
  Check,
  Copy,
  LogOut,
  RotateCcw,
  Settings,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  GameSettings,
  PlayerHudSnapshot,
  RoomStatus,
  SensorStatus,
} from '../types/game';

interface GameHudProps {
  hud: PlayerHudSnapshot;
  settings: GameSettings;
  roomStatus: RoomStatus;
  sensorStatus: SensorStatus;
  debugCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  onOpenSettings: () => void;
  onRecenterVR: () => void;
  onResumePointerLock: () => void;
  onExitToLobby: () => void;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export const GameHud: React.FC<GameHudProps> = ({
  hud,
  settings,
  roomStatus,
  sensorStatus,
  debugCanvasRef,
  onOpenSettings,
  onRecenterVR,
  onResumePointerLock,
  onExitToLobby,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [copied, setCopied] = useState(false);

  const handleCopyCode = () => {
    if (!roomStatus.roomCode) return;
    navigator.clipboard?.writeText(roomStatus.roomCode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  // VR BOX STEREOSCOPIC HUD
  if (settings.controlMode === 'vr') {
    const roleLabel = hud.localIsLava ? 'LAVA MONKE' : 'SOBREVIVENTE';
    const roleColor = hud.localIsLava ? 'text-orange-400' : 'text-emerald-400';

    const eyeBanner = (
      <div className="flex flex-col items-center gap-1 pt-3 px-2 pointer-events-none select-none">
        <div className="px-3 py-1 rounded-lg bg-[#0d1410]/80 border border-white/10 text-[11px] font-medium text-stone-100 flex items-center gap-2">
          <span className={`font-bold ${roleColor}`}>{roleLabel}</span>
          <span className="text-stone-500">·</span>
          <span className="font-mono-code">
            {hud.infectedCount}/{hud.totalCount} Lava
          </span>
          <span className="text-stone-500">·</span>
          <span className="font-mono-code">{formatTime(hud.roundTimeSeconds)}</span>
        </div>

        {hud.phase === 'victory' && (
          <div className="px-3 py-1.5 rounded-lg bg-amber-500/90 text-stone-950 text-xs font-extrabold text-center">
            Último Sobrevivente: {hud.lastSurvivorName} · Reiniciando em{' '}
            {Math.ceil(hud.victoryCountdown)}s
          </div>
        )}
        {hud.phase === 'waiting' && (
          <div className="px-3 py-1 rounded-lg bg-black/75 text-stone-200 text-[11px]">
            Aguardando jogadores na sala...
          </div>
        )}
      </div>
    );

    return (
      <div className="fixed inset-0 z-10 pointer-events-none">
        {/* Stereo center divider */}
        <div className="absolute top-0 bottom-0 left-1/2 w-px bg-black/80" />

        {/* Mirrored Eye Overlays */}
        <div className="grid grid-cols-2 h-full w-full">
          <div>{eyeBanner}</div>
          <div>{eyeBanner}</div>
        </div>

        {/* MediaPipe Camera Error Banner (if denied or needs HTTPS) */}
        {sensorStatus.cameraError && (
          <div className="absolute top-14 left-1/2 -translate-x-1/2 max-w-md px-3.5 py-2 rounded-xl bg-rose-950/90 border border-rose-500/40 text-xs text-rose-100 text-center pointer-events-auto">
            {sensorStatus.cameraError}
          </div>
        )}

        {/* Discreet Rear-Camera Hand Debug Preview */}
        {settings.vrHandTrackingEnabled && settings.vrShowDebugCam && (
          <div className="absolute bottom-14 left-3 rounded-xl overflow-hidden border border-white/20 bg-black/80 pointer-events-none">
            <canvas
              ref={debugCanvasRef}
              width={160}
              height={120}
              className="block w-[128px] h-[96px]"
            />
            <div className="px-2 py-0.5 text-[10px] font-mono-code text-stone-300 bg-black/80">
              Mãos detectadas: {sensorStatus.handsDetected}/2
            </div>
          </div>
        )}

        {/* Bottom Corner Touch Controls for VR Box */}
        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={onRecenterVR}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0e1612]/90 hover:bg-[#17241d] border border-white/15 text-xs font-semibold text-white cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
            <span>Recentralizar</span>
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0e1612]/90 hover:bg-[#17241d] border border-white/15 text-xs font-semibold text-white cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 text-amber-400" />
            <span>Config</span>
          </button>
          <button
            type="button"
            onClick={onExitToLobby}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0e1612]/90 hover:bg-[#17241d] border border-white/15 text-xs font-semibold text-stone-200 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-rose-400" />
            <span>Sair</span>
          </button>
        </div>
      </div>
    );
  }

  // PC MODE HUD
  return (
    <div className="fixed inset-0 z-10 pointer-events-none select-none">
      {/* Top Minimal Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="pointer-events-auto inline-flex items-center gap-3 px-4 py-2 rounded-xl bg-[#0e1612]/88 border border-white/12 text-xs font-medium text-stone-200">
          <span
            className={`font-display font-bold text-sm ${
              hud.localIsLava ? 'text-orange-400' : 'text-emerald-400'
            }`}
          >
            {hud.localIsLava ? 'Lava Monke (Pegador)' : 'Sobrevivente'}
          </span>
          <span className="text-stone-500">·</span>
          <span className="font-mono-code">
            Infectados: {hud.infectedCount}/{hud.totalCount}
          </span>
          <span className="text-stone-500">·</span>
          <span className="font-mono-code">{formatTime(hud.roundTimeSeconds)}</span>
        </div>

        <div className="pointer-events-auto flex items-center gap-2">
          {roomStatus.roomCode && (
            <button
              type="button"
              onClick={handleCopyCode}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#0e1612]/88 hover:bg-[#16221c] border border-white/12 text-xs font-mono-code font-bold text-amber-400 cursor-pointer"
            >
              <span>{roomStatus.roomCode}</span>
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-stone-300" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0e1612]/88 hover:bg-[#16221c] border border-white/12 text-xs font-semibold text-white cursor-pointer"
          >
            <Settings className="w-4 h-4 text-amber-400" />
            <span>Configurações (ESC)</span>
          </button>
        </div>
      </div>

      {/* Round Announcements */}
      {hud.phase === 'victory' && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 px-6 py-4 rounded-2xl bg-[#101914]/95 border border-amber-400/50 text-center shadow-2xl">
          <div className="text-xs font-semibold text-amber-300">
            Rodada Finalizada
          </div>
          <div className="font-display text-2xl font-extrabold text-white mt-0.5">
            Último Sobrevivente: {hud.lastSurvivorName}
          </div>
          <div className="font-mono-code text-sm text-stone-300 mt-1">
            Nova rodada em {Math.ceil(Math.max(1, hud.victoryCountdown))}s
          </div>
        </div>
      )}

      {hud.phase === 'waiting' && (
        <div className="absolute top-20 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl bg-[#0e1612]/90 border border-white/12 text-xs text-stone-200">
          Aguardando outro jogador entrar na sala para iniciar o Pega-Pega...
        </div>
      )}

      {/* Center Crosshair Dot (highlights when surface is within Gorilla arm reach) */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        <div
          className={`rounded-full transition-transform duration-75 ${
            hud.leftHandTouching || hud.rightHandTouching
              ? 'w-3 h-3 bg-emerald-400 ring-4 ring-emerald-400/30'
              : hud.handReachTarget
                ? 'w-2.5 h-2.5 bg-amber-400 ring-2 ring-amber-400/30'
                : 'w-1.5 h-1.5 bg-white/75'
          }`}
        />
      </div>

      {/* Pointer Lock Prompt when unlocked during PC gameplay */}
      {!hud.isPointerLocked && (
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 translate-y-6 pointer-events-auto">
          <button
            type="button"
            onClick={onResumePointerLock}
            className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold text-sm shadow-lg cursor-pointer"
          >
            Clique para Travar Mouse e Jogar
          </button>
        </div>
      )}

      {/* Collapsible Bottom Control Dock */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-auto">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="inline-flex items-center gap-1 px-3 py-1 rounded-t-lg bg-[#0e1612]/88 border border-b-0 border-white/12 text-[11px] text-stone-300 hover:text-white cursor-pointer"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Mostrar Controles</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Ocultar</span>
            </>
          )}
        </button>

        {!dockCollapsed && (
          <div className="px-4 py-2.5 rounded-xl bg-[#0e1612]/90 border border-white/12 text-xs text-stone-200 flex flex-wrap items-center justify-center gap-3 whitespace-nowrap">
            <span>
              <strong className="text-emerald-400">Botão Esq</strong> Mão Esquerda
            </span>
            <span className="text-stone-500">·</span>
            <span>
              <strong className="text-amber-400">Botão Dir</strong> Mão Direita
            </span>
            <span className="text-stone-500">·</span>
            <span className="text-stone-300">
              Mire no chão, árvores ou cabana e clique/arraste para saltar e escalar
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
