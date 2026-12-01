"""The soundtrack for the promo: music and sound effects, synthesized here (no samples, nothing downloaded).

    node promo/render.mjs --sfx      # promo/out/sfx.json: when each click, key and whoosh happens
    python3 promo/audio.py           # promo/out/soundtrack.wav

The music is 120 BPM (a beat every 0.5 s), so the cuts in promo.html land on the beat. Needs numpy and ffmpeg.
"""

import json
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
OUT = HERE / "out"
SR = 48000
rng = np.random.default_rng(7)

cues = json.loads((OUT / "sfx.json").read_text())
DUR = float(cues["duration"])
N = int(DUR * SR)
BEAT = 0.5

buses = {name: np.zeros((2, N)) for name in ("drums", "pad", "bass", "music", "sfx")}
send = np.zeros((2, N))  # reverb


def tt(n):
    return np.arange(n) / SR


def place(bus, sig, t0, gain=1.0, pan=0.0, rev=0.0):
    """Mix a mono signal into a bus at t0 seconds, with constant-power pan (-1 left, 1 right)."""
    i0 = int(round(t0 * SR))
    if i0 >= N or len(sig) == 0:
        return
    if i0 < 0:
        sig = sig[-i0:]
        i0 = 0
    sig = sig[: N - i0]
    a = (pan + 1) * np.pi / 4
    gl, gr = np.cos(a) * gain, np.sin(a) * gain
    buses[bus][0, i0 : i0 + len(sig)] += sig * gl
    buses[bus][1, i0 : i0 + len(sig)] += sig * gr
    if rev:
        send[0, i0 : i0 + len(sig)] += sig * gl * rev
        send[1, i0 : i0 + len(sig)] += sig * gr * rev


def spectral(sig, fn):
    """Filter by multiplying the spectrum with fn(freqs)."""
    n = len(sig)
    X = np.fft.rfft(sig)
    X *= fn(np.fft.rfftfreq(n, 1 / SR))
    return np.fft.irfft(X, n)


def lp(fc, order=2):
    return lambda f: 1 / np.sqrt(1 + (f / fc) ** (2 * order))


def hp(fc, order=2):
    return lambda f: 1 / np.sqrt(1 + (fc / np.maximum(f, 1e-3)) ** (2 * order))


def bp(lo, hi, order=2):
    return lambda f: hp(lo, order)(f) * lp(hi, order)(f)


def noise(n):
    return rng.standard_normal(n)


def midi(m):
    return 440.0 * 2 ** ((m - 69) / 12)


# ---------------------------------------------------------------- drums
def kick():
    t = tt(int(0.5 * SR))
    f = 46 + 120 * np.exp(-t / 0.032)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.17)
    click = spectral(noise(len(t)), bp(1500, 6000)) * np.exp(-t / 0.003) * 0.5
    return np.tanh(1.8 * (s + click)) * 0.9


def hat(decay=0.02):
    t = tt(int(0.12 * SR))
    return spectral(noise(len(t)), hp(7500, 3)) * np.exp(-t / decay) * 0.5


def clap():
    t = tt(int(0.35 * SR))
    n = spectral(noise(len(t)), bp(900, 3500))
    env = np.zeros_like(t)
    for d in (0.0, 0.011, 0.022):
        env += np.where(t >= d, np.exp(-(t - d) / 0.008), 0)
    env += np.where(t >= 0.03, np.exp(-(t - 0.03) / 0.11) * 0.6, 0)
    return n * env * 0.5


K, CL = kick(), clap()
DRUM_START, DRUM_END = 2.0, 23.25
b = DRUM_START
while b < DRUM_END - 1e-6:
    place("drums", K, b, 0.95)
    beat_in_bar = round((b - DRUM_START) / BEAT) % 4
    if b >= 4.0:
        place("drums", hat(), b + BEAT / 2, 0.42, pan=0.25)
    if b >= 8.0:
        place("drums", hat(0.008), b + BEAT / 4, 0.16, pan=-0.3)
        place("drums", hat(0.008), b + 3 * BEAT / 4, 0.12, pan=-0.3)
    if b >= 8.0 and beat_in_bar in (1, 3):
        place("drums", CL, b, 0.55, rev=0.35)
    b += BEAT

