import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Hand,
  Home,
  Play,
  RotateCcw,
  Sliders,
  Square,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TABLE_Y, WORKSPACE_BOUNDS } from '../sim/kinematics';
import type {
  CameraPreset,
  ControlMode,
  GestureType,
  JointAngles,
  TelemetrySnapshot,
  Vec3,
} from '../sim/types';

export type DockTab = 'teleop' | 'webcam' | 'joints' | 'camera';

interface ControlDockProps {
  telemetry: TelemetrySnapshot;
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeTab: DockTab;
  onTabChange: (tab: DockTab) => void;
  directDrag: boolean;
  onToggleDirectDrag: (enabled: boolean) => void;
  cameraPreset: CameraPreset;
  onCameraPreset: (preset: CameraPreset) => void;
  audioEnabled: boolean;
  onToggleAudio: () => void;
  webcamActive: boolean;
  webcamBackend: string;
  webcamError: string | null;
  onToggleWebcam: () => void;
  onPreviewCanvasMount: (canvas: HTMLCanvasElement | null) => void;
  onSetTarget: (partial: Partial<Vec3>) => void;
  onSetWristRoll: (rad: number) => void;
  onToggleGripper: () => void;
  onTriggerGesture: (gesture: GestureType) => void;
  onSetJoint: (key: keyof JointAngles, val: number) => void;
  onToggleAuto: () => void;
  onGoHome: () => void;
  onResetBlocks: () => void;
  onSnapBlock: (blockId: string) => void;
}

const radToDeg = (r: number) => Math.round((r * 180) / Math.PI);

const GESTURE_LABELS: Record<GestureType, string> = {
  open_palm: 'Open Palm',
  pinch: 'Pinch Grasp',
  fist: 'Fist Lift',
  peace: 'Wrist Twist',
  none: 'No Hand',
};

const QUICK_BLOCKS = [
  { id: 'blk-crimson', label: 'Crimson Alloy (Zone A)', swatch: '#D94841' },
  { id: 'blk-cobalt', label: 'Cobalt Core (Zone B)', swatch: '#2D6CDF' },
  { id: 'blk-amber', label: 'Amber Sensor (Zone C)', swatch: '#E08E2B' },
  { id: 'blk-crimson-2', label: 'Crimson Cell (Zone A)', swatch: '#C83E37' },
];

