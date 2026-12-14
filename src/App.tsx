import React, { Component, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as AntdApp, Button, Col, ConfigProvider, Flex, Layout, Result, Row, Spin, theme } from 'antd';
import viVN from 'antd/locale/vi_VN';
import logoColourised from '../logo_utt/colourised.webp';
import logoWhite from '../logo_utt/White.webp';
import { mountAuthView } from './auth/mountAuthView';
import { AccountsManagementPage } from './components/AccountsManagementPage';
import { AntdEditProfileModal } from './components/AntdEditProfileModal';
import { ControlDeckPanel } from './components/ControlDeckPanel';
import { EventLogPanel } from './components/EventLogPanel';
import { HardwareDrawer } from './components/HardwareDrawer';
import { LoadingScreen } from './components/LoadingScreen';
import { SimulationHudPanel } from './components/SimulationHudPanel';
import { TopControlBar } from './components/TopControlBar';
import { TrackSchematicPanel } from './components/TrackSchematicPanel';
import { mountTicketsView } from './ticket/mountTicketsView';
import {
  signOutAll,
  verifySupabaseSession,
  type AuthenticatedUserProfile,
} from './lib/supabase';
import { formatTimeGmt7 } from './lib/timezone';

let brakingCurvePromise: Promise<{
  default: typeof import('./components/BrakingCurveCard').BrakingCurveCard;
}> | null = null;

function loadBrakingCurveCard() {
  if (!brakingCurvePromise) {
    brakingCurvePromise = import('./components/BrakingCurveCard').then((mod) => ({
      default: mod.BrakingCurveCard,
    }));
  }
  return brakingCurvePromise;
}

const LazyBrakingCurveCard = lazy(loadBrakingCurveCard);

const MountSignal: React.FC<{ onMounted: () => void }> = ({ onMounted }) => {
  useEffect(() => {
    onMounted();
  }, [onMounted]);
  return null;
};

function preloadImageAsset(src: string, timeoutMs = 1800): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    let timerId = 0;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timerId);
      resolve();
    };
    timerId = window.setTimeout(done, timeoutMs);
    const img = new Image();
    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(done, done);
      } else {
        done();
      }
    };
    img.onerror = done;
    img.src = src;
    if (img.complete) {
      done();
    }
  });
}

function waitForFonts(timeoutMs = 1500): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.ready) {
    return Promise.resolve();
  }
  const fontLoads = [
    document.fonts.load('400 14px "Be Vietnam Pro"'),
    document.fonts.load('600 14px "Be Vietnam Pro"'),
    document.fonts.load('700 16px "Be Vietnam Pro"'),
    document.fonts.ready,
  ];
  return Promise.race([
    Promise.allSettled(fontLoads).then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, timeoutMs)),
  ]);
}
import {
  createIdleInitialState,
  createScenarioState,
  CROSSOVER_END_M,
  evaluateSignalling,
  getForwardDistanceM,
  getOtherTrack,
  MODEL_LENGTH_M,
  stepSimulation,
} from './engine/physics';
import { VI_TEXT } from './i18n/translations';
import { getAntdTheme } from './theme/antdTheme';
import type {
  AutoAtpBrakeMode,
  BrakeMode,
  DecelSource,
  EventLogEntry,
  ObstacleItem,
  ObstacleTrack,
  ScenarioId,
  SignalAspect,
  SimulationState,
  TrackId,
  TrackMode,
} from './types/signalling';
import { playSignallingTone } from './utils/audioAlert';

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  readable: ReadableStream<BufferSource> | null;
  writable: WritableStream<Uint8Array> | null;
}

function nowTimeStr(): string {
  return formatTimeGmt7();
}

function makeLogEntry(
  aspect: SignalAspect,
  code: string,
  message: string,
  speedKmh: number,
  distanceM: number | null
): EventLogEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: nowTimeStr(),
    aspect,
    code,
    message,
    speedKmh,
    distanceM,
  };
}

function formatTrackName(track: ObstacleTrack): string {
  if (track === 'both') return 'Cả 2 ray';
  return track === 1 ? 'Ray 01' : 'Ray 02';
}

function resolveNextBrakeModeOnAtpChange(
  state: SimulationState,
  autoAtp: boolean,
  autoAtpBrakeMode: AutoAtpBrakeMode
): BrakeMode {
  if (!autoAtp) {
    return state.brakeMode === state.autoAtpBrakeMode ? 'none' : state.brakeMode;
  }
  const aspect = evaluateSignalling(state).aspect;
  if (aspect === 'danger') {
    return state.currentSpeedKmh > 0 || state.brakeMode !== 'none'
      ? 'emergency'
      : state.brakeMode;
  }
  if (
    aspect === 'risk' &&
    autoAtpBrakeMode === 'emergency' &&
    state.brakeMode === 'service'
  ) {
    return 'none';
  }
  return state.brakeMode;
}

interface DashboardContentProps {
  isDark: boolean;
  onThemeChange: (dark: boolean) => void;
  onChartReady: () => void;
  onOpenTickets: () => void;
  onOpenAccounts: (tab?: 'accounts' | 'temp') => void;
  currentUser: AuthenticatedUserProfile | null;
  onProfileUpdated: (user: AuthenticatedUserProfile) => void;
  signingOut: boolean;
  onSignOut: () => void;
}