# ---------------------------------------------------------------- harmony
# a bar is 2 s; the progression turns every bar: Am9 · Fmaj9 · C6/9 · G(add9)
CHORDS = [
    (33, [57, 60, 64, 67, 71]),
    (29, [53, 57, 60, 64, 67]),
    (36, [55, 60, 64, 69, 74]),
    (31, [55, 59, 62, 67, 69]),
]


def pad_note(freq, dur, att=0.5, rel=1.2):
    n = int((dur + rel) * SR)
    t = tt(n)
    s = np.zeros(n)
    for cents in (-9, 0, 9):
        r = 2 ** (cents / 1200)
        for k in range(1, 9):
            s += np.sin(2 * np.pi * freq * r * k * t + rng.uniform(0, 2 * np.pi)) / k**1.7
    env = np.minimum(1, t / att) * np.where(t > dur, np.exp(-(t - dur) / (rel / 4)), 1)
    return s * env / 6


def bass_note(freq, dur, decay=0.16):
    n = int((dur + 0.05) * SR)
    t = tt(n)
    s = np.sin(2 * np.pi * freq * t) + 0.3 * np.sin(4 * np.pi * freq * t) + 0.1 * np.sin(6 * np.pi * freq * t)
    env = np.minimum(1, t / 0.006) * np.exp(-t / decay) * np.where(t > dur, np.exp(-(t - dur) / 0.015), 1)
    return np.tanh(1.3 * s) * env * 0.5


def pluck(freq):
    t = tt(int(0.6 * SR))
    s = np.sin(2 * np.pi * freq * t) + 0.35 * np.sin(4 * np.pi * freq * t) + 0.12 * np.sin(6 * np.pi * freq * t)
    return s * np.exp(-t / 0.16) * np.minimum(1, t / 0.002) * 0.3


bar = 0
while bar * 2 < DUR:
    t0 = bar * 2.0
    root, notes = CHORDS[bar % 4]
    if t0 >= 26.0:
        root, notes = 29, [53, 57, 60, 64, 67, 72]  # the end rings on Fmaj9
    last = t0 >= 26.0
    length = (DUR - t0) if last else 2.0
    for m in notes:
        place("pad", pad_note(midi(m), length, rel=2.0 if last else 1.0), t0, 0.5, pan=rng.uniform(-0.5, 0.5), rev=0.5)
    if 2.0 <= t0 < 23.0:
        # bass on the off-beats (house), an octave up from the root
        for i in range(4):
            at = t0 + i * BEAT + BEAT / 2
            if at < DRUM_END:
                place("bass", bass_note(midi(root + 12), 0.2), at, 0.55)
    if 12.0 <= t0 < 23.0:
        arp = sorted(notes)[1:] + [n + 12 for n in sorted(notes)[1:3]]
        for i in range(16):
            at = t0 + i * 0.125
            if at < 12.4 or at >= 23.3:
                continue
            m = arp[(i * 3) % len(arp)] + 12
            place("music", pluck(midi(m)), at, 0.22 + 0.06 * (i % 4 == 0), pan=0.45 if i % 2 else -0.45, rev=0.4)
    if last:
        place("bass", bass_note(midi(root + 12), length - 0.5, decay=1.2), t0, 0.35)
        break
    bar += 1

# the music breathes with the kick (sidechain) while the drums play
t_all = tt(N)
since = np.mod(t_all - DRUM_START, BEAT)
pump = np.where((t_all >= DRUM_START) & (t_all < DRUM_END), 1 - 0.55 * np.exp(-since / 0.11), 1)
for name in ("pad", "music"):
    buses[name] *= pump
# gentle swell at the start and a fade at the end
buses["pad"] *= np.clip(t_all / 1.6, 0, 1) ** 2
fade = np.clip((DUR - t_all) / 0.6, 0, 1)

# ---------------------------------------------------------------- sound effects
def click_tick(f=3200, d=0.004, g=1.0):
    t = tt(int(0.03 * SR))
    s = spectral(noise(len(t)), bp(f * 0.6, f * 1.8)) * np.exp(-t / d)
    return s * g


