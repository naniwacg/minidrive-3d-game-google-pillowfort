import type { GameStateSnapshot, WeatherType } from './types';

export interface HudCallbacks {
  onStart: () => void;
  onRetry: () => void;
  onToggleMute: () => void;
  onTouchSteer: (dir: number) => void;
  onTouchTurbo: (active: boolean) => void;
}

const WEATHER_LABELS: Record<WeatherType, string> = {
  sunny: '晴れ',
  rain: '雨',
  dusk: '夕暮れ',
};

export class RetroHud {
  private readonly elDistrict = document.getElementById('hud-district')!;
  private readonly elWeather = document.getElementById('hud-weather')!;
  private readonly elWeatherDot = document.getElementById('hud-weather-dot')!;
  private readonly elProgressFill = document.getElementById('hud-progress-fill')!;
  private readonly elDistance = document.getElementById('hud-distance')!;
  private readonly elNeedle = document.getElementById('hud-needle')!;
  private readonly elSpeed = document.getElementById('hud-speed')!;
  private readonly elTime = document.getElementById('hud-time')!;
  private readonly elFuelPct = document.getElementById('hud-fuel-pct')!;
  private readonly elFuelFill = document.getElementById('hud-fuel-fill')!;
  private readonly elHealthPct = document.getElementById('hud-health-pct')!;
  private readonly elHealthFill = document.getElementById('hud-health-fill')!;
  private readonly elWeatherBanner = document.getElementById('weather-banner')!;
  private readonly elOffLaneWarning = document.getElementById('offlane-warning')!;
  private readonly elDamageVignette = document.getElementById('damage-vignette')!;

  private readonly elUiLayer = document.getElementById('ui-layer')!;
  private readonly elOverlayTitle = document.getElementById('overlay-title')!;
  private readonly elOverlayResult = document.getElementById('overlay-result')!;
  private readonly elTitleBestDist = document.getElementById('title-best-dist')!;
  private readonly elResultBadge = document.getElementById('result-badge')!;
  private readonly elResultTitle = document.getElementById('result-title')!;
  private readonly elResultDesc = document.getElementById('result-desc')!;
  private readonly elResDist = document.getElementById('res-dist')!;
  private readonly elResFuel = document.getElementById('res-fuel')!;
  private readonly elResTime = document.getElementById('res-time')!;
  private readonly elResultBestDist = document.getElementById('result-best-dist')!;

  private readonly btnStart = document.getElementById('btn-start') as HTMLButtonElement;
  private readonly btnRetry = document.getElementById('btn-retry') as HTMLButtonElement;
  private readonly btnMute = document.getElementById('btn-mute') as HTMLButtonElement;
  private readonly btnLeft = document.getElementById('btn-left') as HTMLButtonElement;
  private readonly btnRight = document.getElementById('btn-right') as HTMLButtonElement;
  private readonly btnTurbo = document.getElementById('btn-turbo') as HTMLButtonElement;

  private weatherToastTimer: number | null = null;
  private leftPressed = false;
  private rightPressed = false;

