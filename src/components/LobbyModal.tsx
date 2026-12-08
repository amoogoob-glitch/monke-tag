import React, { useState } from 'react';
import {
  Check,
  Copy,
  Gamepad2,
  Glasses,
  Settings,
  Users,
  Wifi,
  Compass,
} from 'lucide-react';
import {
  FUR_PALETTE,
  GameSettings,
  RoomStatus,
  SensorStatus,
} from '../types/game';

interface LobbyModalProps {
  settings: GameSettings;
  roomStatus: RoomStatus;
  sensorStatus: SensorStatus;
  onUpdateSettings: (next: GameSettings) => void;
  onHostRoom: () => void;
  onJoinRoom: (code: string) => void;
  onDisconnectRoom: () => void;
  onRequestSensors: () => void;
  onOpenSettings: () => void;
  onStartGame: () => void;
}

export const LobbyModal: React.FC<LobbyModalProps> = ({
  settings,
  roomStatus,
  sensorStatus,
  onUpdateSettings,
  onHostRoom,
  onJoinRoom,
  onDisconnectRoom,
  onRequestSensors,
  onOpenSettings,
  onStartGame,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const handleCopyCode = () => {
    if (!roomStatus.roomCode) return;
    navigator.clipboard?.writeText(roomStatus.roomCode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const canStartOnline =
    settings.playMode === 'offline' ||
    roomStatus.state === 'hosting' ||
    roomStatus.state === 'connected';

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center p-4 overflow-y-auto bg-[#09110c]/55">
      <div className="w-full max-w-[780px] rounded-2xl bg-[#101914]/95 border border-white/12 shadow-2xl p-6 md:p-8 text-stone-100">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-white/10">
          <div>
            <h1 className="font-display text-3xl md:text-4xl font-extrabold tracking-tight text-white">
              MonkeTag Web
            </h1>
            <p className="text-sm text-stone-300 mt-1">
              Locomoção física estilo Gorilla Tag · Floresta Low-Poly · Modo Infection
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/8 hover:bg-white/14 border border-white/12 text-sm font-medium text-stone-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Settings className="w-4 h-4 text-amber-400" />
            <span>Configurações</span>
          </button>
        </div>

        {/* Control Mode Selector: PC vs VR Box */}
        <div className="mt-5">
          <div className="text-xs font-medium text-stone-400 mb-2">
            Modo de Controle e Câmera
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, controlMode: 'pc' })}
              className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                settings.controlMode === 'pc'
                  ? 'bg-emerald-600/22 border-emerald-400 text-white'
                  : 'bg-white/4 border-white/10 text-stone-300 hover:bg-white/8'
              }`}
            >
              <Gamepad2 className="w-5 h-5 shrink-0 text-emerald-400" />
              <div className="min-w-0">
                <div className="font-semibold text-sm">Modo PC (Mouse)</div>
                <div className="text-xs text-stone-400 truncate">
                  Pointer Lock · Clique Esq/Dir estica e impulsiona mãos
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, controlMode: 'vr' })}
              className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                settings.controlMode === 'vr'
                  ? 'bg-amber-500/20 border-amber-400 text-white'
                  : 'bg-white/4 border-white/10 text-stone-300 hover:bg-white/8'
              }`}
            >
              <Glasses className="w-5 h-5 shrink-0 text-amber-400" />
              <div className="min-w-0">
                <div className="font-semibold text-sm">Modo VR Box (Celular)</div>
                <div className="text-xs text-stone-400 truncate">
                  Split-Screen 3D · Giroscópio 360° · MediaPipe Mãos
                </div>
              </div>
            </button>
          </div>

          {settings.controlMode === 'vr' && (
            <div className="mt-3 p-3.5 rounded-xl bg-amber-950/35 border border-amber-500/25 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-amber-100 leading-relaxed max-w-md">
                {!sensorStatus.isSecureContext ? (
                  <span>
                    Aviso: Câmera e giroscópio exigem HTTPS ou localhost para funcionar no navegador.
                  </span>
                ) : (
                  <span>
                    VR Box ativo: gire o celular na horizontal dentro do óculos. Permita giroscópio (visão 360°) e câmera traseira (mãos).
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={onRequestSensors}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-stone-950 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Compass className="w-4 h-4" />
                <span>
                  {sensorStatus.gyroPermission === 'granted'
                    ? 'Giroscópio Ativo'
                    : 'Ativar Giroscópio (iOS/Android)'}
                </span>
              </button>
            </div>
          )}
        </div>

        {/* Two-Column Setup: Customization + Offline/Online Mode */}
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Monkey Customization */}
          <div className="space-y-4">
            <div>
              <label
                htmlFor="monke-nickname"
                className="block text-xs font-medium text-stone-400 mb-1.5"
              >
                Nickname do Macaco
              </label>
              <input
                id="monke-nickname"
                type="text"
                maxLength={14}
                value={settings.nickname}
                onChange={(e) =>
                  onUpdateSettings({ ...settings, nickname: e.target.value })
                }
                placeholder="Seu apelido"
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/14 text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs font-medium text-stone-400 mb-2">
                <span>Cor da Pelagem</span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-stone-300">
                  <span>Personalizar</span>
                  <input
                    type="color"
                    value={settings.furColor}
                    onChange={(e) =>
                      onUpdateSettings({ ...settings, furColor: e.target.value })
                    }
                    className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer"
                  />
                </label>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {FUR_PALETTE.map((swatch) => {
                  const selected =
                    settings.furColor.toLowerCase() === swatch.hex.toLowerCase();
                  return (
                    <button
                      key={swatch.hex}
                      type="button"
                      title={swatch.name}
                      onClick={() =>
                        onUpdateSettings({ ...settings, furColor: swatch.hex })
                      }
                      className={`h-9 rounded-lg border transition-transform cursor-pointer ${
                        selected
                          ? 'border-white scale-105 ring-2 ring-emerald-400/70'
                          : 'border-white/15 hover:scale-102'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  );
                })}
              </div>
            </div>
          </div>

          {/* Offline Bots vs Multiplayer Online */}
          <div className="space-y-4">
            <div className="flex p-1 rounded-xl bg-black/45 border border-white/10">
              <button
                type="button"
                onClick={() => {
                  onDisconnectRoom();
                  onUpdateSettings({ ...settings, playMode: 'offline' });
                }}
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  settings.playMode === 'offline'
                    ? 'bg-emerald-600 text-white'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Offline (Bots)</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, playMode: 'online' })
                }
                className={`flex-1 inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  settings.playMode === 'online'
                    ? 'bg-emerald-600 text-white'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Wifi className="w-4 h-4" />
                <span>Multiplayer P2P</span>
              </button>
            </div>

            {settings.playMode === 'offline' ? (
              <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-stone-200">
                    Quantidade de Bots
                  </span>
                  <span className="font-mono-code text-base font-bold text-emerald-400">
                    {settings.botCount} {settings.botCount === 1 ? 'Bot' : 'Bots'}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={7}
                  step={1}
                  value={settings.botCount}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      botCount: Number(e.target.value),
                    })
                  }
                  className="w-full accent-emerald-500 cursor-pointer"
                />
                <p className="text-xs text-stone-400">
                  IA de Pega-Pega: bots normais fogem do Pegador e bots Lava Monke perseguem o sobrevivente mais próximo.
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-black/30 border border-white/10 space-y-3">
                {roomStatus.state === 'hosting' ||
                roomStatus.state === 'connected' ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs text-stone-400">
                          {roomStatus.isHost ? 'Sala Criada (Host)' : 'Conectado à Sala'}
                        </div>
                        <div className="font-mono-code text-xl font-bold text-amber-400 tracking-wider">
                          {roomStatus.roomCode}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyCode}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/10 hover:bg-white/18 text-xs font-medium text-white transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {copied ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copied ? 'Copiado' : 'Copiar'}</span>
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-xs text-stone-300">
                      <span>
                        Jogadores conectados: {roomStatus.peerCount + 1}
                      </span>
                      <button
                        type="button"
                        onClick={onDisconnectRoom}
                        className="text-rose-400 hover:text-rose-300 font-medium cursor-pointer"
                      >
                        Sair da Sala
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <button
                      type="button"
                      onClick={onHostRoom}
                      disabled={roomStatus.state === 'connecting'}
                      className="w-full py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 font-bold text-xs transition-colors cursor-pointer"
                    >
                      {roomStatus.state === 'connecting'
                        ? 'Conectando P2P...'
                        : 'Criar Nova Sala (Gerar Código)'}
                    </button>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                        placeholder="Ex: TAG-9214"
                        className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-black/50 border border-white/14 font-mono-code text-sm text-white placeholder:text-stone-500 focus:outline-none focus:border-emerald-400"
                      />
                      <button
                        type="button"
                        onClick={() => onJoinRoom(joinCode)}
                        disabled={!joinCode.trim() || roomStatus.state === 'connecting'}
                        className="px-4 py-2 rounded-xl bg-white/12 hover:bg-white/20 disabled:opacity-40 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Entrar
                      </button>
                    </div>

                    {roomStatus.error && (
                      <div className="text-xs text-rose-400">{roomStatus.error}</div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Footer Action */}
        <div className="mt-6 pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs text-stone-400">
            {settings.controlMode === 'pc'
              ? 'Dica PC: Mire no chão, rampas ou árvores e clique Esq/Dir para impulsionar e escalar.'
              : 'Dica VR: Olhe ao redor com a cabeça e empurre superfícies com as mãos diante da câmera para se mover e escalar.'}
          </div>

          <button
            type="button"
            onClick={onStartGame}
            disabled={!canStartOnline}
            className="w-full sm:w-auto px-7 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-stone-700 disabled:text-stone-400 text-stone-950 font-display font-extrabold text-base transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {canStartOnline ? 'Entrar na Floresta' : 'Crie ou entre em uma sala'}
          </button>
        </div>
      </div>
    </div>
  );
};
