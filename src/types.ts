export type ScreenState = 'title' | 'playing' | 'gameover';

export type WeatherType = 'sunny' | 'rain' | 'dusk';

export type EndReason = 'none' | 'goal' | 'fuel' | 'time' | 'damage';

export interface SaveRecord {
  bestDistance: number;
  bestTimeSec: number | null;
  clears: number;
}

export interface GameStateSnapshot {
  screen: ScreenState;
  score: number;
  lives: number;
  health: number;
  maxHealth: number;
  offLane: boolean;
  distance: number;
  goalDistance: number;
  timeRemaining: number;
  fuel: number;
  speedKmh: number;
  turboActive: boolean;
  weather: WeatherType;
  district: string;
  endReason: EndReason;
  bestDistance: number;
  muted: boolean;
  player: {
    x: number;
    lane: number;
    steer: number;
  };
}

export interface GameHandle {
  state: GameStateSnapshot;
  sim(seconds: number): void;
  pause(): void;
  resume(): void;
  start(): void;
  setWeather(weather: WeatherType): void;
  setFuel(fuel: number): void;
  setHealth(health: number): void;
  setDistance(distance: number): void;
  setPlayerX(x: number): void;
}

declare global {
  interface Window {
    game?: GameHandle;
    pillowfort?: {
      storage?: {
        get<T = unknown>(key: string, defaultValue?: T): Promise<T>;
        set(key: string, value: unknown): Promise<void>;
        delete?(key: string): Promise<void>;
        onAutoSave?(
          cb: () => Record<string, unknown>,
          opts?: { intervalMs?: number }
        ): () => void;
      };
      gamepad?: {
        setControls?(config: unknown): void;
      };
    };
  }
}
