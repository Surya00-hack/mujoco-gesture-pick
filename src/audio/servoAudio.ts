/**
 * 100% procedural Web Audio API acoustic synthesizer for electric servo
 * harmonics, parallel gripper actuation clicks, block landing thuds, and
 * sorting confirmation chimes. Zero external audio file dependencies.
 */
export class ServoAudioEngine {
  private ctx: AudioContext | null = null;
  private humOsc: OscillatorNode | null = null;
  private humGain: GainNode | null = null;
  private enabled = false;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(next: boolean): void {
    this.enabled = next;
    if (next) {
      this.ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    } else if (this.humGain && this.ctx) {
      this.humGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
  }

  private ensureContext(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.value = 110;

    filter.type = 'lowpass';
    filter.frequency.value = 340;
    filter.Q.value = 3.2;

    gain.gain.value = 0;

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();

    this.humOsc = osc;
    this.humGain = gain;
  }

  public updateServoSpeed(angularSpeed: number): void {
    if (!this.enabled || !this.ctx || !this.humOsc || !this.humGain) return;
    const clamped = Math.min(angularSpeed, 4.5);
    const freq = 95 + clamped * 52;
    const vol = clamped > 0.06 ? Math.min(0.032, clamped * 0.011) : 0;
    const now = this.ctx.currentTime;
    this.humOsc.frequency.setTargetAtTime(freq, now, 0.05);
    this.humGain.gain.setTargetAtTime(vol, now, 0.06);
  }

  public playGripperActuate(closing: boolean): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(closing ? 340 : 480, now);
    osc.frequency.exponentialRampToValueAtTime(closing ? 190 : 620, now + 0.08);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playBlockImpact(strength: number): void {
    if (!this.enabled || !this.ctx || strength <= 0.05) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115 + strength * 40, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.085);
    gain.gain.setValueAtTime(Math.min(0.14, strength * 0.12), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  public playSortedChime(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freqs = [523.25, 659.25];
    freqs.forEach((f, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t0 = now + idx * 0.08;
      osc.frequency.setValueAtTime(f, t0);
      gain.gain.setValueAtTime(0.055, t0);
      gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.22);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.24);
    });
  }

  public dispose(): void {
    try {
      this.humOsc?.stop();
      this.humOsc?.disconnect();
      this.humGain?.disconnect();
      void this.ctx?.close();
    } catch {
      // Ignore audio teardown errors
    }
    this.ctx = null;
    this.humOsc = null;
    this.humGain = null;
  }
}
