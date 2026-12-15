export type SfxName =
  | 'click'
  | 'crash'
  | 'turbo'
  | 'weather'
  | 'low_fuel'
  | 'goal'
  | 'gameover';

const SFX_FILES: Record<SfxName, string> = {
  click: 'assets/audio/sfx_click.wav',
  crash: 'assets/audio/sfx_crash.wav',
  turbo: 'assets/audio/sfx_turbo.wav',
  weather: 'assets/audio/sfx_weather.wav',
  low_fuel: 'assets/audio/sfx_low_fuel.wav',
  goal: 'assets/audio/sfx_goal.wav',
  gameover: 'assets/audio/sfx_gameover.wav',
};

export class RetroAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bgmGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;

  private bgmBuffer: AudioBuffer | null = null;
  private bgmSource: AudioBufferSourceNode | null = null;
  private sfxBuffers = new Map<SfxName, AudioBuffer>();

  private unlocked = false;
  private loadingStarted = false;
  private muted = false;
  private bgmWanted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.85;
      this.masterGain.connect(this.ctx.destination);

      this.bgmGain = this.ctx.createGain();
      this.bgmGain.gain.value = 0.36;
      this.bgmGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.72;
      this.sfxGain.connect(this.masterGain);

      this.setupEngineSynth();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;

    if (!this.loadingStarted) {
      this.loadingStarted = true;
      void this.preloadAll();
    }

    if (this.bgmWanted && !this.bgmSource && this.bgmBuffer) {
      this.startBgmLoop();
    }
  }

  private setupEngineSynth(): void {
    if (!this.ctx || !this.masterGain) return;
    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.0;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    filter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 58;
    this.engineOsc.connect(filter);
    this.engineOsc.start();

    this.engineSubOsc = this.ctx.createOscillator();
    this.engineSubOsc.type = 'triangle';
    this.engineSubOsc.frequency.value = 29;
    this.engineSubOsc.connect(filter);
    this.engineSubOsc.start();
  }

  private async preloadAll(): Promise<void> {
    if (!this.ctx) return;
    const decode = async (url: string): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        return await this.ctx!.decodeAudioData(arr);
      } catch {
        return null;
      }
    };

    const bgmPromise = decode('assets/audio/bgm_chiptune.mp3').then((buf) => {
      this.bgmBuffer = buf;
      if (buf && this.bgmWanted && !this.bgmSource && this.unlocked) {
        this.startBgmLoop();
      }
    });

    const sfxPromises = (Object.keys(SFX_FILES) as SfxName[]).map(async (name) => {
      const buf = await decode(SFX_FILES[name]);
      if (buf) this.sfxBuffers.set(name, buf);
    });

    await Promise.all([bgmPromise, ...sfxPromises]);
  }

  private startBgmLoop(): void {
    if (!this.ctx || !this.bgmBuffer || !this.bgmGain) return;
    this.stopBgmLoop();
    const src = this.ctx.createBufferSource();
    src.buffer = this.bgmBuffer;
    src.loop = true;
    src.connect(this.bgmGain);
    src.start(0);
    this.bgmSource = src;
  }

  private stopBgmLoop(): void {
    if (this.bgmSource) {
      try {
        this.bgmSource.stop();
        this.bgmSource.disconnect();
      } catch {
        // Ignore already stopped
      }
      this.bgmSource = null;
    }
  }

  public setBgmPlaying(playing: boolean): void {
    this.bgmWanted = playing;
    if (playing) {
      if (this.unlocked && this.bgmBuffer && !this.bgmSource) {
        this.startBgmLoop();
      }
    } else {
      this.stopBgmLoop();
    }
  }

  public updateEngine(speedRatio: number, turbo: boolean, active: boolean): void {
    if (!this.ctx || !this.engineGain || !this.engineOsc || !this.engineSubOsc) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted) {
      this.engineGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const baseFreq = 52 + speedRatio * 58 + (turbo ? 28 : 0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.06);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.06);
    const vol = turbo ? 0.085 : 0.052;
    this.engineGain.gain.setTargetAtTime(vol, now, 0.08);
  }

  public playSfx(name: SfxName, volume = 1.0): void {
    if (this.muted || !this.unlocked || !this.ctx || !this.sfxGain) return;
    const buf = this.sfxBuffers.get(name);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.sfxGain);
    src.start(0);
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }
}
