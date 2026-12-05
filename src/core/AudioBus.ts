/**
 * Audio bus (TDD §14.4): one AudioContext created on the first user gesture,
 * source → sfx|music gain → master → destination. Placeholder SFX are synthesised (PLACEHOLDER).
 * Music is a small procedural loop (PLACEHOLDER) until real CC0 tracks replace it.
 */
export type SfxId =
  | 'blip'
  | 'select'
  | 'back'
  | 'coin'
  | 'coinLoss'
  | 'hurt'
  | 'jump'
  | 'hop'
  | 'star'
  | 'drum'
  | 'dieHit'
  | 'bonk'
  | 'land'
  | 'grab'
  | 'item'
  | 'whoosh'
  | 'boom'
  | 'go'
  | 'count'
  | 'finish'
  | 'win'
  | 'lose'
  | 'bounce'
  | 'door'
  | 'chest'
  | 'tick';

type Note = [freq: number, dur: number, type?: OscillatorType, vol?: number, slideTo?: number];

const SFX: Record<SfxId, Note[] | 'noise'> = {
  blip: [[880, 0.05, 'square', 0.15]],
  select: [[660, 0.05, 'square', 0.15], [990, 0.07, 'square', 0.15]],
  back: [[440, 0.06, 'square', 0.12], [330, 0.08, 'square', 0.12]],
  coin: [[988, 0.06, 'square', 0.18], [1319, 0.14, 'square', 0.18]],
  coinLoss: [[523, 0.08, 'triangle', 0.25], [392, 0.08, 'triangle', 0.25], [262, 0.16, 'triangle', 0.25]],
  hurt: [[300, 0.18, 'sawtooth', 0.2, 90]],
  jump: [[300, 0.12, 'square', 0.12, 700]],
  hop: [[420, 0.07, 'triangle', 0.18, 620]],
  star: [[784, 0.1, 'square', 0.15], [988, 0.1, 'square', 0.15], [1175, 0.1, 'square', 0.15], [1568, 0.35, 'square', 0.15]],
  drum: 'noise',
  dieHit: [[200, 0.08, 'square', 0.25, 120], [1046, 0.12, 'triangle', 0.2]],
  bonk: [[520, 0.05, 'square', 0.22, 260], [180, 0.09, 'triangle', 0.3, 90]],
  land: [[140, 0.07, 'triangle', 0.3, 70]],
  grab: [[330, 0.05, 'square', 0.16, 500], [250, 0.08, 'triangle', 0.2]],
  item: [[660, 0.08, 'triangle', 0.2], [880, 0.08, 'triangle', 0.2], [1320, 0.16, 'triangle', 0.2]],
  whoosh: 'noise',
  boom: 'noise',
  go: [[784, 0.4, 'square', 0.2]],
  count: [[523, 0.15, 'square', 0.18]],
  finish: [[1046, 0.1, 'square', 0.18], [784, 0.1, 'square', 0.18], [1046, 0.35, 'square', 0.18]],
  win: [[523, 0.1, 'square', 0.15], [659, 0.1, 'square', 0.15], [784, 0.1, 'square', 0.15], [1046, 0.4, 'square', 0.15]],
  lose: [[392, 0.15, 'triangle', 0.2], [330, 0.15, 'triangle', 0.2], [262, 0.4, 'triangle', 0.2]],
  bounce: [[200, 0.2, 'sine', 0.3, 800]],
  door: [[150, 0.25, 'sawtooth', 0.12, 220]],
  chest: [[523, 0.08, 'triangle', 0.2], [784, 0.2, 'triangle', 0.2]],
  tick: [[1200, 0.03, 'square', 0.08]],
};

export class AudioBus {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private music!: GainNode;
  private noiseBuf: AudioBuffer | null = null;
  private musicTimer: number | null = null;
  private musicStep = 0;
  private musicTrack: 'board' | 'minigame' | 'title' | null = null;
  volumes = { master: 0.8, music: 0.5, sfx: 0.8 };

