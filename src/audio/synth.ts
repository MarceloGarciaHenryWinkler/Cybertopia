// Fully generated soundscape: slow detuned pad, rain, traffic rumble, grid hum. No samples.
export class Soundscape {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private chordTimer = 0;
  private muted = true;

  async start() {
    this.muted = false;
    if (this.ctx) {
      await this.ctx.resume();
      this.fade(0.9);
      return;
    }
    const ctx = (this.ctx = new AudioContext());
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);

    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(5);
    const wet = ctx.createGain();
    wet.gain.value = 0.6;
    reverb.connect(wet).connect(this.master);

    // Pad
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = 'lowpass';
    padFilter.frequency.value = 700;
    padFilter.Q.value = 3;
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.05;
    lfoGain.gain.value = 350;
    lfo.connect(lfoGain).connect(padFilter.frequency);
    lfo.start();
    const padGain = ctx.createGain();
    padGain.gain.value = 0.05;
    padFilter.connect(padGain);
    padGain.connect(this.master);
    padGain.connect(reverb);

    // Minor-key drift. Root notes in Hz: A2, F2, C3, G2 with triads.
    const chords = [
      [110, 130.81, 164.81],
      [87.31, 110, 130.81],
      [130.81, 164.81, 196],
      [98, 123.47, 146.83]
    ];
    const voices = [0, 1, 2].flatMap((i) =>
      [-7, 7].map((detune) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.detune.value = detune;
        o.frequency.value = chords[0][i];
        o.connect(padFilter);
        o.start();
        return { o, i };
      })
    );
    let step = 0;
    const next = () => {
      step = (step + 1) % chords.length;
      const t = ctx.currentTime;
      for (const v of voices) v.o.frequency.setTargetAtTime(chords[step][v.i], t, 1.5);
    };
    this.chordTimer = window.setInterval(next, 9000);

    // Rain: band-passed white noise. Traffic: low-passed noise.
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer(4);
    noise.loop = true;
    const rainBp = ctx.createBiquadFilter();
    rainBp.type = 'bandpass';
    rainBp.frequency.value = 3500;
    rainBp.Q.value = 0.4;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0.07;
    noise.connect(rainBp).connect(rainGain).connect(this.master);
    const trafficLp = ctx.createBiquadFilter();
    trafficLp.type = 'lowpass';
    trafficLp.frequency.value = 180;
    const trafficGain = ctx.createGain();
    trafficGain.gain.value = 0.12;
    noise.connect(trafficLp).connect(trafficGain).connect(this.master);
    noise.start();

    // Grid hum
    const hum = ctx.createOscillator();
    hum.frequency.value = 55;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.02;
    hum.connect(humGain).connect(this.master);
    hum.start();

    this.fade(0.9);
  }

  stop() {
    if (!this.ctx) return;
    this.muted = true;
    this.fade(0);
    const ctx = this.ctx;
    window.setTimeout(() => this.muted && ctx.state === 'running' && ctx.suspend(), 1500);
  }

  dispose() {
    clearInterval(this.chordTimer);
    this.ctx?.close();
    this.ctx = null;
  }

  private fade(to: number) {
    const t = this.ctx!.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(to, t, 0.4);
  }

  private noiseBuffer(seconds: number) {
    const ctx = this.ctx!;
    const b = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  private impulse(seconds: number) {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * seconds;
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return b;
  }
}