def sfx_type():
    return click_tick(rng.uniform(2500, 4200), 0.0025, 0.5)


def sfx_key():
    t = tt(int(0.08 * SR))
    s = np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.012) * 0.6
    c = click_tick(2200, 0.004, 0.8)
    s[: len(c)] += c
    return s


def sfx_click():
    a = click_tick(4200, 0.003, 1.0)
    out = np.zeros(int(0.09 * SR))
    out[: len(a)] += a
    i = int(0.055 * SR)
    out[i : i + len(a)] += click_tick(3000, 0.003, 0.6)
    return out


def sfx_snap():
    return click_tick(6000, 0.0018, 0.45)


def blip(f0, f1, dur, g=0.5):
    t = tt(int(dur * SR))
    f = f0 + (f1 - f0) * (1 - np.exp(-t / (dur / 4)))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / (dur / 3)) * np.minimum(1, t / 0.002) * g


def bell(freqs, dur=1.2, g=0.4):
    t = tt(int(dur * SR))
    s = np.zeros_like(t)
    for i, f in enumerate(freqs):
        d = 0.06 * i
        tt_ = np.clip(t - d, 0, None)
        on = t >= d
        s += on * (np.sin(2 * np.pi * f * tt_) + 0.3 * np.sin(2 * np.pi * f * 2.76 * tt_) * np.exp(-tt_ / 0.08)) * np.exp(-tt_ / (dur / 3))
    return s * g / len(freqs)


def whoosh(dur=0.7, lo=500, hi=5000, g=0.6):
    n = int(dur * SR)
    t = tt(n)
    x = np.sin(np.pi * np.clip(t / dur, 0, 1)) ** 2
    low = spectral(noise(n), bp(lo / 2, lo * 2))
    high = spectral(noise(n), bp(hi / 3, hi * 1.5))
    s = (low * (1 - x) + high * x) * x
    return s * g / np.max(np.abs(s))


def riser(dur=1.2, g=0.5):
    n = int(dur * SR)
    t = tt(n)
    x = (t / dur) ** 2
    s = spectral(noise(n), bp(800, 9000)) * x * 0.5
    f = 220 * 2 ** (2.2 * t / dur)
    s += np.sin(2 * np.pi * np.cumsum(f) / SR) * x * 0.25
    return s * g


def impact(g=1.0):
    t = tt(int(1.6 * SR))
    f = 38 + 90 * np.exp(-t / 0.05)
    boom = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.45)
    crack = spectral(noise(len(t)), lp(3000)) * np.exp(-t / 0.05) * 0.5
    return np.tanh(1.4 * (boom + crack)) * g


def lock():
    t = tt(int(0.25 * SR))
    s = (np.sin(2 * np.pi * 2100 * t) + 0.6 * np.sin(2 * np.pi * 3370 * t)) * np.exp(-t / 0.025) * 0.35
    s += np.sin(2 * np.pi * 140 * t) * np.exp(-t / 0.03) * 0.5
    return s


def shutter():
    out = np.zeros(int(0.06 * SR))
    a = click_tick(2600, 0.004, 0.7)
    out[: len(a)] += a
    i = int(0.028 * SR)
    out[i : i + len(a)] += click_tick(1800, 0.005, 0.5)
    return out


def drop():
    s = blip(160, 70, 0.18, 0.7)
    c = click_tick(2500, 0.003, 0.5)
    s[: len(c)] += c
    return s


def sparkle():
    out = np.zeros(int(0.8 * SR))
    for i, m in enumerate([84, 88, 91, 96, 100]):
        s = blip(midi(m), midi(m), 0.35, 0.25)
        j = int(i * 0.05 * SR)
        out[j : j + len(s)] += s[: len(out) - j]
    return out