  /** Call on the first user gesture. */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const c = this.ctx;
    this.master = c.createGain();
    this.sfx = c.createGain();
    this.music = c.createGain();
    this.sfx.connect(this.master);
    this.music.connect(this.master);
    this.master.connect(c.destination);
    this.applyVolumes();
    const len = c.sampleRate * 0.5;
    this.noiseBuf = c.createBuffer(1, len, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    let seed = 12345;
    for (let i = 0; i < len; i++) {
      seed = (seed * 1103515245 + 12345) >>> 0;
      d[i] = (seed / 4294967296) * 2 - 1;
    }
    if (this.musicTrack) this.playMusic(this.musicTrack);
  }

  setVolumes(v: { master: number; music: number; sfx: number }): void {
    this.volumes = { ...v };
    this.applyVolumes();
  }

  private applyVolumes() {
    if (!this.ctx) return;
    this.master.gain.value = this.volumes.master;
    this.sfx.gain.value = this.volumes.sfx;
    this.music.gain.value = this.volumes.music * 0.35;
  }

  play(id: SfxId, opts: { pitch?: number; volume?: number } = {}): void {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    const def = SFX[id];
    const t0 = c.currentTime;
    const pitch = opts.pitch ?? 1;
    const vol = opts.volume ?? 1;
    if (def === 'noise') {
      const src = c.createBufferSource();
      src.buffer = this.noiseBuf;
      const g = c.createGain();
      const f = c.createBiquadFilter();
      f.type = id === 'whoosh' ? 'bandpass' : 'lowpass';
      f.frequency.value = id === 'boom' ? 300 : id === 'drum' ? 900 : 1500;
      const dur = id === 'boom' ? 0.5 : id === 'drum' ? 0.12 : 0.35;
      g.gain.setValueAtTime(0.5 * vol, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(f).connect(g).connect(this.sfx);
      src.start(t0);
      src.stop(t0 + dur);
      return;
    }
    let t = t0;
    for (const [freq, dur, type = 'square', v = 0.2, slide] of def) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq * pitch, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(slide * pitch, t + dur);
      g.gain.setValueAtTime(v * vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(this.sfx);
      o.start(t);
      o.stop(t + dur + 0.02);
      t += dur * 0.9;
    }
  }

  /** Procedural placeholder music loop. */
  playMusic(track: 'board' | 'minigame' | 'title' | null): void {
    this.musicTrack = track;
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
    if (!track || !this.ctx) return;
    const tempo = track === 'minigame' ? 150 : track === 'title' ? 110 : 120;
    const stepDur = 60 / tempo / 2;
    const scale = [0, 2, 4, 7, 9, 12, 14, 16];
    const prog = track === 'minigame' ? [0, 5, 3, 4] : [0, 3, 4, 3];
    const root = track === 'minigame' ? 220 : 196;
    const lead = track === 'title' ? [0, 2, 4, 2, 5, 4, 2, 1] : [4, 2, 0, 2, 4, 4, 4, -1, 2, 2, 2, -1, 4, 6, 6, -1];
    let next = this.ctx.currentTime + 0.1;
    const tick = () => {
      const c = this.ctx;
      if (!c) return;
      while (next < c.currentTime + 0.3) {
        const s = this.musicStep++;
        const bar = Math.floor(s / 8) % prog.length;
        const chordRoot = root * Math.pow(2, scale[prog[bar]!]! / 12);
        if (s % 2 === 0) this.tone(chordRoot / 2, stepDur * 1.6, 'triangle', 0.25, next);
        const li = lead[s % lead.length]!;
        if (li >= 0 && s % 1 === 0) this.tone(chordRoot * Math.pow(2, scale[li % scale.length]! / 12), stepDur * 0.9, 'square', 0.06, next);
        if (s % 4 === 2) this.noiseHit(next, 0.05);
        next += stepDur;
      }
    };
    tick();
    this.musicTimer = window.setInterval(tick, 100);
  }

  private tone(freq: number, dur: number, type: OscillatorType, vol: number, at: number) {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    o.connect(g).connect(this.music);
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  private noiseHit(at: number, vol: number) {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
    src.connect(g).connect(this.music);
    src.start(at);
    src.stop(at + 0.06);
  }
}
