# MuJoCo Gesture Pick & Place

An interactive 3D **MuJoCo Gesture Pick & Place** robotic arm simulator with real-time inverse kinematics, rigid-body grasping and stacking physics, color-coded sorting zones, and live webcam hand-gesture controls.

## Features

- **Real-Time Inverse Kinematics (IK):** Smooth, responsive robotic arm movement across the 3D lab workbench.
- **Physics-Based Grasping & Stacking:** Rigid-body physics simulation for picking, carrying, and stacking objects accurately.
- **Color-Coded Sorting Zones:** Dedicated zones on the workbench for organized object sorting.
- **Webcam Hand-Gesture Tracking:** Control the robotic arm live using hand gestures via your webcam.
- **Multiple Control Modes:**
  - **Drag & Drop:** Interact directly on the 3D workbench.
  - **Keyboard Teleop:** Use `WASD`, `Q` / `E`, and `Space` for manual control.
  - **Autonomous Mode:** Run the built-in pick-and-place sorting routine.
- **Collapsible Control Dock & HUD:** Clean interface with easy access to simulation settings and camera tracking.

## Tech Stack

- **Frontend:** TypeScript, Vite
- **3D & Physics:** 3D robotic arm kinematics & rigid-body physics
- **Tracking:** Live webcam hand-gesture tracking
- **Package Manager:** Bun / npm

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) or [Bun](https://bun.sh/) installed
- A webcam (optional, required only for hand-gesture controls)

### Installation

1. Clone the repository:
   ```bash
   git clone [https://github.com/Surya00-hack/mujoco-gesture-pick.git](https://github.com/Surya00-hack/mujoco-gesture-pick.git)
   cd mujoco-gesture-pick
