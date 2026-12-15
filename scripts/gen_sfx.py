import os
import wave
import struct
import numpy as np

OUT_DIR = "/workspace/assets/audio"
os.makedirs(OUT_DIR, exist_ok=True)
SR = 22050

def save_wav(filename, samples):
    samples = np.clip(samples, -1.0, 1.0)
    int_samples = (samples * 32767).astype(np.int16)
    path = os.path.join(OUT_DIR, filename)
    with wave.open(path, "w") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(int_samples.tobytes())
    print(f"Wrote {path} ({len(samples)/SR:.2f}s)")

def square_wave(freq, t, duty=0.5):
    phase = (t * freq) % 1.0
    return np.where(phase < duty, 1.0, -1.0)

def triangle_wave(freq, t):
    phase = (t * freq) % 1.0
    return 4.0 * np.abs(phase - 0.5) - 1.0

def synth_notes(notes, wave_fn=square_wave, amp=0.45):
    chunks = []
    for freq, dur in notes:
        n = int(SR * dur)
        t = np.linspace(0, dur, n, endpoint=False)
        if freq <= 0:
            chunks.append(np.zeros(n))
        else:
            env = np.exp(-t * 4.5) * np.minimum(1.0, t / 0.008)
            chunks.append(wave_fn(freq, t) * env * amp)
    return np.concatenate(chunks)

# 1. UI Click (crisp mechanical switch + 8-bit blip)
t = np.linspace(0, 0.09, int(SR * 0.09), endpoint=False)
click = square_wave(880 + 440 * (t < 0.03), t, 0.25) * np.exp(-t * 38) * 0.45
click += np.random.uniform(-1, 1, len(t)) * np.exp(-t * 80) * 0.25
save_wav("sfx_click.wav", click)

# 2. Collision Clunk (mechanical cabinet thud + retro crunch)
t = np.linspace(0, 0.35, int(SR * 0.35), endpoint=False)
freq_sweep = 160 * np.exp(-t * 9.0) + 42
phase = np.cumsum(freq_sweep) / SR
thud = np.sin(2 * np.pi * phase) * np.exp(-t * 8.5) * 0.65
crunch = square_wave(95, t, 0.35) * np.exp(-t * 14) * 0.35
noise = np.random.uniform(-1, 1, len(t)) * np.exp(-t * 18) * 0.4
save_wav("sfx_crash.wav", thud + crunch + noise)

# 3. Turbo Engage (rising retro arpeggio + mechanical relay click)
t = np.linspace(0, 0.24, int(SR * 0.24), endpoint=False)
f_turbo = 320 + 780 * (t / 0.24)
phase = np.cumsum(f_turbo) / SR
turbo = np.where((phase % 1.0) < 0.3, 1.0, -1.0) * np.exp(-t * 6.5) * 0.42
relay = np.random.uniform(-1, 1, len(t)) * np.exp(-t * 90) * 0.3
save_wav("sfx_turbo.wav", turbo + relay)

# 4. Weather Change Chime (gentle nostalgic 8-bit 3-note chime)
weather = synth_notes([(523.25, 0.11), (659.25, 0.11), (783.99, 0.24)], triangle_wave, 0.55)
weather_hi = synth_notes([(1046.5, 0.11), (1318.5, 0.11), (1567.98, 0.24)], square_wave, 0.18)
save_wav("sfx_weather.wav", weather + weather_hi)

# 5. Low Fuel Warning Beep
t = np.linspace(0, 0.16, int(SR * 0.16), endpoint=False)
beep = square_wave(740, t, 0.5) * np.where((t < 0.06) | ((t > 0.09) & (t < 0.15)), 0.35, 0.0)
save_wav("sfx_low_fuel.wav", beep)

# 6. Goal Fanfare (triumphant 8-bit arcade clear jingle)
fanfare_lead = synth_notes([
    (523.25, 0.12), (659.25, 0.12), (783.99, 0.12), (1046.50, 0.26),
    (783.99, 0.12), (1046.50, 0.45)
], square_wave, 0.38)
fanfare_bass = synth_notes([
    (261.63, 0.12), (329.63, 0.12), (392.00, 0.12), (523.25, 0.26),
    (392.00, 0.12), (523.25, 0.45)
], triangle_wave, 0.42)
save_wav("sfx_goal.wav", fanfare_lead + fanfare_bass)

# 7. Out of Fuel / Game Over Jingle (sputtering descending 8-bit jingle)
gameover = synth_notes([
    (392.00, 0.18), (349.23, 0.18), (311.13, 0.18), (261.63, 0.45)
], square_wave, 0.36)
gameover_bass = synth_notes([
    (196.00, 0.18), (174.61, 0.18), (155.56, 0.18), (130.81, 0.45)
], triangle_wave, 0.38)
save_wav("sfx_gameover.wav", gameover + gameover_bass)
