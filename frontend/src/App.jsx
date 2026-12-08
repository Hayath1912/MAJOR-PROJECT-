import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Flame,
  Wind,
  Cpu,
  Code2,
  Play,
  Pause,
  RotateCcw,
  Thermometer,
  Droplets,
  Activity,
  Usb,
  ArrowDown,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Cable,
  Layers,
  Gauge,
} from 'lucide-react';
import KitchenScene3D from './components/KitchenScene3D';
import HardwareLab3D from './components/HardwareLab3D';
import FirmwareModal from './components/FirmwareModal';
import {
  TelemetryHistoryChart,
  ClassProbabilityBars,
  ModelEvaluationPanel,
} from './components/AnalyticsCharts';
import {
  HARDWARE_COMPONENTS,
  HARDWARE_WIRES,
  WIRE_CATEGORIES,
} from './data/hardwareData';

const PRESET_SCENARIOS = [
  { id: 'idle', label: 'Idle (Off)', stove_on: false, cooking_intensity: 0, smoke_intensity: 0 },
  { id: 'low', label: 'Low Simmer', stove_on: true, cooking_intensity: 24, smoke_intensity: 20 },
  { id: 'medium', label: 'Medium Sauté', stove_on: true, cooking_intensity: 55, smoke_intensity: 50 },
  { id: 'high', label: 'High Sear', stove_on: true, cooking_intensity: 80, smoke_intensity: 75 },
  { id: 'very_high', label: 'Very High Smoke', stove_on: true, cooking_intensity: 98, smoke_intensity: 95 },
];

const ACTIVITY_BADGE_STYLES = {
  Idle: 'bg-[#E6ECE6] text-[#1F3A2E] border-[#BACAB8]',
  Low: 'bg-sky-50 text-sky-900 border-sky-200',
  Medium: 'bg-amber-50 text-amber-900 border-amber-200',
  High: 'bg-orange-50 text-orange-900 border-orange-200',
  'Very High': 'bg-red-50 text-red-900 border-red-200',
};

const INITIAL_FALLBACK_STATE = {
  mode: 'manual',
  data_label: 'SIMULATED SENSOR DATA',
  is_simulated: true,
  auto_phase: 'Manual Control',
  controls: {
    stove_on: false,
    cooking_intensity: 0,
    smoke_intensity: 0,
    time_speed: 1,
    elapsed_seconds: 0,
  },
  sensors: {
    temperature_c: 25.0,
    humidity_percent: 45.0,
    mq135_analog_raw_0_1023: 185.0,
    gp2y1010_analog_raw_0_1023: 855.0,
    gp2y1010_relative_dust_index: 10.5,
  },
  prediction: {
    predicted_activity: 'Idle',
    class_probabilities: { Idle: 1, Low: 0, Medium: 0, High: 0, 'Very High': 0 },
  },
  ventilation: {
    activity_label: 'Idle',
    activity_score: 0.1,
    fan_demand_percent: 37.0,
    serial_command: 'FAN=37.0',
  },
  model_status: {
    loaded: true,
    model_filename: 'random_forest_ecohoods.joblib',
    last_inference_ms: 0,
  },
  hardware_status: {
    serial_connected: false,
    serial_port: null,
    serial_error: null,
    physical_fan_actuation_enabled: false,
    available_ports: [],
  },
  history: [],
  prediction_history: [],
};

function getApiBaseUrl() {
  try {
    const stored = window.localStorage.getItem('ecohoods_api_base');
    if (stored && stored.trim()) return stored.trim().replace(/\/+$/, '');
  } catch {
    // ignore storage restriction
  }
  const envUrl = import.meta.env.VITE_API_BASE_URL || '';
  return String(envUrl).trim().replace(/\/+$/, '');
}

