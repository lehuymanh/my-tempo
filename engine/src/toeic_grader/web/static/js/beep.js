// Beep before each response window, generated with Web Audio (no audio file needed).
// `level` is the tone's peak (0-1); the video exam lowers it to match the video's prompts.
export function beep(ctx, { frequency = 1000, duration = 0.4, level = 0.4 } = {}) {
  return new Promise((resolve) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = frequency;
    const t0 = ctx.currentTime + 0.02;
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(level, t0 + 0.01);
    gain.gain.setValueAtTime(level, t0 + duration - 0.03);
    gain.gain.linearRampToValueAtTime(0, t0 + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.onended = () => resolve();
    osc.start(t0);
    osc.stop(t0 + duration);
  });
}