export const ControlDock: React.FC<ControlDockProps> = ({
  telemetry,
  collapsed,
  onToggleCollapse,
  activeTab,
  onTabChange,
  directDrag,
  onToggleDirectDrag,
  cameraPreset,
  onCameraPreset,
  audioEnabled,
  onToggleAudio,
  webcamActive,
  webcamBackend,
  webcamError,
  onToggleWebcam,
  onPreviewCanvasMount,
  onSetTarget,
  onSetWristRoll,
  onToggleGripper,
  onTriggerGesture,
  onSetJoint,
  onToggleAuto,
  onGoHome,
  onResetBlocks,
  onSnapBlock,
}) => {
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const [wristRollUi, setWristRollUi] = useState(0);

  useEffect(() => {
    if (activeTab === 'webcam' && previewRef.current) {
      onPreviewCanvasMount(previewRef.current);
    } else {
      onPreviewCanvasMount(null);
    }
    return () => onPreviewCanvasMount(null);
  }, [activeTab, webcamActive, onPreviewCanvasMount]);

  const isClosed = telemetry.joints.aperture < 0.56;
  const isAuto = telemetry.controlMode === 'auto';

  const tabs: Array<{ id: DockTab; label: string; icon: React.ReactNode }> = [
    { id: 'teleop', label: 'Teleop', icon: <Hand className="w-3.5 h-3.5" /> },
    { id: 'webcam', label: 'Webcam Gestures', icon: <Video className="w-3.5 h-3.5" /> },
    { id: 'joints', label: 'Joints & IK', icon: <Sliders className="w-3.5 h-3.5" /> },
    { id: 'camera', label: 'Camera', icon: <Camera className="w-3.5 h-3.5" /> },
  ];

  const renderModeNotice = (mode: ControlMode) => {
    if (mode === 'auto') return `Auto Routine · ${telemetry.autoPhase}`;
    if (mode === 'webcam') {
      return webcamActive
        ? `Camera Active · ${GESTURE_LABELS[telemetry.gesture]}`
        : 'Camera Paused';
    }
    if (mode === 'joints') return 'Direct Joint Space';
    return directDrag
      ? 'Drag table to move · Right-drag to orbit · Space to grasp'
      : 'Left-drag to orbit · Shift+Drag to move · Space to grasp';
  };

  return (
    <div
      className="fixed bottom-4 left-1/2 z-20 w-[min(940px,95vw)] pointer-events-none transition-transform duration-300 ease-out"
      style={{
        transform: collapsed
          ? 'translate(-50%, calc(100% - 26px))'
          : 'translate(-50%, 0)',
      }}
    >
      {/* Top-edge collapse handle */}
      <div className="flex justify-center mb-1.5">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={!collapsed}
          className="pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-1 text-xs font-medium text-slate-300 bg-[#131822]/95 hover:bg-[#1a2130] border border-white/12 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400"
        >
          {collapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>Show Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Hide Controls</span>
            </>
          )}
        </button>
      </div>

      {/* Main unified bottom dock container (solid dark slate surface, zero backdrop-blur) */}
      <div className="pointer-events-auto bg-[#12161f]/96 border border-white/12 rounded-xl shadow-2xl overflow-hidden">
        {/* Dock Header Row: Segmented Tabs + Primary Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-white/10">
          {/* Segmented Tab Controls */}
          <div className="flex items-center gap-1 p-1 bg-[#0b0e14] rounded-lg border border-white/8">
            {tabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onTabChange(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#222938] text-slate-50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Primary Simulation Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onToggleGripper}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isClosed
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                  : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
              }`}
            >
              {isClosed ? 'Release Grip' : 'Pinch Grasp'}
            </button>

            <button
              type="button"
              onClick={onToggleAuto}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isAuto
                  ? 'bg-sky-500/20 border-sky-400/50 text-sky-200 hover:bg-sky-500/30'
                  : 'bg-[#1a202c] border-white/12 text-slate-200 hover:bg-[#242c3b]'
              }`}
            >
              {isAuto ? (
                <>
                  <Square className="w-3 h-3" />
                  <span>Stop Auto</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3" />
                  <span>Auto Pick &amp; Place</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={onResetBlocks}
              title="Reset Blocks & Pose (R)"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-300 bg-[#1a202c] hover:bg-[#242c3b] border border-white/12 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>

            <button
              type="button"
              onClick={onToggleAudio}
              aria-label={audioEnabled ? 'Mute servo audio' : 'Enable servo audio'}
              title={audioEnabled ? 'Mute servo audio' : 'Enable servo audio'}
              className="p-2 text-slate-300 bg-[#1a202c] hover:bg-[#242c3b] border border-white/12 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              {audioEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-slate-500" />
              )}
            </button>
          </div>
        </div>

        {/* Active Tab Workspace */}
        <div className="px-4 py-3">
          {activeTab === 'teleop' && (
            <div className="space-y-3">
              {/* Row 1: Cartesian Target Sliders */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <label className="block">
                  <div className="flex justify-between text-xs text-slate-400 mb-1">
                    <span>X Lateral</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {telemetry.targetPos.x.toFixed(2)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    className="robo-slider w-full"
                    min={WORKSPACE_BOUNDS.minX}
                    max={WORKSPACE_BOUNDS.maxX}
                    step={0.005}
                    value={telemetry.targetPos.x}
                    onChange={(e) => onSetTarget({ x: parseFloat(e.target.value) })}
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-xs text-slate-400 mb-1">
                    <span>Z Depth</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {telemetry.targetPos.z.toFixed(2)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    className="robo-slider w-full"
                    min={WORKSPACE_BOUNDS.minZ}
                    max={WORKSPACE_BOUNDS.maxZ}
                    step={0.005}
                    value={telemetry.targetPos.z}
                    onChange={(e) => onSetTarget({ z: parseFloat(e.target.value) })}
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-xs text-slate-400 mb-1">
                    <span>Height Above Table</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {(telemetry.targetPos.y - TABLE_Y).toFixed(2)} m
                    </span>
                  </div>
                  <input
                    type="range"
                    className="robo-slider w-full"
                    min={WORKSPACE_BOUNDS.minY}
                    max={WORKSPACE_BOUNDS.maxY}
                    step={0.005}
                    value={telemetry.targetPos.y}
                    onChange={(e) => onSetTarget({ y: parseFloat(e.target.value) })}
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-xs text-slate-400 mb-1">
                    <span>Wrist Roll</span>
                    <span className="font-mono tabular-nums text-slate-200">
                      {radToDeg(wristRollUi)}°
                    </span>
                  </div>
                  <input
                    type="range"
                    className="robo-slider w-full"
                    min={-Math.PI}
                    max={Math.PI}
                    step={0.04}
                    value={wristRollUi}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setWristRollUi(v);
                      onSetWristRoll(v);
                    }}
                  />
                </label>
              </div>

              {/* Row 2: Gesture Quick-Actions + Pointer Mode Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-white/8">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-slate-400 mr-1">Gestures:</span>
                  {(
                    [
                      ['open_palm', 'Open Palm'],
                      ['pinch', 'Pinch Grasp'],
                      ['fist', 'Fist Lift'],
                      ['peace', 'Twist Wrist'],
                    ] as Array<[GestureType, string]>
                  ).map(([g, label]) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => onTriggerGesture(g)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        telemetry.gesture === g
                          ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                          : 'bg-[#191f2b] border-white/10 text-slate-300 hover:bg-[#232b3b]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={onGoHome}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border bg-[#191f2b] border-white/10 text-slate-300 hover:bg-[#232b3b] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Home className="w-3 h-3" />
                    <span>Home</span>
                  </button>
                </div>

                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <div className="flex items-center gap-1 p-0.5 bg-[#0b0e14] rounded-md border border-white/8">
                    <button
                      type="button"
                      onClick={() => onToggleDirectDrag(true)}
                      className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        directDrag
                          ? 'bg-[#222938] text-slate-100'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Direct Drag
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleDirectDrag(false)}
                      className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        !directDrag
                          ? 'bg-[#222938] text-slate-100'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      Orbit First
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'webcam' && (
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4">
              {/* Compact Live Mirrored Hand-Tracking Feed inside the dock */}
              <div className="relative w-44 h-28 bg-[#0b0e14] border border-white/12 rounded-lg overflow-hidden shrink-0 flex items-center justify-center">
                <canvas
                  ref={previewRef}
                  width={176}
                  height={112}
                  className={`w-full h-full object-cover ${webcamActive ? 'block' : 'hidden'}`}
                />
                {!webcamActive && (
                  <div className="text-center px-3">
                    <VideoOff className="w-5 h-5 text-slate-500 mx-auto mb-1" />
                    <p className="text-[11px] text-slate-400">Camera inactive</p>
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Real-Time Hand Gesture Teleoperation
                    </h3>
                    <p className="text-xs text-slate-400">
                      Move your hand in front of the webcam to position the 6-DOF end effector.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleWebcam}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      webcamActive
                        ? 'bg-rose-600 hover:bg-rose-500 text-white'
                        : 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                    }`}
                  >
                    {webcamActive ? (
                      <>
                        <VideoOff className="w-3.5 h-3.5" />
                        <span>Stop Camera</span>
                      </>
                    ) : (
                      <>
                        <Video className="w-3.5 h-3.5" />
                        <span>Enable Camera</span>
                      </>
                    )}
                  </button>
                </div>

                {webcamError ? (
                  <p className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/30 rounded-md px-3 py-1.5">
                    {webcamError} Use the Teleop tab or drag directly on the 3D workbench instead.
                  </p>
                ) : (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                    <span>Open Palm: Track &amp; Release</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span>Pinch Thumb + Index: Grasp</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span>Closed Fist: Carry High</span>
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span>Two Fingers: Roll Wrist</span>
                    {webcamActive && (
                      <>
                        <span className="text-slate-600" aria-hidden="true">·</span>
                        <span className="font-mono text-amber-300">
                          {webcamBackend === 'mediapipe'
                            ? '21-Landmark MediaPipe'
                            : 'Canvas Vision Tracker'}
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'joints' && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
              {(
                [
                  ['q1', 'J1 Waist', -2.6, 2.6, `${radToDeg(telemetry.joints.q1)}°`],
                  ['q2', 'J2 Shoulder', -1.2, 1.5, `${radToDeg(telemetry.joints.q2)}°`],
                  ['q3', 'J3 Elbow', 0.1, 2.5, `${radToDeg(telemetry.joints.q3)}°`],
                  ['q4', 'J4 Wrist Pitch', -0.6, 3.2, `${radToDeg(telemetry.joints.q4)}°`],
                  ['q5', 'J5 Wrist Roll', -Math.PI, Math.PI, `${radToDeg(telemetry.joints.q5)}°`],
                  [
                    'aperture',
                    'Gripper Jaw',
                    0,
                    1,
                    `${Math.round(telemetry.joints.aperture * 108)} mm`,
                  ],
                ] as Array<[keyof JointAngles, string, number, number, string]>
              ).map(([key, label, min, max, formatted]) => (
                <label key={key} className="block">
                  <div className="flex justify-between text-xs text-slate-400 mb-1">
                    <span className="truncate">{label}</span>
                    <span className="font-mono tabular-nums text-slate-200 ml-1">
                      {formatted}
                    </span>
                  </div>
                  <input
                    type="range"
                    className="robo-slider w-full"
                    min={min}
                    max={max}
                    step={0.02}
                    value={telemetry.joints[key]}
                    onChange={(e) => onSetJoint(key, parseFloat(e.target.value))}
                  />
                </label>
              ))}
            </div>
          )}

          {activeTab === 'camera' && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400 mr-1">Viewpoint:</span>
                {(
                  [
                    ['isometric', 'Isometric Lab'],
                    ['top', 'Top-Down Align'],
                    ['side', 'Side Profile'],
                    ['gripper', 'Gripper POV'],
                  ] as Array<[CameraPreset, string]>
                ).map(([preset, label]) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onCameraPreset(preset)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      cameraPreset === preset
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                        : 'bg-[#191f2b] border-white/10 text-slate-300 hover:bg-[#232b3b]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-slate-400 mr-1">Align Over Block:</span>
                {QUICK_BLOCKS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onSnapBlock(b.id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#191f2b] hover:bg-[#232b3b] border border-white/10 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: b.swatch }}
                    />
                    <span>{b.label.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Quiet Single-Line Control Hint Footer */}
        <div className="px-4 py-1.5 bg-[#0d1017] border-t border-white/8 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>{renderModeNotice(telemetry.controlMode)}</span>
          <span className="font-mono tabular-nums text-slate-500">
            WASD Move · Q/E Height · Space Grasp · H Toggle Dock
          </span>
        </div>
      </div>
    </div>
  );
};
