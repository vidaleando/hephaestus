// The signal that a rest is over: three short beeps and a buzz. Browsers only play sound from an
// audio context started by a tap, so prime() runs on the tap that starts the rest.

let ctx: AudioContext | null = null;

export function primeRestAlert(): void {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    // No Web Audio: the alert just buzzes
  }
}

export function restAlert(): void {
  navigator.vibrate?.([300, 150, 300, 150, 300]);
  if (!ctx || ctx.state !== "running") return;
  const start = ctx.currentTime + 0.05;
  for (let i = 0; i < 3; i++) {
    const t = start + i * 0.3;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.4, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.2);
  }
}