async function apiRequest(path, options = {}) {
  const base = getApiBaseUrl();
  const res = await fetch(`${base}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(errText || `HTTP ${res.status}`);
  }
  return res.json();
}

export default function App() {
  const [twinState, setTwinState] = useState(INITIAL_FALLBACK_STATE);
  const [modelInfo, setModelInfo] = useState(null);
  const [firmwareData, setFirmwareData] = useState(null);
  const [firmwareModalOpen, setFirmwareModalOpen] = useState(false);

  const [isPlaying, setIsPlaying] = useState(true);
  const [backendOnline, setBackendOnline] = useState(true);
  const [statusError, setStatusError] = useState(null);
  const [apiBaseInput, setApiBaseInput] = useState(() => getApiBaseUrl());
  const [reloadNonce, setReloadNonce] = useState(0);

  // Optimistic slider drafts for instant feedback
  const [draftControls, setDraftControls] = useState(INITIAL_FALLBACK_STATE.controls);
  const sliderTimerRef = useRef(null);
  const stepBusyRef = useRef(false);

  // Hardware Lab selection state
  const [selectedComponentId, setSelectedComponentId] = useState('esp32');
  const [selectedWireId, setSelectedWireId] = useState(null);
  const [selectedSerialPort, setSelectedSerialPort] = useState('');

  const syncFromSnapshot = useCallback((snap) => {
    setTwinState(snap);
    setDraftControls(snap.controls);
    setBackendOnline(true);
    setStatusError(null);
    if (
      snap.hardware_status?.available_ports?.length > 0 &&
      !selectedSerialPort
    ) {
      setSelectedSerialPort(snap.hardware_status.available_ports[0].device);
    }
  }, [selectedSerialPort]);

  // Initial load: state + model info + firmware
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [stateRes, modelRes, fwRes] = await Promise.all([
          apiRequest('/api/state'),
          apiRequest('/api/model/info'),
          apiRequest('/api/firmware'),
        ]);
        if (!active) return;
        syncFromSnapshot(stateRes);
        setModelInfo(modelRes);
        setFirmwareData(fwRes);
      } catch (err) {
        if (!active) return;
        setBackendOnline(false);
        setStatusError(
          `Unable to reach Python ML API (${err.message}). Start backend with: python -m src.api_server`
        );
      }
    })();
    return () => {
      active = false;
    };
  }, [syncFromSnapshot, reloadNonce]);

  const latestTwinRef = useRef(twinState);
  latestTwinRef.current = twinState;
  const latestDraftControlsRef = useRef(draftControls);
  latestDraftControlsRef.current = draftControls;

  // Continuous real-time simulation loop
  useEffect(() => {
    const interval = setInterval(async () => {
      if (stepBusyRef.current) return;
      const curState = latestTwinRef.current;
      if (!isPlaying && curState.mode !== 'live') return;
      stepBusyRef.current = true;
      try {
        const nextSnap =
          curState.mode === 'live'
            ? await apiRequest('/api/state')
            : await apiRequest('/api/sim/step', {
                method: 'POST',
                body: JSON.stringify({
                  dt_seconds: 0.65,
                  sync_mode: curState.mode,
                  sync_controls: latestDraftControlsRef.current,
                  sync_sensors: curState.sensors,
                }),
              });
        setTwinState((prev) => {
          // If a stateless serverless worker cold-started, keep appending to prior local history
          if (
            curState.mode !== 'live' &&
            prev.history.length > 1 &&
            nextSnap.history.length <= 2
          ) {
            const latestPt = nextSnap.history[nextSnap.history.length - 1];
            const mergedHistory = latestPt
              ? [...prev.history.slice(-119), latestPt]
              : prev.history;
            const latestPred = nextSnap.prediction_history[0];
            const mergedPreds =
              latestPred &&
              prev.prediction_history[0]?.predicted_activity !== latestPred.predicted_activity
                ? [latestPred, ...prev.prediction_history.slice(0, 19)]
                : prev.prediction_history;
            return {
              ...nextSnap,
              history: mergedHistory,
              prediction_history: mergedPreds,
            };
          }
          return nextSnap;
        });
        // Only overwrite draft controls if user isn't mid-drag
        if (!sliderTimerRef.current) {
          setDraftControls(nextSnap.controls);
        }
        setBackendOnline(true);
      } catch {
        setBackendOnline(false);
      } finally {
        stepBusyRef.current = false;
      }
    }, 650);
    return () => clearInterval(interval);
  }, [isPlaying, twinState.mode]);

  const sendControlsUpdate = useCallback(
    async (patch) => {
      const merged = { ...latestDraftControlsRef.current, ...patch };
      latestDraftControlsRef.current = merged;
      setDraftControls(merged);
      try {
        const snap = await apiRequest('/api/sim/controls', {
          method: 'POST',
          body: JSON.stringify(patch),
        });
        syncFromSnapshot(snap);
      } catch (err) {
        setStatusError(err.message);
      }
    },
    [syncFromSnapshot]
  );

  const handleSliderChange = (field, value) => {
    const numVal = Number(value);
    const nextPatch = {
      [field]: numVal,
      ...(field === 'cooking_intensity' && numVal > 0 && !draftControls.stove_on
        ? { stove_on: true }
        : {}),
    };
    setDraftControls((prev) => ({ ...prev, ...nextPatch }));
    if (sliderTimerRef.current) clearTimeout(sliderTimerRef.current);
    sliderTimerRef.current = setTimeout(async () => {
      sliderTimerRef.current = null;
      await sendControlsUpdate(nextPatch);
    }, 85);
  };

  const handleApplyPreset = async (preset) => {
    await sendControlsUpdate({
      stove_on: preset.stove_on,
      cooking_intensity: preset.cooking_intensity,
      smoke_intensity: preset.smoke_intensity,
    });
  };

  const handleModeChange = async (nextMode) => {
    try {
      const snap = await apiRequest('/api/mode', {
        method: 'POST',
        body: JSON.stringify({ mode: nextMode }),
      });
      syncFromSnapshot(snap);
      if (nextMode === 'auto') setIsPlaying(true);
    } catch (err) {
      setStatusError(err.message);
    }
  };

  const handleResetSimulation = async () => {
    try {
      const snap = await apiRequest('/api/sim/reset', { method: 'POST' });
      syncFromSnapshot(snap);
    } catch (err) {
      setStatusError(err.message);
    }
  };

  const handleConnectSerial = async () => {
    if (!selectedSerialPort) return;
    try {
      const snap = await apiRequest('/api/serial/connect', {
        method: 'POST',
        body: JSON.stringify({ port: selectedSerialPort, baudrate: 115200 }),
      });
      syncFromSnapshot(snap);
    } catch (err) {
      setStatusError(err.message);
    }
  };

  const handleDisconnectSerial = async () => {
    try {
      const snap = await apiRequest('/api/serial/disconnect', { method: 'POST' });
      syncFromSnapshot(snap);
    } catch (err) {
      setStatusError(err.message);
    }
  };

  const handleSelectComponent = useCallback((compId) => {
    setSelectedComponentId(compId);
    setSelectedWireId(null);
  }, []);

  const handleSelectWire = useCallback((wireId) => {
    setSelectedWireId(wireId);
  }, []);

  const activeComponent = useMemo(
    () =>
      HARDWARE_COMPONENTS.find((c) => c.id === selectedComponentId) ||
      HARDWARE_COMPONENTS[0],
    [selectedComponentId]
  );

  const activeWire = useMemo(
    () => HARDWARE_WIRES.find((w) => w.id === selectedWireId) || null,
    [selectedWireId]
  );

  const linkedWires = useMemo(
    () =>
      HARDWARE_WIRES.filter(
        (w) => w.from === selectedComponentId || w.to === selectedComponentId
      ),
    [selectedComponentId]
  );

  const sensors = twinState.sensors || {};
  const prediction = twinState.prediction || {};
  const ventilation = twinState.ventilation || {};
  const hwStatus = twinState.hardware_status || {};
  const currentActivity = prediction.predicted_activity || 'Idle';
  const activityBadgeClass =
    ACTIVITY_BADGE_STYLES[currentActivity] || ACTIVITY_BADGE_STYLES.Idle;

  return (
    <div className="min-h-screen bg-[#FAF9F5] text-[#19231F]">
      {/* Sticky Single-Page Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-[#D8E2D7] bg-[#FAF9F5]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <a href="#hero" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0E3B2E] text-[#FAF9F5] shadow-sm">
              <Wind className="h-5 w-5" />
            </div>
            <div>
              <span className="block font-display text-lg font-semibold tracking-tight text-[#0E3B2E] leading-none">
                ECOHOODS
              </span>
              <span className="hidden text-[11px] font-medium tracking-wide text-[#52796F] sm:block">
                AI-Assisted Demand-Controlled Ventilation
              </span>
            </div>
          </a>

          <nav className="hidden items-center gap-6 text-xs font-semibold text-[#3F4A45] md:flex">
            <a href="#hero" className="hover:text-[#0E3B2E] transition-colors">
              Overview
            </a>
            <a href="#simulator" className="hover:text-[#0E3B2E] transition-colors">
              Virtual Kitchen
            </a>
            <a href="#ai-engine" className="hover:text-[#0E3B2E] transition-colors">
              AI & Telemetry
            </a>
            <a href="#hardware" className="hover:text-[#0E3B2E] transition-colors">
              Hardware Lab
            </a>
            <a href="#project" className="hover:text-[#0E3B2E] transition-colors">
              Project & Evaluation
            </a>
          </nav>

          <div className="flex items-center gap-2.5">
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold sm:inline-flex ${
                backendOnline
                  ? twinState.is_simulated
                    ? 'border-amber-300 bg-amber-50 text-amber-900'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-red-300 bg-red-50 text-red-900'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  backendOnline
                    ? twinState.is_simulated
                      ? 'bg-amber-500'
                      : 'bg-emerald-500'
                    : 'bg-red-500'
                }`}
              />
              {backendOnline ? twinState.data_label : 'API Offline'}
            </span>
            <button
              type="button"
              onClick={() => setFirmwareModalOpen(true)}
              className="eco-btn-press inline-flex items-center gap-1.5 rounded-lg border border-[#0E3B2E]/25 bg-white px-3 py-1.5 text-xs font-semibold text-[#0E3B2E] shadow-sm hover:bg-[#EDF2ED]"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Firmware</span>
            </button>
          </div>
        </div>
      </header>

      {/* Backend Offline Alert (only shown if API unreachable) */}
      {statusError && (
        <div className="mx-auto mt-4 max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{statusError}</span>
            </div>
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  window.localStorage.setItem(
                    'ecohoods_api_base',
                    apiBaseInput.trim().replace(/\/+$/, '')
                  );
                } catch {
                  // ignore storage errors
                }
                setReloadNonce((n) => n + 1);
              }}
            >
              <input
                type="url"
                value={apiBaseInput}
                onChange={(e) => setApiBaseInput(e.target.value)}
                placeholder="https://your-ecohoods-api.onrender.com"
                className="w-64 rounded-lg border border-red-300 bg-white px-2.5 py-1.5 font-mono text-[11px] text-[#19231F]"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#0E3B2E] px-3 py-1.5 font-semibold text-white hover:bg-[#164E3E]"
              >
                Connect API
              </button>
            </form>
          </div>
        </div>
      )}

      <main>
        {/* SECTION 1: HERO CENTERPIECE */}
        <section
          id="hero"
          className="relative overflow-hidden border-b border-[#D8E2D7] bg-gradient-to-b from-[#FAF9F5] via-[#F4F2EA] to-[#EDF2ED]/70 py-12 lg:py-16"
        >
          <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:px-8">
            <div className="lg:col-span-5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#84A98C]/50 bg-[#EDF2ED] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#0E3B2E]">
                <Sparkles className="h-3.5 w-3.5 text-[#52796F]" />
                Interactive Digital Twin • Phase 1 Prototype
              </div>

              <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-[#0E3B2E] sm:text-5xl">
                AI-Assisted Demand-Controlled Kitchen Ventilation
              </h1>

              <p className="mt-4 text-base leading-relaxed text-[#3F4A45]">
                EcoHoods integrates a three-sensor hardware architecture—
                <strong className="font-semibold text-[#19231F]">DHT11</strong>,{' '}
                <strong className="font-semibold text-[#19231F]">MQ-135</strong>, and{' '}
                <strong className="font-semibold text-[#19231F]">GP2Y1010AU0F</strong>—with
                a scikit-learn Random Forest classifier and decoupled fan demand
                controller, demonstrated inside a real-time 3D virtual kitchen and
                hardware bench.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <a
                  href="#simulator"
                  className="eco-btn-press inline-flex items-center gap-2 rounded-xl bg-[#0E3B2E] px-5 py-3 text-sm font-semibold text-[#FAF9F5] shadow-sm hover:bg-[#164E3E]"
                >
                  Launch Interactive Simulation
                  <ArrowDown className="h-4 w-4" />
                </a>
                <a
                  href="#hardware"
                  className="eco-btn-press inline-flex items-center gap-2 rounded-xl border border-[#BACAB8] bg-white px-5 py-3 text-sm font-semibold text-[#19231F] hover:bg-[#EDF2ED]"
                >
                  <Cpu className="h-4 w-4 text-[#52796F]" />
                  Inspect 3D Hardware Lab
                </a>
              </div>

              {/* Compact Grounded Scope Summary */}
              <div className="mt-7 grid grid-cols-3 gap-3 border-t border-[#D8E2D7] pt-5 text-xs">
                <div>
                  <p className="font-mono font-semibold text-[#0E3B2E]">3 Sensors</p>
                  <p className="mt-0.5 text-[#516059]">DHT11, MQ-135, GP2Y1010AU0F</p>
                </div>
                <div>
                  <p className="font-mono font-semibold text-[#0E3B2E]">Random Forest</p>
                  <p className="mt-0.5 text-[#516059]">5 cooking activity classes</p>
                </div>
                <div>
                  <p className="font-mono font-semibold text-[#0E3B2E]">Safe Control</p>
                  <p className="mt-0.5 text-[#516059]">30–100% ref. fan demand</p>
                </div>
              </div>
            </div>

            {/* Right Column: Live 3D Kitchen Preview + Compact Live Panel */}
            <div className="space-y-3 lg:col-span-7">
              <KitchenScene3D twinState={twinState} compact />

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <div className="rounded-xl border border-[#CBD3CA] bg-white px-3 py-2.5 shadow-soft">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#516059]">
                    DHT11 Temp
                  </p>
                  <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0E3B2E]">
                    {sensors.temperature_c != null ? `${sensors.temperature_c.toFixed(1)} °C` : '--'}
                  </p>
                </div>
                <div className="rounded-xl border border-[#CBD3CA] bg-white px-3 py-2.5 shadow-soft">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#516059]">
                    MQ-135 Raw
                  </p>
                  <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0E3B2E]">
                    {sensors.mq135_analog_raw_0_1023 != null
                      ? Math.round(sensors.mq135_analog_raw_0_1023)
                      : '--'}
                  </p>
                </div>
                <div className="rounded-xl border border-[#CBD3CA] bg-white px-3 py-2.5 shadow-soft">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#516059]">
                    Dust Index
                  </p>
                  <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#0E3B2E]">
                    {sensors.gp2y1010_relative_dust_index != null
                      ? sensors.gp2y1010_relative_dust_index.toFixed(1)
                      : '--'}
                  </p>
                </div>
                <div className="rounded-xl border border-[#CBD3CA] bg-white px-3 py-2.5 shadow-soft">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#516059]">
                    AI Activity
                  </p>
                  <p className="mt-0.5 truncate text-sm font-bold text-[#0E3B2E]">
                    {currentActivity}
                  </p>
                </div>
                <div className="col-span-2 rounded-xl border border-[#0E3B2E]/25 bg-[#0E3B2E] px-3 py-2.5 text-[#FAF9F5] shadow-soft sm:col-span-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#BACAB8]">
                    Fan Demand
                  </p>
                  <p className="mt-0.5 font-mono text-base font-semibold tabular-nums text-[#A7F3D0]">
                    {ventilation.fan_demand_percent != null
                      ? `${ventilation.fan_demand_percent.toFixed(1)}%`
                      : '37.0%'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 2: INTERACTIVE VIRTUAL KITCHEN SIMULATOR */}
        <section id="simulator" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#D8E2D7] pb-5">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#52796F]">
                Interactive Digital Twin
              </span>
              <h2 className="mt-1 font-display text-3xl font-semibold text-[#0E3B2E]">
                Virtual Kitchen & Ventilation Control Studio
              </h2>
              <p className="mt-1 max-w-2xl text-sm text-[#516059]">
                Drive virtual cooking intensity and smoke emission, or connect physical ESP32
                telemetry over USB serial. Every adjustment runs live inference through the
                Python Random Forest backend.
              </p>
            </div>

            {/* Mode Switcher Tabs */}
            <div className="inline-flex rounded-xl border border-[#CBD3CA] bg-[#F4F2EA] p-1">
              {[
                { id: 'manual', label: 'Manual Simulation' },
                { id: 'auto', label: 'Automatic Cycle' },
                { id: 'live', label: 'Live Hardware (USB)' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleModeChange(m.id)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                    twinState.mode === m.id
                      ? 'bg-[#0E3B2E] text-[#FAF9F5] shadow-sm'
                      : 'text-[#3F4A45] hover:text-[#0E3B2E]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-7 grid gap-7 lg:grid-cols-12">
            {/* Full Interactive 3D Kitchen Viewport */}
            <div className="space-y-4 lg:col-span-7 xl:col-span-8">
              <KitchenScene3D twinState={twinState} compact={false} />

              {/* Three-Sensor Live Telemetry Cards */}
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border border-[#CBD3CA] bg-white p-4 shadow-soft">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#52796F]">1. DHT11 Sensor</span>
                    <Thermometer className="h-4 w-4 text-sky-600" />
                  </div>
                  <div className="mt-2 flex items-baseline gap-4">
                    <div>
                      <span className="font-mono text-2xl font-semibold tabular-nums text-[#19231F]">
                        {sensors.temperature_c != null ? sensors.temperature_c.toFixed(1) : '--'}
                      </span>
                      <span className="ml-1 text-xs text-[#516059]">°C</span>
                    </div>
                    <div className="flex items-center gap-1 text-sm text-[#3F4A45]">
                      <Droplets className="h-3.5 w-3.5 text-teal-600" />
                      <span className="font-mono font-semibold tabular-nums">
                        {sensors.humidity_percent != null ? `${sensors.humidity_percent.toFixed(1)}%` : '--'}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1.5 font-mono text-[10px] text-[#64748B]">
                    temperature_c • humidity_percent
                  </p>
                </div>

                <div className="rounded-2xl border border-[#CBD3CA] bg-white p-4 shadow-soft">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#52796F]">2. MQ-135 Sensor</span>
                    <Activity className="h-4 w-4 text-amber-600" />
                  </div>
                  <div className="mt-2">
                    <span className="font-mono text-2xl font-semibold tabular-nums text-[#19231F]">
                      {sensors.mq135_analog_raw_0_1023 != null
                        ? sensors.mq135_analog_raw_0_1023.toFixed(1)
                        : '--'}
                    </span>
                    <span className="ml-1.5 text-xs text-[#516059]">raw (0–1023)</span>
                  </div>
                  <p className="mt-1.5 font-mono text-[10px] text-[#64748B]">
                    mq135_analog_raw_0_1023 (uncalibrated)
                  </p>
                </div>

                <div className="rounded-2xl border border-[#CBD3CA] bg-white p-4 shadow-soft">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#52796F]">
                      3. GP2Y1010AU0F Dust
                    </span>
                    <Wind className="h-4 w-4 text-[#0E3B2E]" />
                  </div>
                  <div className="mt-2 flex items-baseline gap-3">
                    <div>
                      <span className="font-mono text-2xl font-semibold tabular-nums text-[#19231F]">
                        {sensors.gp2y1010_relative_dust_index != null
                          ? sensors.gp2y1010_relative_dust_index.toFixed(1)
                          : '--'}
                      </span>
                      <span className="ml-1 text-xs text-[#516059]">idx</span>
                    </div>
                    <span className="font-mono text-xs text-[#516059]">
                      raw{' '}
                      {sensors.gp2y1010_analog_raw_0_1023 != null
                        ? Math.round(sensors.gp2y1010_analog_raw_0_1023)
                        : '--'}
                    </span>
                  </div>
                  <p className="mt-1.5 font-mono text-[10px] text-[#64748B]">
                    relative_dust_index • inverse raw Vo
                  </p>
                </div>
              </div>
            </div>

            {/* Control Console + Ventilation Formula Panel */}
            <div className="space-y-4 lg:col-span-5 xl:col-span-4">
              {twinState.mode === 'live' ? (
                <div className="rounded-2xl border border-[#CBD3CA] bg-white p-5 shadow-soft">
                  <div className="flex items-center gap-2">
                    <Usb className="h-4 w-4 text-[#0E3B2E]" />
                    <h3 className="font-display text-lg font-semibold text-[#19231F]">
                      ESP32 USB Serial Connection
                    </h3>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-[#516059]">
                    Receives real 3-sensor telemetry packets at 115200 baud from{' '}
                    <code className="font-mono">esp32/ecohoods_controller.ino</code>.
                  </p>

                  <div className="mt-4 space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#3F4A45]">
                        Detected Serial Port
                      </label>
                      <select
                        value={selectedSerialPort}
                        onChange={(e) => setSelectedSerialPort(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#CBD3CA] bg-[#FAF9F5] px-3 py-2 text-xs font-mono text-[#19231F]"
                      >
                        {hwStatus.available_ports?.length ? (
                          hwStatus.available_ports.map((p) => (
                            <option key={p.device} value={p.device}>
                              {p.device} — {p.description}
                            </option>
                          ))
                        ) : (
                          <option value="">No USB ESP32 serial port detected</option>
                        )}
                      </select>
                    </div>

                    <div className="flex gap-2">
                      {!hwStatus.serial_connected ? (
                        <button
                          type="button"
                          disabled={!selectedSerialPort}
                          onClick={handleConnectSerial}
                          className="eco-btn-press flex-1 rounded-xl bg-[#0E3B2E] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-40"
                        >
                          Connect 115200 Baud
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleDisconnectSerial}
                          className="eco-btn-press flex-1 rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-900"
                        >
                          Disconnect Serial
                        </button>
                      )}
                    </div>

                    {hwStatus.serial_error && (
                      <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
                        {hwStatus.serial_error}
                      </p>
                    )}

                    <div className="rounded-xl border border-[#E2E6DE] bg-[#FAF9F5] p-3 text-xs text-[#516059]">
                      No physical sensors connected? Switch back to{' '}
                      <button
                        type="button"
                        onClick={() => handleModeChange('manual')}
                        className="font-semibold text-[#0E3B2E] underline"
                      >
                        Manual Simulation
                      </button>{' '}
                      to explore the virtual kitchen anytime.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-[#CBD3CA] bg-white p-5 shadow-soft">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Flame className="h-4 w-4 text-amber-600" />
                      <h3 className="font-display text-lg font-semibold text-[#19231F]">
                        {twinState.mode === 'auto'
                          ? 'Automatic Cycle Schedule'
                          : 'Virtual Cooking Controls'}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setIsPlaying((p) => !p)}
                        className="rounded-lg border border-[#CBD3CA] bg-[#FAF9F5] p-1.5 text-[#19231F] hover:bg-[#EDF2ED]"
                        title={isPlaying ? 'Pause simulation loop' : 'Resume simulation loop'}
                      >
                        {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={handleResetSimulation}
                        className="rounded-lg border border-[#CBD3CA] bg-[#FAF9F5] p-1.5 text-[#19231F] hover:bg-[#EDF2ED]"
                        title="Reset virtual kitchen to clean baseline"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Stove Toggle & Scenarios */}
                  <div className="mt-4 flex items-center justify-between rounded-xl border border-[#E2E6DE] bg-[#FAF9F5] px-3.5 py-2.5">
                    <div>
                      <span className="text-xs font-semibold text-[#19231F]">
                        Gas Hob Burner
                      </span>
                      <span className="block text-[11px] text-[#516059]">
                        {draftControls.stove_on
                          ? 'Active combustion heat & emissions'
                          : 'Off — cooling down toward baseline'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={twinState.mode === 'auto'}
                      onClick={() =>
                        sendControlsUpdate({
                          stove_on: !draftControls.stove_on,
                          cooking_intensity: !draftControls.stove_on
                            ? Math.max(draftControls.cooking_intensity, 45)
                            : 0,
                          smoke_intensity: !draftControls.stove_on
                            ? Math.max(draftControls.smoke_intensity, 35)
                            : 0,
                        })
                      }
                      className={`eco-btn-press rounded-lg px-3.5 py-1.5 text-xs font-bold disabled:opacity-60 ${
                        draftControls.stove_on
                          ? 'bg-amber-600 text-white'
                          : 'bg-[#E2E6DE] text-[#3F4A45]'
                      }`}
                    >
                      {draftControls.stove_on ? 'BURNER ON' : 'BURNER OFF'}
                    </button>
                  </div>

                  {/* Quick Scenario Presets */}
                  {twinState.mode === 'manual' && (
                    <div className="mt-4">
                      <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#516059]">
                        Cooking Scenarios (Tests All 5 ML Classes)
                      </span>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {PRESET_SCENARIOS.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => handleApplyPreset(preset)}
                            className="eco-btn-press rounded-lg border border-[#CBD3CA] bg-[#FAF9F5] px-2.5 py-1 text-[11px] font-medium text-[#19231F] hover:border-[#0E3B2E] hover:bg-[#EDF2ED]"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Sliders */}
                  <div className="mt-4 space-y-4">
                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#3F4A45]">Cooking Heat Intensity</span>
                        <span className="font-mono font-semibold tabular-nums text-[#0E3B2E]">
                          {Math.round(draftControls.cooking_intensity || 0)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        disabled={twinState.mode === 'auto'}
                        value={draftControls.cooking_intensity || 0}
                        onChange={(e) => handleSliderChange('cooking_intensity', e.target.value)}
                        className="eco-slider mt-2 w-full disabled:opacity-50"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-[#3F4A45]">Vapour & Smoke Intensity</span>
                        <span className="font-mono font-semibold tabular-nums text-[#0E3B2E]">
                          {Math.round(draftControls.smoke_intensity || 0)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        disabled={twinState.mode === 'auto'}
                        value={draftControls.smoke_intensity || 0}
                        onChange={(e) => handleSliderChange('smoke_intensity', e.target.value)}
                        className="eco-slider mt-2 w-full disabled:opacity-50"
                      />
                    </div>

                    {/* Simulation Time Speed */}
                    <div className="flex items-center justify-between pt-1 text-xs">
                      <span className="font-semibold text-[#3F4A45]">Time Multiplier</span>
                      <div className="flex gap-1">
                        {[1, 2, 5].map((spd) => (
                          <button
                            key={spd}
                            type="button"
                            onClick={() => sendControlsUpdate({ time_speed: spd })}
                            className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold ${
                              Number(draftControls.time_speed) === spd
                                ? 'bg-[#0E3B2E] text-white'
                                : 'border border-[#CBD3CA] bg-[#FAF9F5] text-[#3F4A45]'
                            }`}
                          >
                            {spd}x
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Decoupled Ventilation Demand Panel */}
              <div className="rounded-2xl border border-[#0E3B2E]/25 bg-[#0E3B2E] p-5 text-[#FAF9F5] shadow-card">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Gauge className="h-4 w-4 text-[#A7F3D0]" />
                    <h3 className="font-display text-lg font-semibold">
                      Ventilation Demand Output
                    </h3>
                  </div>
                  <span className="rounded-md bg-white/10 px-2 py-0.5 font-mono text-[11px] text-[#A7F3D0]">
                    {ventilation.serial_command || 'FAN=37.0'}
                  </span>
                </div>

                <div className="mt-4 flex items-end justify-between">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-[#BACAB8]">
                      Reference Fan Command
                    </p>
                    <p className="mt-0.5 font-mono text-4xl font-semibold tabular-nums text-white">
                      {ventilation.fan_demand_percent != null
                        ? `${ventilation.fan_demand_percent.toFixed(1)}%`
                        : '37.0%'}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11px] text-[#BACAB8]">Activity Score</p>
                    <p className="font-mono text-xl font-semibold text-[#A7F3D0]">
                      {ventilation.activity_score != null
                        ? ventilation.activity_score.toFixed(2)
                        : '0.10'}
                    </p>
                  </div>
                </div>

                <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-white/15">
                  <div
                    className="h-full rounded-full bg-[#84A98C] transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(0, Number(ventilation.fan_demand_percent || 37)))}%`,
                    }}
                  />
                </div>

                <div className="mt-4 rounded-xl border border-white/15 bg-white/5 p-3 text-[11px] leading-relaxed text-[#D8E2D7]">
                  <p className="font-mono text-[#A7F3D0]">
                    Fan Demand = 30 + Activity Score × 70
                  </p>
                  <p className="mt-1">
                    Control calculation is decoupled from Random Forest inference. Reference
                    percentage does not equate to measured fan RPM or airflow, and physical
                    hardware actuation remains disabled (<code className="font-mono">ENABLE_FAN_ACTUATION = 0</code>).
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: LIVE AI ENGINE & TELEMETRY */}
        <section
          id="ai-engine"
          className="border-y border-[#D8E2D7] bg-[#F4F2EA] py-14"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mb-7">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#52796F]">
                Scikit-Learn Inference & Signal History
              </span>
              <h2 className="mt-1 font-display text-3xl font-semibold text-[#0E3B2E]">
                Real-Time Random Forest Engine & Telemetry
              </h2>
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
              {/* Live ML Inference Card */}
              <div className="rounded-2xl border border-[#CBD3CA] bg-[#FAF9F5] p-5 shadow-soft lg:col-span-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-[#52796F]">
                      Predicted Activity Level
                    </p>
                    <div className="mt-2 flex items-center gap-2.5">
                      <span
                        className={`inline-flex items-center rounded-full border px-3.5 py-1 text-sm font-bold ${activityBadgeClass}`}
                      >
                        {currentActivity}
                      </span>
                      <span className="font-mono text-xs text-[#516059]">
                        {twinState.model_status?.last_inference_ms != null
                          ? `${twinState.model_status.last_inference_ms.toFixed(2)} ms`
                          : '--'}
                      </span>
                    </div>
                  </div>
                  <span className="rounded-lg border border-[#CBD3CA] bg-white px-2.5 py-1 font-mono text-[11px] text-[#3F4A45]">
                    {twinState.model_status?.model_filename || 'random_forest_ecohoods.joblib'}
                  </span>
                </div>

                <div className="mt-5">
                  <p className="mb-2.5 text-xs font-semibold text-[#19231F]">
                    5-Class Probability Distribution
                  </p>
                  <ClassProbabilityBars
                    probabilities={prediction.class_probabilities}
                    predictedActivity={currentActivity}
                  />
                </div>

                <div className="mt-5 rounded-xl border border-[#E2E6DE] bg-white p-3.5 text-xs">
                  <p className="font-semibold text-[#19231F]">5-Feature Vector Sent to Backend</p>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 font-mono text-[11px] text-[#3F4A45]">
                    <span>temperature_c: {sensors.temperature_c?.toFixed(2)}</span>
                    <span>humidity_percent: {sensors.humidity_percent?.toFixed(2)}</span>
                    <span>mq135_raw: {sensors.mq135_analog_raw_0_1023?.toFixed(1)}</span>
                    <span>gp2y_raw: {sensors.gp2y1010_analog_raw_0_1023?.toFixed(1)}</span>
                    <span className="col-span-2">
                      gp2y1010_relative_dust_index:{' '}
                      {sensors.gp2y1010_relative_dust_index?.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Telemetry Charts */}
              <div className="lg:col-span-7">
                <TelemetryHistoryChart
                  history={twinState.history}
                  predictionHistory={twinState.prediction_history}
                />
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 4: INTERACTIVE 3D HARDWARE LABORATORY & WIRING INSPECTOR */}
        <section id="hardware" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#D8E2D7] pb-5">
            <div>
              <span className="text-xs font-semibold uppercase tracking-wider text-[#52796F]">
                Embedded Systems Architecture
              </span>
              <h2 className="mt-1 font-display text-3xl font-semibold text-[#0E3B2E]">
                Interactive 3D Hardware Laboratory & Pin Inspector
              </h2>
              <p className="mt-1 max-w-3xl text-sm text-[#516059]">
                Inspect every fixed-scope component—ESP32, DHT11, MQ-135, GP2Y1010AU0F,
                L298N driver, LM2596 buck converter, 12V supply, 12V fan, breadboard,
                resistors, and capacitors—alongside conceptual 3D wiring and actual firmware.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setFirmwareModalOpen(true)}
              className="eco-btn-press inline-flex items-center gap-2 rounded-xl bg-[#0E3B2E] px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#164E3E]"
            >
              <Code2 className="h-4 w-4" />
              View ESP32 Firmware (.ino)
            </button>
          </div>

          {/* Quick Component Pills */}
          <div className="mt-5 flex flex-wrap gap-1.5">
            {HARDWARE_COMPONENTS.map((comp) => (
              <button
                key={comp.id}
                type="button"
                onClick={() => handleSelectComponent(comp.id)}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  selectedComponentId === comp.id && !selectedWireId
                    ? 'bg-[#0E3B2E] text-white'
                    : comp.id === 'lm393_note'
                    ? 'border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                    : 'border border-[#CBD3CA] bg-white text-[#3F4A45] hover:bg-[#EDF2ED]'
                }`}
              >
                {comp.shortLabel}
              </button>
            ))}
          </div>

          <div className="mt-5 grid gap-6 lg:grid-cols-12">
            {/* 3D Bench Viewport */}
            <div className="lg:col-span-7">
              <HardwareLab3D
                selectedComponentId={selectedComponentId}
                selectedWireId={selectedWireId}
                onSelectComponent={handleSelectComponent}
                onSelectWire={handleSelectWire}
              />
            </div>

            {/* Hardware & Wire Inspector Drawer */}
            <div className="rounded-2xl border border-[#CBD3CA] bg-white p-5 shadow-soft lg:col-span-5">
              {activeWire ? (
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                        style={{
                          backgroundColor:
                            WIRE_CATEGORIES[activeWire.category]?.color || '#334155',
                        }}
                      >
                        <Cable className="h-3 w-3" />
                        {WIRE_CATEGORIES[activeWire.category]?.label || activeWire.category}
                      </span>
                      <h3 className="mt-2 font-display text-xl font-semibold text-[#0E3B2E]">
                        {activeWire.fromPin} → {activeWire.toPin}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedWireId(null)}
                      className="rounded-lg border border-[#CBD3CA] px-2.5 py-1 text-xs font-medium text-[#3F4A45] hover:bg-[#FAF9F5]"
                    >
                      Back to Module
                    </button>
                  </div>

                  <dl className="mt-4 space-y-3 text-xs">
                    <div className="rounded-xl bg-[#FAF9F5] p-3">
                      <dt className="font-semibold text-[#52796F]">Voltage / Signal Level</dt>
                      <dd className="mt-1 font-mono text-[#19231F]">{activeWire.voltage}</dd>
                    </div>
                    <div className="rounded-xl bg-[#FAF9F5] p-3">
                      <dt className="font-semibold text-[#52796F]">Verification Status</dt>
                      <dd className="mt-1 text-[#19231F]">{activeWire.status}</dd>
                    </div>
                    <div className="flex flex-wrap gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => handleSelectComponent(activeWire.from)}
                        className="rounded-lg border border-[#CBD3CA] px-3 py-1.5 font-semibold text-[#0E3B2E] hover:bg-[#EDF2ED]"
                      >
                        Inspect {activeWire.from.toUpperCase()}
                      </button>
                      {activeWire.to !== 'laptop_link' && (
                        <button
                          type="button"
                          onClick={() => handleSelectComponent(activeWire.to)}
                          className="rounded-lg border border-[#CBD3CA] px-3 py-1.5 font-semibold text-[#0E3B2E] hover:bg-[#EDF2ED]"
                        >
                          Inspect {activeWire.to.toUpperCase()}
                        </button>
                      )}
                    </div>
                  </dl>
                </div>
              ) : (
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#52796F]">
                        Hardware Module Inspector
                      </span>
                      <h3 className="mt-0.5 font-display text-xl font-semibold text-[#0E3B2E]">
                        {activeComponent.name}
                      </h3>
                    </div>
                  </div>

                  {activeComponent.image && (
                    <div className="mt-3 flex h-36 items-center justify-center overflow-hidden rounded-xl border border-[#E2E6DE] bg-[#FAF9F5] p-2">
                      <img
                        src={activeComponent.image}
                        alt={activeComponent.name}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  )}

                  <div className="mt-4 space-y-2.5 text-xs leading-relaxed">
                    <div>
                      <span className="font-semibold text-[#0E3B2E]">Purpose: </span>
                      <span className="text-[#3F4A45]">{activeComponent.purpose}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#0E3B2E]">Operating Principle: </span>
                      <span className="text-[#3F4A45]">{activeComponent.howItWorks}</span>
                    </div>
                    <div>
                      <span className="font-semibold text-[#0E3B2E]">Electrical Notes: </span>
                      <span className="text-[#3F4A45]">{activeComponent.electrical}</span>
                    </div>
                    <div className="rounded-xl border border-amber-200 bg-amber-50/75 px-3 py-2 text-[11px] text-amber-950">
                      <span className="font-semibold">Status: </span>
                      {activeComponent.verificationStatus}
                    </div>
                  </div>

                  {/* ESP32 Pin Assignment Table */}
                  {activeComponent.pins && (
                    <div className="mt-4">
                      <p className="mb-1.5 text-xs font-semibold text-[#19231F]">
                        ESP32 Firmware Pin Assignments
                      </p>
                      <div className="max-h-44 overflow-auto rounded-xl border border-[#E2E6DE]">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-[#F4F2EA] text-[#516059]">
                            <tr>
                              <th className="px-2.5 py-1.5">Pin</th>
                              <th className="px-2.5 py-1.5">Connection</th>
                              <th className="px-2.5 py-1.5">State</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activeComponent.pins.map((row) => (
                              <tr key={row.pin} className="border-t border-[#E2E6DE]">
                                <td className="px-2.5 py-1.5 font-mono font-semibold text-[#0E3B2E]">
                                  {row.pin}
                                </td>
                                <td className="px-2.5 py-1.5 text-[#19231F]">{row.target}</td>
                                <td className="px-2.5 py-1.5 text-[#516059]">{row.status}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Connected Bench Wires */}
                  {linkedWires.length > 0 && (
                    <div className="mt-4">
                      <p className="mb-1.5 text-xs font-semibold text-[#19231F]">
                        Connected Signal & Power Wires (Click to Highlight in 3D)
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {linkedWires.map((w) => (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => handleSelectWire(w.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD3CA] bg-[#FAF9F5] px-2.5 py-1 text-[11px] font-medium text-[#19231F] hover:border-[#0E3B2E]"
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{
                                backgroundColor:
                                  WIRE_CATEGORIES[w.category]?.color || '#64748B',
                              }}
                            />
                            {w.fromPin} → {w.toPin}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* SECTION 5: PROJECT ARCHITECTURE, SCIENTIFIC BASIS & MODEL EVALUATION */}
        <section
          id="project"
          className="border-t border-[#D8E2D7] bg-[#F4F2EA] py-14"
        >
          <div className="mx-auto max-w-7xl space-y-12 px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <span className="text-xs font-semibold uppercase tracking-wider text-[#52796F]">
                Academic Engineering Documentation
              </span>
              <h2 className="mt-1 font-display text-3xl font-semibold text-[#0E3B2E]">
                Project Objectives, System Architecture & Evaluation
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#3F4A45]">
                Complete alignment of physical three-sensor hardware design, physics-inspired
                simulation engine, Random Forest classification pipeline, and safety-first
                ventilation control.
              </p>
            </div>

            {/* End-to-End Architecture Flow Cards */}
            <div className="grid gap-4 md:grid-cols-4">
              {[
                {
                  step: '01 • Edge Acquisition',
                  title: '3-Sensor ESP32 Node',
                  desc: 'DHT11 (GPIO 4), MQ-135 (GPIO 34), and GP2Y1010AU0F (GPIO 35 / GPIO 25) capture temperature, humidity, volatile gas response, and optical dust index.',
                },
                {
                  step: '02 • Preprocessing',
                  title: 'Validated Feature Vector',
                  desc: 'Data validation, leak-free train/test split, and exact 5-feature ordering via EcoHoodsPreprocessor (simulation or USB 115200 baud serial).',
                },
                {
                  step: '03 • AI Classification',
                  title: 'Random Forest Model',
                  desc: 'Scikit-learn ensemble (100 decision trees) classifies ambient conditions into Idle, Low, Medium, High, or Very High.',
                },
                {
                  step: '04 • Safe Control',
                  title: 'Decoupled Fan Demand',
                  desc: 'Maps predicted activity score (0.10–0.95) through Fan Demand = 30 + Activity × 70% prior to future L298N/12V fan actuation.',
                },
              ].map((card) => (
                <div
                  key={card.step}
                  className="rounded-2xl border border-[#CBD3CA] bg-[#FAF9F5] p-5 shadow-soft"
                >
                  <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#52796F]">
                    {card.step}
                  </p>
                  <h3 className="mt-1.5 font-display text-lg font-semibold text-[#0E3B2E]">
                    {card.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#3F4A45]">{card.desc}</p>
                </div>
              ))}
            </div>

            {/* Problem, Approach, Outcome, Status Matrix */}
            <div className="grid gap-6 md:grid-cols-2">
              <div className="rounded-2xl border border-[#CBD3CA] bg-[#FAF9F5] p-6">
                <div className="flex items-center gap-2 text-[#0E3B2E]">
                  <Layers className="h-4 w-4" />
                  <h3 className="font-display text-xl font-semibold">
                    Engineering Scope & Simulation Basis
                  </h3>
                </div>
                <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#3F4A45]">
                  <li>
                    <strong className="text-[#19231F]">Problem:</strong> Conventional range
                    hoods operate at fixed manual speeds, wasting energy during light
                    simmering or failing to respond promptly to sudden vapour surges.
                  </li>
                  <li>
                    <strong className="text-[#19231F]">Physics-Inspired Twin:</strong>{' '}
                    Virtual stove controls integrate thermal rise, moisture diffusion, MQ-135
                    gas build-up, inverse GP2Y1010AU0F raw attenuation, and extraction decay
                    proportional to commanded fan demand.
                  </li>
                  <li>
                    <strong className="text-[#19231F]">Honest Sensor Semantics:</strong>{' '}
                    MQ-135 provides an uncalibrated volatile gas-sensitive response;
                    GP2Y1010AU0F reports an optical raw reading and relative dust-response
                    index rather than calibrated environmental concentration units.
                  </li>
                </ul>
              </div>

              <div className="rounded-2xl border border-[#CBD3CA] bg-[#FAF9F5] p-6">
                <div className="flex items-center gap-2 text-[#0E3B2E]">
                  <ShieldCheck className="h-4 w-4" />
                  <h3 className="font-display text-xl font-semibold">
                    Current Verification Status (Phase 1)
                  </h3>
                </div>
                <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#3F4A45]">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span>
                      Python ML training, evaluation, prediction, ventilation logic, and USB
                      serial protocol implemented and covered by automated pytest checks.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span>
                      Interactive 3D Virtual Kitchen & 3D Hardware Laboratory wired directly to
                      the live scikit-learn Random Forest FastAPI service.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                    <span>
                      Physical breadboard assembly, resistor voltage dividers, LM2596 5V trim,
                      and L298N-to-12V-fan stall current compatibility remain pending bench
                      testing; physical fan actuation is safely disabled in firmware.
                    </span>
                  </li>
                </ul>
              </div>
            </div>

            {/* Real Scikit-Learn Evaluation Panel */}
            <div>
              <h3 className="mb-4 font-display text-2xl font-semibold text-[#0E3B2E]">
                Model Evaluation Artifacts (Phase 1 Development Dataset)
              </h3>
              <ModelEvaluationPanel modelInfo={modelInfo} />
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#D8E2D7] bg-[#0E3B2E] py-8 text-xs text-[#D8E2D7]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div>
            <p className="font-display text-base font-semibold text-white">ECOHOODS</p>
            <p className="mt-0.5 text-[#BACAB8]">
              AI-Assisted Demand-Controlled Kitchen Ventilation • Virtual Prototype & ML Studio
            </p>
          </div>
          <p className="font-mono text-[11px] text-[#BACAB8]">
            Fixed Scope: DHT11 • MQ-135 • GP2Y1010AU0F • ESP32 • Random Forest
          </p>
        </div>
      </footer>

      {/* ESP32 Firmware Modal */}
      <FirmwareModal
        isOpen={firmwareModalOpen}
        onClose={() => setFirmwareModalOpen(false)}
        firmware={firmwareData}
      />
    </div>
  );
}
