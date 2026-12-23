// Locally synthesised ambience, only created after an explicit user gesture.
// Filtered stereo noise: gusts, rolling surf or steady rain. No network or microphone.
import type { Scene } from './studio';

export function createAmbience() {
  const context = new AudioContext();
  const source = context.createBufferSource();
  const noise = context.createBuffer(2, context.sampleRate * 6, context.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const data = noise.getChannelData(ch);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  source.buffer = noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  const tide = context.createOscillator();
  const strength = context.createGain();
  const output = context.createGain();
  output.gain.value = 0;
  tide.connect(strength).connect(filter.frequency);
  source.connect(filter).connect(output).connect(context.destination);
  tide.start();
  source.start();
  void context.resume();
  return {
    tune(scene: Scene, volume: number) {
      const [hz, range, speed, gain] = {
        summit: [540, 270, 0.1, 0.52],
        coast: [1100, 890, 0.13, 0.4],
        city: [3400, 250, 0.06, 0.21],
      }[scene];
      const now = context.currentTime;
      filter.frequency.setTargetAtTime(hz, now, 0.25);
      strength.gain.setTargetAtTime(range, now, 0.25);
      tide.frequency.setTargetAtTime(speed, now, 0.2);
      output.gain.setTargetAtTime((gain * volume) / 100, now, 0.08);
    },
    stop() {
      output.gain.setTargetAtTime(0, context.currentTime, 0.03);
      window.setTimeout(() => void context.close(), 180);
    },
  };
}