const DashboardContent: React.FC<DashboardContentProps> = ({
  isDark,
  onThemeChange,
  onChartReady,
  onOpenTickets,
  onOpenAccounts,
  currentUser,
  onProfileUpdated,
  signingOut,
  onSignOut,
}) => {
  const { message } = AntdApp.useApp();
  const { token } = theme.useToken();
  const t = VI_TEXT;
  const [editProfileOpen, setEditProfileOpen] = useState(false);

  const [activeScenario, setActiveScenario] = useState<ScenarioId | null>(null);
  const [rawSim, setSim] = useState<SimulationState>(() => createIdleInitialState(false));
  const sim = useMemo(
    () =>
      Array.isArray(rawSim.obstacles)
        ? rawSim
        : createIdleInitialState(Boolean(rawSim.audioEnabled)),
    [rawSim]
  );
  const [selectedObstacleId, setSelectedObstacleId] = useState<string | null>(null);
  const [hardwareOpen, setHardwareOpen] = useState(false);
  const [serialConnected, setSerialConnected] = useState(false);
  const serialPortRef = useRef<SerialPortLike | null>(null);
  const serialReaderRef = useRef<ReadableStreamDefaultReader<string> | null>(null);

  const [logs, setLogs] = useState<EventLogEntry[]>([]);

  const evaluation = useMemo(() => evaluateSignalling(sim), [sim]);
  const prevAspectRef = useRef<SignalAspect>(evaluation.aspect);
  const prevCollisionRef = useRef<boolean>(sim.collisionOccurred);
  const prevTrackRef = useRef<TrackId>(sim.trainTrack);
  const prevBrakeModeRef = useRef<BrakeMode>(sim.brakeMode);
  const prevDecelSourceRef = useRef<DecelSource>(sim.decelSource);
  const skipNextBrakeLogRef = useRef<boolean>(false);
  const latestSimRef = useRef<SimulationState>(sim);
  latestSimRef.current = sim;

  const appendLog = useCallback((entry: EventLogEntry) => {
    setLogs((prev) => [entry, ...prev].slice(0, 60));
  }, []);

  useEffect(() => {
    if (!sim.running) return;
    let lastTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const elapsedMs = now - lastTime;
      if (elapsedMs >= 1000 / 30) {
        lastTime = now;
        setSim((prev) => stepSimulation(prev, Math.min(0.08, elapsedMs / 1000)));
      }
      frameId = window.requestAnimationFrame(tick);
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [sim.running]);

  const latestAspectInfoRef = useRef({
    aspect: evaluation.aspect,
    distanceM: evaluation.distanceToObstacleM,
    speedKmh: sim.currentSpeedKmh,
    audioEnabled: sim.audioEnabled,
    autoAtp: sim.autoAtp,
    autoAtpBrakeMode: sim.autoAtpBrakeMode,
    en13803: evaluation.en13803,
  });
  latestAspectInfoRef.current = {
    aspect: evaluation.aspect,
    distanceM: evaluation.distanceToObstacleM,
    speedKmh: sim.currentSpeedKmh,
    audioEnabled: sim.audioEnabled,
    autoAtp: sim.autoAtp,
    autoAtpBrakeMode: sim.autoAtpBrakeMode,
    en13803: evaluation.en13803,
  };

  useEffect(() => {
    if (prevAspectRef.current !== evaluation.aspect) {
      prevAspectRef.current = evaluation.aspect;

      const { audioEnabled, speedKmh, distanceM } = latestAspectInfoRef.current;
      playSignallingTone(evaluation.aspect, audioEnabled);

      const codeMap: Record<SignalAspect, string> = {
        safe: 'DEN-XANH',
        risk: 'DEN-VANG',
        danger: 'DEN-DO',
      };
      const msgMap: Record<SignalAspect, string> = {
        safe: 'Tín hiệu chuyển XANH (An toàn) - Đường ray thông thoáng',
        risk: 'Tín hiệu chuyển VÀNG (Nguy cơ) - Phát hiện vật cản phía trước',
        danger: 'CẢNH BÁO NGUY HIỂM (Đèn Đỏ) - Đề xuất hãm tàu',
      };

      appendLog(
        makeLogEntry(
          evaluation.aspect,
          codeMap[evaluation.aspect],
          msgMap[evaluation.aspect],
          speedKmh,
          distanceM
        )
      );
    }
  }, [evaluation.aspect, appendLog]);

  useEffect(() => {
    if (!prevCollisionRef.current && sim.collisionOccurred) {
      prevCollisionRef.current = true;
      appendLog(
        makeLogEntry(
          'danger',
          'VA-CHAM',
          'Cảnh báo: Tàu chạm ngưỡng vị trí vật cản trên đường ray',
          0,
          0
        )
      );
    } else if (!sim.collisionOccurred) {
      prevCollisionRef.current = false;
    }
  }, [sim.collisionOccurred, appendLog]);

  useEffect(() => {
    if (prevTrackRef.current !== sim.trainTrack) {
      prevTrackRef.current = sim.trainTrack;
      const { aspect, speedKmh, distanceM } = latestAspectInfoRef.current;
      appendLog(
        makeLogEntry(
          aspect,
          'CHUYEN-RAY',
          `Tàu đã chuyển sang Ray 0${sim.trainTrack}`,
          speedKmh,
          distanceM
        )
      );
    }
  }, [sim.trainTrack, appendLog]);

  useEffect(() => {
    if (prevBrakeModeRef.current !== sim.brakeMode) {
      const prevMode = prevBrakeModeRef.current;
      prevBrakeModeRef.current = sim.brakeMode;
      if (skipNextBrakeLogRef.current) {
        skipNextBrakeLogRef.current = false;
        return;
      }
      if (
        sim.brakeMode !== 'none' &&
        (prevMode === 'none' || (prevMode === 'service' && sim.brakeMode === 'emergency'))
      ) {
        const { aspect, speedKmh, distanceM, autoAtp } = latestAspectInfoRef.current;
        const label = sim.brakeMode === 'service' ? 'Hãm thường' : 'Hãm khẩn cấp';
        appendLog(
          makeLogEntry(
            sim.brakeMode === 'emergency' ? 'danger' : aspect === 'risk' ? 'risk' : 'danger',
            sim.brakeMode === 'service' ? 'HAM-THUONG' : 'HAM-KHAN',
            autoAtp ? `Tự động hãm kích hoạt ${label}` : `Đã kích hoạt ${label}`,
            speedKmh,
            distanceM
          )
        );
      }
    }
  }, [sim.brakeMode, appendLog]);

  useEffect(() => {
    if (prevDecelSourceRef.current !== sim.decelSource) {
      prevDecelSourceRef.current = sim.decelSource;
      if (sim.decelSource === 'en13803_curve') {
        const { aspect, speedKmh, en13803 } = latestAspectInfoRef.current;
        appendLog(
          makeLogEntry(
            aspect,
            'GIAM-TOC-CUA',
            `Giảm tốc đường cong (giới hạn ${Math.round(en13803.en13803LookaheadCeilingKmh)} km/h, dốc ${en13803.gradePermille >= 0 ? '+' : ''}${en13803.gradePermille.toFixed(1)}‰)`,
            speedKmh,
            null
          )
        );
      }
    }
  }, [sim.decelSource, appendLog]);

  const handleDeselectScenario = useCallback(() => {
    const current = latestSimRef.current;
    const idle = createIdleInitialState(current.audioEnabled, {
      autoAtp: current.autoAtp,
      autoAtpBrakeMode: current.autoAtpBrakeMode,
      trackMode: current.trackMode,
    });
    const nextEval = evaluateSignalling(idle);
    prevAspectRef.current = nextEval.aspect;
    prevTrackRef.current = idle.trainTrack;
    prevBrakeModeRef.current = idle.brakeMode;
    prevDecelSourceRef.current = idle.decelSource;
    skipNextBrakeLogRef.current = false;
    setActiveScenario(null);
    setSelectedObstacleId(null);
    setSim(idle);
  }, []);

  const applyScenario = useCallback(
    (id: ScenarioId, useDefaultAtp = false) => {
      const current = latestSimRef.current;
      const nextState = createScenarioState(
        id,
        current.audioEnabled,
        useDefaultAtp
          ? { autoAtp: true, autoAtpBrakeMode: 'service', trackMode: current.trackMode }
          : {
              autoAtp: current.autoAtp,
              autoAtpBrakeMode: current.autoAtpBrakeMode,
              trackMode: current.trackMode,
            }
      );
      const nextEval = evaluateSignalling(nextState);
      prevAspectRef.current = nextEval.aspect;
      prevTrackRef.current = nextState.trainTrack;
      prevBrakeModeRef.current = nextState.brakeMode;
      prevDecelSourceRef.current = nextState.decelSource;
      skipNextBrakeLogRef.current = false;

      setSelectedObstacleId(nextState.obstacles[0]?.id ?? null);
      setSim(nextState);
      setActiveScenario(id);
      appendLog(
        makeLogEntry(
          nextEval.aspect,
          'KICH-BAN',
          `Kích hoạt kịch bản: ${t.scenarios[id].title}`,
          nextState.currentSpeedKmh,
          nextEval.distanceToObstacleM
        )
      );
    },
    [appendLog, t.scenarios]
  );

  const handleSelectScenario = useCallback(
    (id: ScenarioId) => {
      if (activeScenario === id) {
        handleDeselectScenario();
        return;
      }
      applyScenario(id, true);
    },
    [activeScenario, applyScenario, handleDeselectScenario]
  );

  const handleToggleRun = useCallback(() => {
    setSim((prev) => {
      const stoppedAtEndOrCollision =
      prev.collisionOccurred || (!prev.loopMode && prev.trainPositionM >= MODEL_LENGTH_M - 15);
      const stoppedByBrake = prev.brakeMode !== 'none' && prev.currentSpeedKmh <= 0.1;
      const currentEval = evaluateSignalling(prev);
      if (
        !prev.running &&
        (stoppedAtEndOrCollision ||
          (stoppedByBrake &&
            (currentEval.aspect === 'danger' || currentEval.aspect === 'risk')))
      ) {
        return {
          ...prev,
          running: true,
          trainPositionM: 0,
          currentSpeedKmh: 0,
          brakeMode: 'none',
          collisionOccurred: false,
          riskActive: false,
          dangerActive: false,
          autoServiceDelayProgress: null,
          trailPoints: [],
        };
      }
      if (!prev.running && stoppedByBrake) {
        return {
          ...prev,
          running: true,
          brakeMode: 'none',
          collisionOccurred: false,
          riskActive: false,
          dangerActive: false,
          autoServiceDelayProgress: null,
        };
      }
      return { ...prev, running: !prev.running };
    });
  }, []);

  const handleReset = useCallback(() => {
    if (activeScenario) {
      applyScenario(activeScenario, false);
      setLogs([]);
      return;
    }
    handleDeselectScenario();
    setLogs([]);
  }, [activeScenario, applyScenario, handleDeselectScenario]);

  const handleToggleAudio = useCallback(() => {
    setSim((prev) => ({ ...prev, audioEnabled: !prev.audioEnabled }));
  }, []);

  const handleOpenHardware = useCallback(() => {
    setHardwareOpen(true);
  }, []);

  const handleSpeedChange = useCallback((spd: number) => {
    setActiveScenario(null);
    setSim((prev) => ({
      ...prev,
      targetSpeedKmh: spd,
      brakeMode: 'none',
      riskActive: false,
      dangerActive: false,
    }));
  }, []);

  const handleTrainPosChange = useCallback((m: number) => {
    setActiveScenario(null);
    setSim((prev) => {
      let nextTrack = prev.trainTrack;
      if (prev.crossoverClosed) {
        if (prev.trainPositionM < CROSSOVER_END_M && m >= CROSSOVER_END_M) {
          nextTrack = getOtherTrack(prev.trainTrack);
        } else if (prev.trainPositionM >= CROSSOVER_END_M && m < CROSSOVER_END_M) {
          nextTrack = getOtherTrack(prev.trainTrack);
        }
      }
      return {
        ...prev,
        trainTrack: nextTrack,
        trainPositionM: m,
        collisionOccurred: false,
        riskActive: false,
        dangerActive: false,
        autoServiceDelayProgress: null,
        trailPoints:
          m < prev.trainPositionM - 5 || m <= 1
            ? []
            : prev.trailPoints,
      };
    });
  }, []);

  const handleTrainTrackChange = useCallback((track: TrackId) => {
    setActiveScenario(null);
    setSim((prev) => ({
      ...prev,
      trainTrack: track,
      collisionOccurred: false,
      riskActive: false,
      dangerActive: false,
      autoServiceDelayProgress: null,
    }));
  }, []);

  const handleTrackModeChange = useCallback((trackMode: TrackMode) => {
    setSim((prev) => ({
      ...prev,
      trackMode,
      decelSource: trackMode === 'straight' && prev.decelSource === 'en13803_curve' ? 'none' : prev.decelSource,
      decelerationMs2: trackMode === 'straight' && prev.decelSource === 'en13803_curve' ? 0 : prev.decelerationMs2,
    }));
  }, []);

  const handleAutoAtpConfigChange = useCallback(
    (autoAtp: boolean, autoAtpBrakeMode: AutoAtpBrakeMode) => {
      const current = latestSimRef.current;
      const currentEval = evaluateSignalling(current);
      const nextBrakeMode = resolveNextBrakeModeOnAtpChange(
        current,
        autoAtp,
        autoAtpBrakeMode
      );

      if (current.brakeMode === 'none' && nextBrakeMode !== 'none') {
        skipNextBrakeLogRef.current = true;
      }

      setSim((prev) => ({
        ...prev,
        autoAtp,
        autoAtpBrakeMode,
        autoServiceDelayProgress: null,
        brakeMode: resolveNextBrakeModeOnAtpChange(prev, autoAtp, autoAtpBrakeMode),
      }));
      appendLog(
        makeLogEntry(
          currentEval.aspect,
          'ATP-CFG',
          autoAtp
            ? `Bật tự động hãm (${
                autoAtpBrakeMode === 'service' ? 'Hãm thường' : 'Hãm khẩn cấp'
              })`
            : 'Đã tắt chế độ Tự động hãm',
          current.currentSpeedKmh,
          currentEval.distanceToObstacleM
        )
      );
    },
    [appendLog]
  );

  const handleLoopModeChange = useCallback((loopMode: boolean) => {
    setSim((prev) => ({ ...prev, loopMode }));
  }, []);

  const handleSetBrake = (mode: BrakeMode) => {
    if (sim.brakeMode === 'none' && mode !== 'none') {
      skipNextBrakeLogRef.current = true;
    }
    setSim((prev) => ({
      ...prev,
      brakeMode: mode,
      running: mode !== 'none' ? true : prev.running,
      riskActive: mode === 'none' ? false : prev.riskActive,
      dangerActive: mode === 'none' ? false : prev.dangerActive,
      autoServiceDelayProgress: null,
    }));
    appendLog(
      makeLogEntry(
        mode === 'none' ? evaluation.aspect : mode === 'service' ? 'risk' : 'danger',
        mode === 'emergency' ? 'HAM-KHAN' : mode === 'service' ? 'HAM-THUONG' : 'NHA-PHANH',
        mode === 'emergency'
          ? 'Đã kích hoạt Hãm khẩn cấp'
          : mode === 'service'
          ? 'Đã kích hoạt Hãm thường'
          : 'Đã nhả phanh tàu',
        sim.currentSpeedKmh,
        evaluation.distanceToObstacleM
      )
    );
  };

  const handleAddObstacle = (track: ObstacleTrack, positionM: number) => {
    setActiveScenario(null);
    const id = `obs-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    const selectedTemplate = sim.obstacles.find((o) => o.id === selectedObstacleId);
    const newObs: ObstacleItem = {
      id,
      track,
      positionM,
      type: selectedTemplate?.type ?? 'tree',
    };
    setSelectedObstacleId(id);
    setSim((prev) => ({
      ...prev,
      collisionOccurred: false,
      riskActive: false,
      dangerActive: false,
      autoServiceDelayProgress: null,
      obstacles: [...prev.obstacles, newObs],
    }));
    appendLog(
      makeLogEntry(
        'risk',
        'THEM-VC',
        `Thêm vật cản tại ${positionM.toFixed(1)} m (${formatTrackName(track)})`,
        sim.currentSpeedKmh,
        getForwardDistanceM(sim.trainPositionM, positionM, sim.loopMode)
      )
    );
  };

  const handleMoveObstacle = (
    id: string,
    track: ObstacleTrack,
    positionM: number
  ) => {
    setActiveScenario(null);
    setSim((prev) => ({
      ...prev,
      collisionOccurred: false,
      riskActive: false,
      dangerActive: false,
      obstacles: prev.obstacles.map((obs) =>
        obs.id === id ? { ...obs, track, positionM } : obs
      ),
    }));
  };

  const handleUpdateObstacle = (
    id: string,
    patch: Partial<Omit<ObstacleItem, 'id'>>
  ) => {
    setActiveScenario(null);
    setSim((prev) => ({
      ...prev,
      collisionOccurred: false,
      riskActive: false,
      dangerActive: false,
      obstacles: prev.obstacles.map((obs) =>
        obs.id === id ? { ...obs, ...patch } : obs
      ),
    }));
  };

  const handleRemoveObstacle = (id: string) => {
    setActiveScenario(null);
    setSim((prev) => {
      const remaining = prev.obstacles.filter((obs) => obs.id !== id);
      if (selectedObstacleId === id) {
        setSelectedObstacleId(remaining[0]?.id ?? null);
      }
      return {
        ...prev,
        collisionOccurred: false,
        riskActive: false,
        dangerActive: false,
        obstacles: remaining,
      };
    });
  };

  const handleClearAllObstacles = () => {
    setActiveScenario(null);
    setSelectedObstacleId(null);
    setSim((prev) => ({
      ...prev,
      collisionOccurred: false,
      riskActive: false,
      dangerActive: false,
      obstacles: [],
    }));
    appendLog(
      makeLogEntry(
        'safe',
        'XOA-VC',
        'Đã xóa tất cả vật cản khỏi đường ray',
        sim.currentSpeedKmh,
        null
      )
    );
  };

  const serialSupported =
    typeof navigator !== 'undefined' && 'serial' in navigator;

  const handleConnectSerial = async () => {
    try {
      const nav = navigator as unknown as {
        serial?: { requestPort: () => Promise<SerialPortLike> };
      };
      if (!nav.serial) {
        message.warning(t.hardware.serialUnsupported);
        return;
      }
      const port = await nav.serial.requestPort();
      await port.open({ baudRate: 115200 });
      serialPortRef.current = port;
      setSerialConnected(true);
      message.success(t.hardware.serialConnected);

      if (port.readable) {
        const decoder = new TextDecoderStream();
        void port.readable.pipeTo(decoder.writable);
        const reader = decoder.readable.getReader();
        serialReaderRef.current = reader;

        let buffer = '';
        void (async () => {
          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              if (value) {
                buffer += value;
                const lines = buffer.split('\n');
                buffer = lines.pop() ?? '';
                for (const line of lines) {
                  try {
                    const parsed = JSON.parse(line.trim()) as {
                      speed_kmh?: number;
                      train_m?: number;
                      obstacle_m?: number;
                      obstacle_active?: boolean;
                    };
                    setSim((prev) => {
                      let nextObstacles = prev.obstacles;
                      if (parsed.obstacle_active === false) {
                        nextObstacles = [];
                      } else if (typeof parsed.obstacle_m === 'number') {
                        if (prev.obstacles.length === 0) {
                          nextObstacles = [
                            {
                              id: 'serial-1',
                              track: 1,
                              positionM: parsed.obstacle_m,
                              type: 'tree',
                            },
                          ];
                        } else {
                          nextObstacles = prev.obstacles.map((o, i) =>
                            i === 0 ? { ...o, positionM: parsed.obstacle_m! } : o
                          );
                        }
                      }
                      return {
                        ...prev,
                        currentSpeedKmh:
                          typeof parsed.speed_kmh === 'number'
                            ? parsed.speed_kmh
                            : prev.currentSpeedKmh,
                        trainPositionM:
                          typeof parsed.train_m === 'number'
                            ? parsed.train_m
                            : prev.trainPositionM,
                        obstacles: nextObstacles,
                      };
                    });
                  } catch {
                    // Bỏ qua dòng dữ liệu không hợp lệ
                  }
                }
              }
            }
          } catch {
            // Luồng dữ liệu đã đóng
          }
        })();
      }
    } catch {
      message.info(t.hardware.serialDisconnected);
    }
  };

  const handleDisconnectSerial = async () => {
    try {
      await serialReaderRef.current?.cancel();
      await serialPortRef.current?.close();
    } catch {
      // Bỏ qua lỗi khi đóng cổng
    } finally {
      serialReaderRef.current = null;
      serialPortRef.current = null;
      setSerialConnected(false);
    }
  };

  return (
    <Layout style={{ minHeight: '100vh', background: token.colorBgLayout }}>
      <TopControlBar
        t={t}
        isDark={isDark}
        onThemeChange={onThemeChange}
        sim={sim}
        serialConnected={serialConnected}
        onToggleRun={handleToggleRun}
        onReset={handleReset}
        onToggleAudio={handleToggleAudio}
        onOpenHardware={handleOpenHardware}
        onOpenTickets={onOpenTickets}
        onOpenAccounts={onOpenAccounts}
        onOpenEditProfile={() => {
          setEditProfileOpen(true);
        }}
        currentUser={currentUser}
        signingOut={signingOut}
        onSignOut={onSignOut}
      />

      <Layout.Content className="hsr-main-content">
        <Flex vertical gap={16}>
          <SimulationHudPanel
            t={t}
            sim={sim}
            evaluation={evaluation}
            onSetBrake={handleSetBrake}
          />

          <TrackSchematicPanel
            t={t}
            isDark={isDark}
            sim={sim}
            evaluation={evaluation}
            selectedObstacleId={selectedObstacleId}
            onSelectObstacle={setSelectedObstacleId}
            onTrackModeChange={handleTrackModeChange}
            onTrainTrackChange={handleTrainTrackChange}
            onSpeedChange={handleSpeedChange}
            onTrainPosChange={handleTrainPosChange}
            onAddObstacle={handleAddObstacle}
            onMoveObstacle={handleMoveObstacle}
            onUpdateObstacle={handleUpdateObstacle}
            onRemoveObstacle={handleRemoveObstacle}
            onClearAllObstacles={handleClearAllObstacles}
            onToggleCrossover={(closed) => {
              setActiveScenario(null);
              setSim((prev) => ({
                ...prev,
                crossoverClosed: closed,
                collisionOccurred: false,
                riskActive: false,
                dangerActive: false,
              }));
            }}
          />

          <Row gutter={[16, 16]} align="stretch">
            <Col xs={24} xl={13}>
              <ControlDeckPanel
                t={t}
                sim={sim}
                activeScenario={activeScenario}
                onSelectScenario={handleSelectScenario}
                onDeselectScenario={handleDeselectScenario}
                onAutoAtpConfigChange={handleAutoAtpConfigChange}
                onLoopModeChange={handleLoopModeChange}
              />
            </Col>

            <Col xs={24} xl={11}>
              <Suspense fallback={null}>
                <LazyBrakingCurveCard t={t} isDark={isDark} sim={sim} evaluation={evaluation} />
                <MountSignal onMounted={onChartReady} />
              </Suspense>
            </Col>
          </Row>

          <EventLogPanel t={t} logs={logs} onClear={() => setLogs([])} />
        </Flex>
      </Layout.Content>

      <HardwareDrawer
        open={hardwareOpen}
        onClose={() => setHardwareOpen(false)}
        t={t}
        sim={sim}
        evaluation={evaluation}
        serialSupported={serialSupported}
        serialConnected={serialConnected}
        onConnectSerial={handleConnectSerial}
        onDisconnectSerial={handleDisconnectSerial}
      />

      <AntdEditProfileModal
        open={editProfileOpen}
        currentUser={currentUser}
        onClose={() => setEditProfileOpen(false)}
        onProfileUpdated={onProfileUpdated}
      />
    </Layout>
  );
};

class RootErrorBoundary extends Component<
  { children: React.ReactNode; onError?: () => void },
  { hasError: boolean; errorMsg: string; componentStack: string }
> {
  constructor(props: { children: React.ReactNode; onError?: () => void }) {
    super(props);
    this.state = { hasError: false, errorMsg: '', componentStack: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMsg: error.message };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('ERROR_BOUNDARY_CAUGHT:', error.message, info.componentStack);
    this.props.onError?.();
    this.setState({ componentStack: info.componentStack ?? '' });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 48 }}>
          <Result
            status="error"
            title="Giao diện gặp sự cố cập nhật trạng thái"
            subTitle={
              <div>
                <div>{this.state.errorMsg}</div>
                {this.state.componentStack && (
                  <pre style={{ textAlign: 'left', fontSize: 12, marginTop: 12, whiteSpace: 'pre-wrap' }}>
                    {this.state.componentStack}
                  </pre>
                )}
              </div>
            }
            extra={
              <Button
                type="primary"
                onClick={() =>
                  this.setState({ hasError: false, errorMsg: '', componentStack: '' })
                }
              >
                Khôi phục giao diện
              </Button>
            }
          />
        </div>
      );
    }
    return this.props.children;
  }
}

type AppRouteMode = 'app' | 'auth' | 'callback' | 'ticket' | 'accounts' | 'accounts_temp';

function resolveRouteMode(pathname: string): AppRouteMode {
  if (pathname === '/auth/callback' || pathname.startsWith('/auth/callback/')) {
    return 'callback';
  }
  if (pathname === '/auth' || pathname.startsWith('/auth/')) {
    return 'auth';
  }
  if (
    pathname === '/accounts/temp' ||
    pathname.startsWith('/accounts/temp/') ||
    pathname === '/account/temp' ||
    pathname.startsWith('/account/temp/')
  ) {
    return 'accounts_temp';
  }
  if (
    pathname === '/accounts' ||
    pathname.startsWith('/accounts/') ||
    pathname === '/account' ||
    pathname.startsWith('/account/')
  ) {
    return 'accounts';
  }
  if (
    pathname === '/ticket' ||
    pathname.startsWith('/ticket/') ||
    pathname === '/tickets' ||
    pathname.startsWith('/tickets/')
  ) {
    return 'ticket';
  }
  return 'app';
}

const AuthRouteHost: React.FC<{
  mode: 'auth' | 'callback';
  onAuthenticated: () => void;
}> = ({ mode, onAuthenticated }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onAuthenticatedRef = useRef(onAuthenticated);
  onAuthenticatedRef.current = onAuthenticated;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    return mountAuthView({
      container: el,
      mode,
      onAuthenticated: () => onAuthenticatedRef.current(),
    });
  }, [mode]);

  return <div ref={hostRef} />;
};

const TicketsRouteHost: React.FC<{
  currentUser: AuthenticatedUserProfile | null;
  isDark: boolean;
  onThemeChange: (dark: boolean) => void;
  onProfileUpdated: (user: AuthenticatedUserProfile) => void;
  onSignOut: () => void;
  onBackToApp: () => void;
  onOpenAccounts: () => void;
  onUnauthorized: () => void;
}> = ({
  currentUser,
  isDark,
  onThemeChange,
  onProfileUpdated,
  onSignOut,
  onBackToApp,
  onOpenAccounts,
  onUnauthorized,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const onSignOutRef = useRef(onSignOut);
  const onBackRef = useRef(onBackToApp);
  const onAccountsRef = useRef(onOpenAccounts);
  const onUnauthRef = useRef(onUnauthorized);
  const onThemeRef = useRef(onThemeChange);
  const onProfileRef = useRef(onProfileUpdated);
  onSignOutRef.current = onSignOut;
  onBackRef.current = onBackToApp;
  onAccountsRef.current = onOpenAccounts;
  onUnauthRef.current = onUnauthorized;
  onThemeRef.current = onThemeChange;
  onProfileRef.current = onProfileUpdated;

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    return mountTicketsView({
      container: el,
      currentUser,
      isDark,
      signingOut: false,
      onThemeChange: (dark) => onThemeRef.current(dark),
      onProfileUpdated: (user) => onProfileRef.current(user),
      onSignOut: () => onSignOutRef.current(),
      onBackToApp: () => onBackRef.current(),
      onOpenAccounts: () => onAccountsRef.current(),
      onUnauthorized: () => onUnauthRef.current(),
    });
  }, [currentUser]);

  return <div ref={hostRef} />;
};

export function App() {
  const [routeMode, setRouteMode] = useState<AppRouteMode>(() =>
    typeof window !== 'undefined' ? resolveRouteMode(window.location.pathname) : 'app'
  );
  const [authStatus, setAuthStatus] = useState<'checking' | 'signed_in' | 'signed_out'>('checking');
  const [currentUser, setCurrentUser] = useState<AuthenticatedUserProfile | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const [isDark, setIsDark] = useState(false); // Mặc định chế độ Sáng (Light Mode)
  const themeConfig = useMemo(() => getAntdTheme(isDark), [isDark]);
  const [accountsEditProfileOpen, setAccountsEditProfileOpen] = useState(false);

  const [assetsReady, setAssetsReady] = useState(false);
  const [chartReady, setChartReady] = useState(false);
  const [minDelayDone, setMinDelayDone] = useState(false);
  const [percent, setPercent] = useState(16);
  const [isReady, setIsReady] = useState(false);
  const [showSplash, setShowSplash] = useState(true);

  const syncSession = useCallback(async () => {
    try {
      const user = await verifySupabaseSession();
      if (user) {
        setCurrentUser(user);
        setAuthStatus('signed_in');
      } else {
        setCurrentUser(null);
        setAuthStatus('signed_out');
      }
    } catch {
      setCurrentUser(null);
      setAuthStatus('signed_out');
    }
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setRouteMode(resolveRouteMode(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  useEffect(() => {
    void syncSession();
  }, [syncSession]);

  // Enforce route gate before user uses the website
  useEffect(() => {
    if (authStatus === 'checking') return;

    if (
      authStatus === 'signed_out' &&
      (routeMode === 'app' ||
        routeMode === 'ticket' ||
        routeMode === 'accounts' ||
        routeMode === 'accounts_temp')
    ) {
      window.history.replaceState(null, '', '/auth');
      setRouteMode('auth');
      return;
    }

    if (authStatus === 'signed_in' && routeMode === 'auth') {
      window.history.replaceState(null, '', '/');
      setRouteMode('app');
      document.title = 'Mô hình Cảnh báo An toàn Đường sắt Tốc độ cao';
    }
  }, [authStatus, routeMode]);

  const handleOpenTickets = useCallback(() => {
    window.history.pushState(null, '', '/tickets');
    setRouteMode('ticket');
  }, []);

  const handleOpenAccounts = useCallback((tab: 'accounts' | 'temp' = 'accounts') => {
    const targetUrl = tab === 'temp' ? '/accounts/temp' : '/accounts';
    window.history.pushState(null, '', targetUrl);
    setRouteMode(tab === 'temp' ? 'accounts_temp' : 'accounts');
  }, []);

  const handleBackToApp = useCallback(() => {
    window.history.pushState(null, '', '/');
    setRouteMode('app');
    document.title = 'Mô hình Cảnh báo An toàn Đường sắt Tốc độ cao';
  }, []);

  const handleAuthenticated = useCallback(async () => {
    const user = await verifySupabaseSession();
    if (!user) {
      setCurrentUser(null);
      setAuthStatus('signed_out');
      window.history.replaceState(null, '', '/auth?tab=signin');
      setRouteMode('auth');
      return;
    }

    setCurrentUser(user);
    setAuthStatus('signed_in');
    setAssetsReady(false);
    setChartReady(false);
    setMinDelayDone(false);
    setPercent(16);
    setIsReady(false);
    setShowSplash(true);
    window.history.replaceState(null, '', '/');
    setRouteMode('app');
    document.title = 'Mô hình Cảnh báo An toàn Đường sắt Tốc độ cao';
  }, []);

  const handleSessionUnauthorized = useCallback(() => {
    setCurrentUser(null);
    setAuthStatus('signed_out');
    window.history.replaceState(null, '', '/auth?tab=signin');
    setRouteMode('auth');
  }, []);

  const handleSignOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await signOutAll();
      setCurrentUser(null);
      setAuthStatus('signed_out');
      window.history.replaceState(null, '', '/auth?tab=signin');
      setRouteMode('auth');
    } finally {
      setSigningOut(false);
    }
  }, []);

  const handleChartReady = useCallback(() => {
    setChartReady(true);
  }, []);

  const handleBoundaryError = useCallback(() => {
    setShowSplash(false);
  }, []);

  // Preload the active UTT logo, web fonts, lazy ApexCharts bundle, and enforce brief smooth display floor
  useEffect(() => {
    if (routeMode !== 'app' || authStatus !== 'signed_in') {
      return;
    }

    let cancelled = false;

    loadBrakingCurveCard().catch(() => {
      // RootErrorBoundary handles render rejection if Suspense throws
    });

    Promise.all([
      preloadImageAsset(isDark ? logoWhite : logoColourised),
      preloadImageAsset('/utt-sketch-bg.jpg'),
      waitForFonts(),
    ]).then(() => {
      if (!cancelled) {
        setAssetsReady(true);
      }
    });

    const minTimer = window.setTimeout(() => {
      if (!cancelled) {
        setMinDelayDone(true);
      }
    }, 1600);

    return () => {
      cancelled = true;
      window.clearTimeout(minTimer);
    };
  }, [authStatus, routeMode]);

  // Advance displayed progress cleanly toward current readiness milestone
  useEffect(() => {
    if (routeMode !== 'app' || authStatus !== 'signed_in' || !showSplash || isReady) return;

    const target = assetsReady && chartReady ? 94 : assetsReady ? 68 : chartReady ? 58 : 38;
    const intervalId = window.setInterval(() => {
      setPercent((prev) => {
        if (prev >= target) return prev;
        const step = prev < 45 ? 4 : 2;
        return Math.min(target, prev + step);
      });
    }, 60);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [assetsReady, authStatus, chartReady, isReady, routeMode, showSplash]);

  // Lock page scrolling behind the fullscreen splash overlay
  useEffect(() => {
    if (
      routeMode !== 'app' ||
      authStatus !== 'signed_in' ||
      !showSplash ||
      typeof document === 'undefined'
    ) {
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [authStatus, routeMode, showSplash]);

  // Complete progress to 100%, briefly show Ready state, then unmount overlay
  useEffect(() => {
    if (
      routeMode !== 'app' ||
      authStatus !== 'signed_in' ||
      !assetsReady ||
      !chartReady ||
      !minDelayDone ||
      !showSplash
    ) {
      return;
    }

    setPercent(100);
    setIsReady(true);

    const unmountTimer = window.setTimeout(() => {
      setShowSplash(false);
    }, 420);

    return () => {
      window.clearTimeout(unmountTimer);
    };
  }, [assetsReady, authStatus, chartReady, minDelayDone, routeMode, showSplash]);

  if (routeMode === 'auth' || routeMode === 'callback') {
    return <AuthRouteHost mode={routeMode} onAuthenticated={handleAuthenticated} />;
  }

  if (authStatus !== 'signed_in') {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 12,
          background: '#ffffff',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif",
          color: '#555555',
          fontSize: 14,
        }}
      >
        <Spin size="medium" />
        <span>Đang kiểm tra trạng thái đăng nhập...</span>
      </div>
    );
  }

  if (routeMode === 'ticket') {
    return (
      <RootErrorBoundary onError={handleBoundaryError}>
        <TicketsRouteHost
          currentUser={currentUser}
          isDark={isDark}
          onThemeChange={setIsDark}
          onProfileUpdated={setCurrentUser}
          onSignOut={handleSignOut}
          onBackToApp={handleBackToApp}
          onOpenAccounts={() => handleOpenAccounts('accounts')}
          onUnauthorized={handleSessionUnauthorized}
        />
      </RootErrorBoundary>
    );
  }

  if (routeMode === 'accounts' || routeMode === 'accounts_temp') {
    return (
      <ConfigProvider theme={themeConfig} locale={viVN}>
        <AntdApp>
          <RootErrorBoundary onError={handleBoundaryError}>
            <AccountsManagementPage
              activeTab={routeMode === 'accounts_temp' ? 'temp' : 'accounts'}
              currentUser={currentUser}
              isDark={isDark}
              signingOut={signingOut}
              onThemeChange={setIsDark}
              onSwitchTab={(tab) => handleOpenAccounts(tab)}
              onBackToApp={handleBackToApp}
              onOpenTickets={handleOpenTickets}
              onOpenEditProfile={() => setAccountsEditProfileOpen(true)}
              onSignOut={handleSignOut}
              onSelfUpdated={syncSession}
              onUnauthorized={handleSessionUnauthorized}
            />
            <AntdEditProfileModal
              open={accountsEditProfileOpen}
              currentUser={currentUser}
              onClose={() => setAccountsEditProfileOpen(false)}
              onProfileUpdated={setCurrentUser}
            />
          </RootErrorBoundary>
        </AntdApp>
      </ConfigProvider>
    );
  }

  return (
    <ConfigProvider theme={themeConfig} locale={viVN}>
      <AntdApp>
        {showSplash && (
          <LoadingScreen
            t={VI_TEXT}
            isDark={isDark}
            assetsReady={assetsReady}
            chartReady={chartReady}
            isReady={isReady}
            percent={percent}
          />
        )}
        <div aria-hidden={showSplash || undefined}>
          <RootErrorBoundary onError={handleBoundaryError}>
            <DashboardContent
              isDark={isDark}
              onThemeChange={setIsDark}
              onChartReady={handleChartReady}
              onOpenTickets={handleOpenTickets}
              onOpenAccounts={handleOpenAccounts}
              currentUser={currentUser}
              onProfileUpdated={setCurrentUser}
              signingOut={signingOut}
              onSignOut={handleSignOut}
            />
          </RootErrorBoundary>
        </div>
      </AntdApp>
    </ConfigProvider>
  );
}

export default App;