  constructor(callbacks: HudCallbacks) {
    // Device-aware touch copy
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches;
    if (isCoarse) {
      const steerHint = document.getElementById('title-steer-hint');
      const turboHint = document.getElementById('title-turbo-hint');
      const btnTurboHint = document.getElementById('turbo-hint');
      if (steerHint) steerHint.textContent = '◀ ▶ ボタン / ドラッグ操作';
      if (turboHint) turboHint.textContent = 'ターボボタン長押し（燃料消費）';
      if (btnTurboHint) btnTurboHint.textContent = '長押しで加速';
    }

    this.btnStart.addEventListener('click', () => callbacks.onStart());
    this.btnRetry.addEventListener('click', () => callbacks.onRetry());
    this.btnMute.addEventListener('click', () => callbacks.onToggleMute());

    const syncTouchSteer = () => {
      const dir = (this.rightPressed ? 1 : 0) - (this.leftPressed ? 1 : 0);
      this.btnLeft.classList.toggle('active', this.leftPressed);
      this.btnRight.classList.toggle('active', this.rightPressed);
      callbacks.onTouchSteer(dir);
    };

    const bindHold = (el: HTMLElement, onChange: (down: boolean) => void) => {
      el.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        el.setPointerCapture?.(e.pointerId);
        onChange(true);
      });
      const release = (e: PointerEvent) => {
        e.preventDefault();
        onChange(false);
      };
      el.addEventListener('pointerup', release);
      el.addEventListener('pointercancel', release);
      el.addEventListener('lostpointercapture', () => onChange(false));
    };

    bindHold(this.btnLeft, (down) => {
      this.leftPressed = down;
      syncTouchSteer();
    });
    bindHold(this.btnRight, (down) => {
      this.rightPressed = down;
      syncTouchSteer();
    });
    bindHold(this.btnTurbo, (down) => {
      callbacks.onTouchTurbo(down);
    });
  }

  public showWeatherBanner(weather: WeatherType): void {
    const label = WEATHER_LABELS[weather];
    this.elWeatherBanner.textContent = `天候変化：${label}`;
    this.elWeatherBanner.classList.add('show');
    if (this.weatherToastTimer !== null) {
      window.clearTimeout(this.weatherToastTimer);
    }
    this.weatherToastTimer = window.setTimeout(() => {
      this.elWeatherBanner.classList.remove('show');
      this.weatherToastTimer = null;
    }, 2400);
  }

  public sync(state: GameStateSnapshot): void {
    // Top bar
    this.elDistrict.textContent = state.district;
    this.elWeather.textContent = WEATHER_LABELS[state.weather];
    this.elWeatherDot.className = `lamp-dot ${state.weather}`;

    const pct = Math.min(100, Math.max(0, (state.distance / state.goalDistance) * 100));
    this.elProgressFill.style.width = `${pct.toFixed(1)}%`;
    this.elDistance.textContent = `${Math.floor(state.distance)} / ${state.goalDistance}m`;

    // Speedometer needle (-72 deg at 0 km/h to +72 deg at 120 km/h)
    const speedRatio = Math.min(1, Math.max(0, state.speedKmh / 120));
    const deg = -72 + speedRatio * 144;
    this.elNeedle.style.transform = `translateX(-50%) rotate(${deg.toFixed(1)}deg)`;
    this.elSpeed.textContent = `${Math.round(state.speedKmh)}`;

    // Timer
    this.elTime.textContent = state.timeRemaining.toFixed(1);
    this.elTime.classList.toggle('warn', state.timeRemaining <= 12 && state.screen === 'playing');

    // Fuel
    const fuelClamped = Math.max(0, Math.min(100, state.fuel));
    this.elFuelPct.textContent = `${Math.ceil(fuelClamped)}%`;
    this.elFuelFill.style.width = `${fuelClamped.toFixed(1)}%`;
    this.elFuelFill.classList.toggle('low', fuelClamped <= 22);

    // Durability / Health
    const healthClamped = Math.max(0, Math.min(state.maxHealth, state.health));
    const healthPct = (healthClamped / state.maxHealth) * 100;
    this.elHealthPct.textContent = `${Math.ceil(healthPct)}%`;
    this.elHealthFill.style.width = `${healthPct.toFixed(1)}%`;
    this.elHealthFill.classList.toggle('low', healthPct <= 30 || state.offLane);

    // Off-lane warning banner & red damage vignette
    const showDamage = state.offLane && state.screen === 'playing';
    this.elOffLaneWarning.classList.toggle('show', showDamage);
    this.elDamageVignette.classList.toggle('active', showDamage);

    // Turbo & Mute indicators
    this.btnTurbo.classList.toggle('active', state.turboActive);
    this.btnMute.textContent = state.muted ? '音OFF' : '音ON';

    // Best distance labels
    this.elTitleBestDist.textContent = `最長走行距離：${state.bestDistance.toLocaleString()}m`;
    this.elResultBestDist.textContent = `最長走行距離：${state.bestDistance.toLocaleString()}m`;

    // Overlays & gameplay HUD visibility
    this.elUiLayer.classList.toggle('hidden', state.screen !== 'playing');
    this.elOverlayTitle.classList.toggle('hidden', state.screen !== 'title');
    this.elOverlayResult.classList.toggle('hidden', state.screen !== 'gameover');

    if (state.screen === 'gameover') {
      if (state.endReason === 'goal') {
        this.elResultBadge.textContent = 'ドライブ完走！';
        this.elResultTitle.textContent = '目的地到着！';
        this.elResultDesc.textContent = '見事なハンドルさばきで街の目的地に到着しました！';
      } else if (state.endReason === 'damage') {
        this.elResultBadge.textContent = 'ゲームオーバー';
        this.elResultTitle.textContent = 'コースアウト大破！';
        this.elResultDesc.textContent = '車線をはみ出しすぎて車が故障してしまいました。';
      } else if (state.endReason === 'fuel') {
        this.elResultBadge.textContent = 'ゲームオーバー';
        this.elResultTitle.textContent = 'ガス欠！';
        this.elResultDesc.textContent = 'ターボを使いすぎて燃料が空になってしまいました。';
      } else {
        this.elResultBadge.textContent = 'ゲームオーバー';
        this.elResultTitle.textContent = 'タイムアップ！';
        this.elResultDesc.textContent = '制限時間内に目的地へ到着できませんでした。';
      }
      this.elResDist.textContent = `${Math.floor(state.distance).toLocaleString()}m`;
      this.elResFuel.textContent = `${Math.ceil(fuelClamped)}%`;
      this.elResTime.textContent = `${state.timeRemaining.toFixed(1)}s`;
    }
  }
}