SFX = {
    "type": lambda: (sfx_type(), 0.0, 0.05),
    "key": lambda: (sfx_key(), 0.0, 0.05),
    "click": lambda: (sfx_click(), 0.1, 0.08),
    "snap": lambda: (sfx_snap(), 0.2, 0.05),
    "tick": lambda: (click_tick(1600, 0.003, 0.6), 0.35, 0.1),
    "pop": lambda: (blip(420, 980, 0.12, 0.55), 0.0, 0.2),
    "tile": lambda: (blip(300, 620, 0.1, 0.4), 0.0, 0.2),
    "notify": lambda: (bell([midi(88), midi(95)], 1.0, 0.7), 0.0, 0.35),
    "success": lambda: (bell([midi(84), midi(88), midi(91), midi(96)], 1.4, 0.8), 0.0, 0.4),
    "chime": lambda: (bell([midi(81), midi(88), midi(93)], 2.5, 0.6), 0.0, 0.5),
    "sparkle": lambda: (sparkle(), 0.0, 0.4),
    "whoosh": lambda: (whoosh(0.7), 0.0, 0.25),
    "swish": lambda: (whoosh(0.35, 1500, 7000, 0.5), 0.3, 0.15),
    "impact": lambda: (impact(), 0.0, 0.3),
    "lock": lambda: (lock(), 0.0, 0.2),
    "shutter": lambda: (shutter(), 0.0, 0.08),
    "rec": lambda: (blip(880, 880, 0.12, 0.35), 0.0, 0.1),
    "drop": lambda: (drop(), 0.0, 0.2),
}
GAIN = {"type": 0.55, "key": 0.7, "click": 0.75, "snap": 0.5, "tick": 0.35, "pop": 0.45, "tile": 0.45, "notify": 0.55, "success": 0.6,
        "chime": 0.6, "sparkle": 0.35, "whoosh": 0.5, "swish": 0.45, "impact": 0.9, "lock": 0.6, "shutter": 0.5, "rec": 0.4, "drop": 0.6}
missing = set()
for c in cues["cues"]:
    kind = c["type"]
    if kind not in SFX:
        missing.add(kind)
        continue
    sig, pan, rev = SFX[kind]()
    place("sfx", sig, c["t"], GAIN[kind] * c.get("gain", 1), pan=pan + rng.uniform(-0.1, 0.1), rev=rev)
if missing:
    print("no sound for:", ", ".join(sorted(missing)), file=sys.stderr)

# risers into the two big moments
place("sfx", riser(1.1, 0.35), 2.0 - 1.1)
place("sfx", riser(1.5, 0.4), 26.0 - 1.5, rev=0.2)

# ---------------------------------------------------------------- reverb and mix
def reverb_ir(seconds=1.8):
    n = int(seconds * SR)
    t = tt(n)
    pre = int(0.018 * SR)
    irs = []
    for _ in range(2):
        ir = noise(n) * np.exp(-t / (seconds / 6.5))
        ir = spectral(ir, lp(5000, 1))
        ir[:pre] = 0
        irs.append(ir / np.sqrt(np.sum(ir**2)))
    return irs


def convolve(x, h):
    n = len(x) + len(h) - 1
    size = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(x, size) * np.fft.rfft(h, size), size)[: len(x)]


irs = reverb_ir()
wet = np.stack([convolve(send[0], irs[0]), convolve(send[1], irs[1])])
for ch in (0, 1):
    buses["pad"][ch] = spectral(buses["pad"][ch], lambda f: hp(170, 2)(f) * lp(4200, 1)(f))
    buses["bass"][ch] = spectral(buses["bass"][ch], lp(900, 2))
    wet[ch] = spectral(wet[ch], hp(200, 1))
mix = 0.85 * buses["drums"] + 0.55 * buses["pad"] + 0.6 * buses["bass"] + 0.7 * buses["music"] + 1.0 * buses["sfx"] + 0.45 * wet
mix *= fade
mix = np.tanh(mix * 0.9) / 0.9
mix /= max(1e-9, np.max(np.abs(mix))) / 0.89

raw = OUT / "soundtrack-raw.wav"
with wave.open(str(raw), "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((np.clip(mix.T, -1, 1) * 32767).astype("<i2").tobytes())

# loudness for the web: about -14 LUFS, peaks under -1 dBTP
subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(raw), "-af", "loudnorm=I=-14:TP=-1.2:LRA=9", "-ar", str(SR), str(OUT / "soundtrack.wav")], check=True)
raw.unlink()
print(f"{len(cues['cues'])} cues → {OUT / 'soundtrack.wav'}")
