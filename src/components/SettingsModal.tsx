import React, { useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  Gamepad2,
  Glasses,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { GameSettings, RoomStatus, SensorStatus } from '../types/game';

interface SettingsModalProps {
  isPlaying: boolean;
  settings: GameSettings;
  roomStatus: RoomStatus;
  sensorStatus: SensorStatus;
  onUpdateSettings: (next: GameSettings) => void;
  onRequestSensors: () => void;
  onRecenterVR: () => void;
  onResumeGame: () => void;
  onReturnToLobby: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isPlaying,
  settings,
  roomStatus,
  sensorStatus,
  onUpdateSettings,
  onRequestSensors,
  onRecenterVR,
  onResumeGame,
  onReturnToLobby,
  onClose,
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!roomStatus.roomCode) return;
    navigator.clipboard?.writeText(roomStatus.roomCode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-[#070d0a]/75 overflow-y-auto">
      <div className="w-full max-w-[540px] rounded-2xl bg-[#101914] border border-white/14 shadow-2xl p-6 text-stone-100">
        <div className="flex items-center justify-between pb-4 border-b border-white/10">
          <h2 className="font-display text-2xl font-bold text-white">
            Configurações
          </h2>
          <button
            type="button"
            onClick={isPlaying ? onResumeGame : onClose}
            aria-label="Fechar configurações"
            className="p-2 rounded-lg bg-white/8 hover:bg-white/16 text-stone-300 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-5">
          {/* Mode Toggle: PC vs VR Box */}
          <div>
            <div className="text-xs font-medium text-stone-400 mb-2">
              Modo de Controle
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, controlMode: 'pc' })}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  settings.controlMode === 'pc'
                    ? 'bg-emerald-600/25 border-emerald-400 text-white'
                    : 'bg-white/4 border-white/10 text-stone-300 hover:bg-white/8'
                }`}
              >
                <Gamepad2 className="w-4 h-4 text-emerald-400" />
                <span>Modo PC (Mouse)</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, controlMode: 'vr' })}
                className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  settings.controlMode === 'vr'
                    ? 'bg-amber-500/25 border-amber-400 text-white'
                    : 'bg-white/4 border-white/10 text-stone-300 hover:bg-white/8'
                }`}
              >
                <Glasses className="w-4 h-4 text-amber-400" />
                <span>Modo VR Box</span>
              </button>
            </div>
          </div>

          {/* MediaPipe Hand Camera Toggles */}
          <div className="space-y-2.5">
            <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-black/35 border border-white/10 cursor-pointer">
              <div>
                <div className="text-sm font-medium text-stone-100">
                  Câmera de Mãos (MediaPipe) no VR
                </div>
                <div className="text-xs text-stone-400">
                  Usa a câmera traseira para mover e impulsionar o corpo com as mãos
                </div>
              </div>
              <input
                type="checkbox"
                checked={settings.vrHandTrackingEnabled}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    vrHandTrackingEnabled: e.target.checked,
                  })
                }
                className="w-5 h-5 accent-emerald-500 cursor-pointer shrink-0"
              />
            </label>

            {settings.vrHandTrackingEnabled && (
              <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-black/35 border border-white/10 cursor-pointer">
                <div>
                  <div className="text-sm font-medium text-stone-100">
                    Mini-janela de Debug da Câmera
                  </div>
                  <div className="text-xs text-stone-400">
                    Exibe os pontos detectados das mãos no canto inferior
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={settings.vrShowDebugCam}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      vrShowDebugCam: e.target.checked,
                    })
                  }
                  className="w-5 h-5 accent-emerald-500 cursor-pointer shrink-0"
                />
              </label>
            )}
          </div>

          {/* VR Sensor Actions */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onRequestSensors}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white/8 hover:bg-white/15 border border-white/12 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <Compass className="w-4 h-4 text-amber-400" />
              <span>Ativar Giroscópio VR</span>
            </button>
            <button
              type="button"
              onClick={onRecenterVR}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white/8 hover:bg-white/15 border border-white/12 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-emerald-400" />
              <span>Recentralizar Visão</span>
            </button>
          </div>

          {sensorStatus.cameraError && (
            <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/30 text-xs text-rose-200">
              {sensorStatus.cameraError}
            </div>
          )}

          {/* Room Code Display (when online) */}
          {roomStatus.roomCode && (
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-black/40 border border-white/10">
              <div>
                <div className="text-xs text-stone-400">Código da Sala Multiplayer</div>
                <div className="font-mono-code text-lg font-bold text-amber-400">
                  {roomStatus.roomCode}
                </div>
              </div>
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/18 text-xs font-medium text-white transition-colors cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? 'Copiado' : 'Copiar'}</span>
              </button>
            </div>
          )}

          {/* Audio Toggle */}
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({
                ...settings,
                soundEnabled: !settings.soundEnabled,
              })
            }
            className="w-full flex items-center justify-between p-3.5 rounded-xl bg-black/35 border border-white/10 text-sm font-medium text-stone-200 hover:bg-white/6 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5">
              {settings.soundEnabled ? (
                <Volume2 className="w-4 h-4 text-emerald-400" />
              ) : (
                <VolumeX className="w-4 h-4 text-stone-500" />
              )}
              <span>Áudio Procedural (Web Audio API)</span>
            </span>
            <span className="text-xs font-semibold text-stone-300">
              {settings.soundEnabled ? 'Ligado' : 'Mudo'}
            </span>
          </button>
        </div>

        {/* Footer */}
        <div className="mt-6 pt-4 border-t border-white/10 flex flex-wrap items-center justify-end gap-3">
          {isPlaying && (
            <button
              type="button"
              onClick={onReturnToLobby}
              className="px-4 py-2.5 rounded-xl bg-white/8 hover:bg-white/15 text-xs font-semibold text-stone-200 transition-colors cursor-pointer"
            >
              Voltar ao Menu Inicial
            </button>
          )}
          <button
            type="button"
            onClick={isPlaying ? onResumeGame : onClose}
            className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-stone-950 font-bold text-sm transition-colors cursor-pointer"
          >
            {isPlaying ? 'Continuar Jogo' : 'Concluir'}
          </button>
        </div>
      </div>
    </div>
  );
};
