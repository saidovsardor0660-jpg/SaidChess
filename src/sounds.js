const strikes = {
  move: [{ gain: 0.68, start: 0, tone: 880, decay: 0.06 }],
  capture: [
    { gain: 0.66, start: 0, tone: 590, decay: 0.1 },
    { gain: 0.45, start: 0.043, tone: 1040, decay: 0.05 },
  ],
  check: [{ gain: 0.8, start: 0, tone: 1120, decay: 0.085 }],
  mate: [
    { gain: 0.8, start: 0, tone: 660, decay: 0.11 },
    { gain: 0.64, start: 0.11, tone: 385, decay: 0.19 },
  ],
  end: [{ gain: 0.68, start: 0, tone: 450, decay: 0.14 }],
};
let audio;
let noise;

export function prepareSound() {
  const Audio = window.AudioContext ?? window.webkitAudioContext;
  if (!Audio) return;
  if (!audio) {
    audio = new Audio();
    noise = audio.createBuffer(
      1,
      Math.ceil(audio.sampleRate * 0.24),
      audio.sampleRate,
    );
    const samples = noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  }
  if (audio.state === "suspended") audio.resume().catch(() => {});
}

export function pieceSound(kind, volume) {
  prepareSound();
  if (!audio || !volume) return;
  for (const hit of strikes[kind] ?? strikes.move) {
    const at = audio.currentTime + hit.start;
    const source = audio.createBufferSource();
    source.buffer = noise;
    const resonance = audio.createBiquadFilter();
    resonance.type = "bandpass";
    resonance.frequency.value = hit.tone;
    resonance.Q.value = 1.45;
    const envelope = audio.createGain();
    envelope.gain.setValueAtTime(hit.gain * volume, at);
    envelope.gain.exponentialRampToValueAtTime(0.001, at + hit.decay);
    const body = audio.createOscillator();
    body.frequency.setValueAtTime(hit.tone * 0.48, at);
    const bodyEnvelope = audio.createGain();
    bodyEnvelope.gain.setValueAtTime(hit.gain * volume * 0.22, at);
    bodyEnvelope.gain.exponentialRampToValueAtTime(
      0.001,
      at + hit.decay * 0.62,
    );
    source.connect(resonance).connect(envelope).connect(audio.destination);
    body.connect(bodyEnvelope).connect(audio.destination);
    source.start(at);
    body.start(at);
    source.stop(at + hit.decay);
    body.stop(at + hit.decay);
  }
}
