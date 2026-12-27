/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { ControlDock, type DockTab } from './components/ControlDock';
import { SceneController } from './scene/SceneController';
import { HOME_JOINTS, HOME_TARGET, TABLE_Y } from './sim/kinematics';
import type {
  CameraPreset,
  GestureType,
  JointAngles,
  TelemetrySnapshot,
  Vec3,
} from './sim/types';

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  eePos: { ...HOME_TARGET },
  targetPos: { ...HOME_TARGET },
  joints: { ...HOME_JOINTS },
  gesture: 'open_palm',
  graspedBlockName: null,
  sortedCount: 0,
  totalBlocks: 4,
  allSorted: false,
  controlMode: 'pointer',
  autoPhase: '',
  elapsedSeconds: 0,
};

const GESTURE_TEXT: Record<GestureType, string> = {
  open_palm: 'Open Palm',
  pinch: 'Pinch Grasp',
  fist: 'Fist Lift',
  peace: 'Wrist Twist',
  none: 'Hand Idle',
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const controllerRef = useRef<SceneController | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [activeTab, setActiveTab] = useState<DockTab>('teleop');
  const [directDrag, setDirectDrag] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('isometric');
  const [audioEnabled, setAudioEnabled] = useState(false);
  const [webcamActive, setWebcamActive] = useState(false);
  const [webcamBackend, setWebcamBackend] = useState('idle');
  const [webcamError, setWebcamError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // Mount WebGL SceneController once into isolated ref container
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const controller = new SceneController(mount, {
      onTelemetry: (snap) => setTelemetry(snap),
      onWebGLContextLost: (lost) => setContextLost(lost),
    });
    controllerRef.current = controller;

    return () => {
      controller.dispose();
      controllerRef.current = null;
    };
  }, []);

  // Keyboard shortcut H to collapse/expand bottom HUD dock
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.code === 'KeyH') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleTabChange = useCallback((tab: DockTab) => {
    setActiveTab(tab);
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    if (tab === 'teleop') {
      ctrl.setControlMode('pointer');
    } else if (tab === 'webcam' && ctrl.handTracker.isActive()) {
      ctrl.setControlMode('webcam');
    }
  }, []);

  const handleToggleDirectDrag = useCallback((enabled: boolean) => {
    setDirectDrag(enabled);
    controllerRef.current?.setDirectDragEnabled(enabled);
  }, []);

  const handleCameraPreset = useCallback((preset: CameraPreset) => {
    setCameraPreset(preset);
    controllerRef.current?.setCameraPreset(preset);
  }, []);

  const handleToggleAudio = useCallback(() => {
    setAudioEnabled((prev) => {
      const next = !prev;
      controllerRef.current?.setAudioEnabled(next);
      return next;
    });
  }, []);

  const handleToggleWebcam = useCallback(async () => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;

    if (ctrl.handTracker.isActive()) {
      ctrl.handTracker.stop();
      setWebcamActive(false);
      setWebcamBackend('idle');
      setWebcamError(null);
      ctrl.setControlMode('pointer');
      return;
    }

    setWebcamError(null);
    const res = await ctrl.handTracker.start();
    if (res.ok) {
      setWebcamActive(true);
      setWebcamBackend(res.backend);
      ctrl.setControlMode('webcam');
      // Refresh backend label once MediaPipe finishes async upgrade
      window.setTimeout(() => {
        if (controllerRef.current?.handTracker.isActive()) {
          setWebcamBackend(controllerRef.current.handTracker.getBackend());
        }
      }, 2200);
    } else {
      setWebcamActive(false);
      setWebcamError(res.error ?? 'Unable to start camera.');
    }
  }, []);

  const handlePreviewCanvasMount = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      controllerRef.current?.setPreviewCanvas(canvas);
    },
    []
  );

  const handleSetTarget = useCallback((partial: Partial<Vec3>) => {
    controllerRef.current?.setTargetPosition(partial);
  }, []);

  const handleSetWristRoll = useCallback((rad: number) => {
    controllerRef.current?.setWristRoll(rad);
  }, []);

  const handleToggleGripper = useCallback(() => {
    controllerRef.current?.toggleGripper();
  }, []);

  const handleTriggerGesture = useCallback((gesture: GestureType) => {
    controllerRef.current?.triggerSimulatedGesture(gesture);
  }, []);

  const handleSetJoint = useCallback((key: keyof JointAngles, val: number) => {
    controllerRef.current?.setJointOverride(key, val);
  }, []);

  const handleToggleAuto = useCallback(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;
    if (telemetry.controlMode === 'auto') {
      ctrl.setControlMode('pointer');
    } else {
      ctrl.setControlMode('auto');
    }
  }, [telemetry.controlMode]);

  const handleGoHome = useCallback(() => {
    controllerRef.current?.goHome();
  }, []);

  const handleResetBlocks = useCallback(() => {
    controllerRef.current?.resetBlocks();
  }, []);

  const handleSnapBlock = useCallback((blockId: string) => {
    controllerRef.current?.snapAboveBlock(blockId);
  }, []);

  const heightMeters = Math.max(0, telemetry.eePos.y - TABLE_Y);

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#11151d]">
      {/* Isolated WebGL Canvas Mount — zero React children inside */}
      <div
        ref={canvasMountRef}
        className="fixed inset-0 w-full h-full"
        aria-label="Interactive 3D robotic arm pick-and-place viewport"
      />

      {/* Graceful WebGL Context Lost Fallback */}
      {contextLost && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0e1116]/95 p-6">
          <div className="max-w-sm text-center space-y-2">
            <h2 className="text-lg font-semibold text-slate-100">
              3D Graphics Context Suspended
            </h2>
            <p className="text-sm text-slate-400">
              WebGL rendering paused by the browser. Reload the page to restore the 3D physics viewport.
            </p>
          </div>
        </div>
      )}

      {/* Minimal Unobtrusive Top-Left Title & Clean Unboxed Telemetry Line */}
      <header className="fixed top-5 left-6 z-10 pointer-events-none max-w-[min(640px,90vw)]">
        <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-100">
          MuJoCo Gesture Pick &amp; Place
        </h1>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums text-slate-400">
          <span>
            EE {telemetry.eePos.x.toFixed(2)}, {telemetry.eePos.z.toFixed(2)},{' '}
            {heightMeters.toFixed(2)} m
          </span>
          <span aria-hidden="true">·</span>
          <span
            className={
              telemetry.allSorted ? 'text-emerald-400 font-medium' : 'text-slate-300'
            }
          >
            Sorted {telemetry.sortedCount}/{telemetry.totalBlocks}
          </span>
          <span aria-hidden="true">·</span>
          <span className="text-amber-300">
            {telemetry.graspedBlockName
              ? `Holding ${telemetry.graspedBlockName}`
              : telemetry.controlMode === 'auto'
                ? telemetry.autoPhase
                : GESTURE_TEXT[telemetry.gesture]}
          </span>
        </div>
      </header>

      {/* Unified Collapsible Bottom Control Dock (Zero Center Occlusion) */}
      <ControlDock
        telemetry={telemetry}
        collapsed={dockCollapsed}
        onToggleCollapse={() => setDockCollapsed((c) => !c)}
        activeTab={activeTab}
        onTabChange={handleTabChange}
        directDrag={directDrag}
        onToggleDirectDrag={handleToggleDirectDrag}
        cameraPreset={cameraPreset}
        onCameraPreset={handleCameraPreset}
        audioEnabled={audioEnabled}
        onToggleAudio={handleToggleAudio}
        webcamActive={webcamActive}
        webcamBackend={webcamBackend}
        webcamError={webcamError}
        onToggleWebcam={handleToggleWebcam}
        onPreviewCanvasMount={handlePreviewCanvasMount}
        onSetTarget={handleSetTarget}
        onSetWristRoll={handleSetWristRoll}
        onToggleGripper={handleToggleGripper}
        onTriggerGesture={handleTriggerGesture}
        onSetJoint={handleSetJoint}
        onToggleAuto={handleToggleAuto}
        onGoHome={handleGoHome}
        onResetBlocks={handleResetBlocks}
        onSnapBlock={handleSnapBlock}
      />
    </div>
  );
}
