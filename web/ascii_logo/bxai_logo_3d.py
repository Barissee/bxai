"""
bxai.one  -  3D ASCII Logo, dreht sich nach links um die eigene Achse.
Start:  python bxai_logo_3d.py      (Beenden mit Strg+C)
"""
import os
import sys
import time
import shutil
import numpy as np

# ---------------------------------------------------------------------------
# Pixel-Schrift (10 Zeilen hoch, Strichstaerke 2) fuer "bxai.one"
# ---------------------------------------------------------------------------
GLYPHS = {
    "b": ["##.....", "##.....", "##.....", "##.....", "######.",
          "##...##", "##...##", "##...##", "##...##", "######."],
    "x": [".......", ".......", ".......", ".......", "##...##",
          ".##.##.", "..###..", "..###..", ".##.##.", "##...##"],
    "a": [".......", ".......", ".......", ".......", ".######",
          "##...##", "##...##", "##...##", "##..###", ".######"],
    "i": ["##", "##", "..", "..", "##", "##", "##", "##", "##", "##"],
    ".": ["..", "..", "..", "..", "..", "..", "..", "..", "##", "##"],
    "o": [".......", ".......", ".......", ".......", ".#####.",
          "##...##", "##...##", "##...##", "##...##", ".#####."],
    "n": [".......", ".......", ".......", ".......", "######.",
          "##...##", "##...##", "##...##", "##...##", "##...##"],
    "e": [".......", ".......", ".......", ".......", ".#####.",
          "##...##", "#######", "##.....", "##...##", ".#####."],
}

TEXT = "bxai.one"
DEPTH = 3.0          # Tiefe der Extrusion (in Pixel-Einheiten)
STEP = 0.18          # Abtastdichte der Oberflaeche
FRAMES = 420         # Bilder pro Umdrehung (420 / 30 fps = 14 Sekunden)
EASE = 0.45          # 0 = gleichmaessig; >0 = verweilt elegant, wenn die Front zu sehen ist
FPS = 30
RAMP = ".,-~:;=!*#$@"


def build_grid(text):
    rows = []
    for r in range(10):
        line = ""
        for k, ch in enumerate(text):
            line += GLYPHS[ch][r] + ("." if k < len(text) - 1 else "")
        rows.append(line)
    return np.array([[c == "#" for c in row] for row in rows])


def build_surface(grid):
    """Erzeugt Oberflaechenpunkte + Normalen des extrudierten Schriftzugs."""
    h, w = grid.shape
    pts, nrm = [], []
    s = np.arange(STEP / 2, 1, STEP)
    d = np.arange(STEP / 2, DEPTH, STEP)
    uu, vv = np.meshgrid(s, s)
    uu, vv = uu.ravel(), vv.ravel()
    du, dd = np.meshgrid(s, d)
    du, dd = du.ravel(), dd.ravel()

    def filled(r, c):
        return 0 <= r < h and 0 <= c < w and grid[r, c]

    for r in range(h):
        for c in range(w):
            if not grid[r, c]:
                continue
            # Vorder- und Rueckseite (z=0 vorne, z=DEPTH hinten)
            for z, nz in ((0.0, -1.0), (DEPTH, 1.0)):
                p = np.stack([c + uu, r + vv, np.full_like(uu, z)], 1)
                pts.append(p)
                nrm.append(np.tile([0, 0, nz], (len(p), 1)))
            # Seitenflaechen nur wo kein Nachbar ist
            if not filled(r, c - 1):
                p = np.stack([np.full_like(du, c), r + du, dd], 1)
                pts.append(p); nrm.append(np.tile([-1, 0, 0], (len(p), 1)))
            if not filled(r, c + 1):
                p = np.stack([np.full_like(du, c + 1), r + du, dd], 1)
                pts.append(p); nrm.append(np.tile([1, 0, 0], (len(p), 1)))
            if not filled(r - 1, c):
                p = np.stack([c + du, np.full_like(du, r), dd], 1)
                pts.append(p); nrm.append(np.tile([0, -1, 0], (len(p), 1)))
            if not filled(r + 1, c):
                p = np.stack([c + du, np.full_like(du, r + 1), dd], 1)
                pts.append(p); nrm.append(np.tile([0, 1, 0], (len(p), 1)))

    P = np.concatenate(pts).astype(np.float64)
    N = np.concatenate(nrm).astype(np.float64)
    # Zentrieren; y nach oben drehen (Weltkoordinaten)
    P[:, 0] -= w / 2
    P[:, 1] = -(P[:, 1] - h / 2)
    P[:, 2] -= DEPTH / 2
    N[:, 1] = -N[:, 1]
    return P, N, w, h


def render_frames(P, N, w, h, cols, rows):
    light = np.array([-0.35, 0.45, -1.0]) * 1.05   # etwas heller fuer die Front
    light /= np.linalg.norm(light) / 1.05
    cam = w * 1.8                                  # Kameraabstand
    sx = (cols - 4) / (w * 1.05)                   # Spalten pro Einheit
    sx = min(sx, (rows - 4) * 2.0 / (h * 1.6))     # passt auch in die Hoehe
    sy = sx * 0.5                                  # Zeichen sind ~2x so hoch wie breit
    cx, cy = cols / 2, rows / 2
    frames = []
    for f in range(FRAMES):
        t = 2 * np.pi * f / FRAMES
        a = t - EASE * np.sin(t)                   # langsam vorne, zuegiger hinten; positiv = nach links
        ca, sa = np.cos(a), np.sin(a)
        x = P[:, 0] * ca + P[:, 2] * sa
        z = -P[:, 0] * sa + P[:, 2] * ca
        y = P[:, 1]
        nx = N[:, 0] * ca + N[:, 2] * sa
        nz = -N[:, 0] * sa + N[:, 2] * ca
        ny = N[:, 1]
        persp = cam / (z + cam)
        px = (cx + sx * x * persp).astype(int)
        py = (cy - sy * y * persp).astype(int)
        lum = nx * light[0] + ny * light[1] + nz * light[2]
        ok = (px >= 0) & (px < cols) & (py >= 0) & (py < rows)
        px, py, z, lum = px[ok], py[ok], z[ok], lum[ok]
        # Z-Buffer: naechster Punkt je Zelle gewinnt
        idx = py * cols + px
        order = np.lexsort((z, idx))
        idx, lum = idx[order], lum[order]
        first = np.ones(len(idx), bool)
        first[1:] = idx[1:] != idx[:-1]
        idx, lum = idx[first], lum[first]
        chars = np.full(rows * cols, " ", dtype="<U1")
        li = np.clip((lum * (len(RAMP) - 1)).astype(int), 0, len(RAMP) - 1)
        chars[idx] = np.array(list(RAMP))[li]
        frames.append("\n".join("".join(chars[r * cols:(r + 1) * cols]) for r in range(rows)))
    return frames


def main():
    os.system("")                                  # ANSI-Codes in cmd aktivieren
    size = shutil.get_terminal_size((120, 30))
    cols, rows = size.columns - 1, size.lines - 1
    grid = build_grid(TEXT)
    P, N, w, h = build_surface(grid)
    frames = render_frames(P, N, w, h, cols, rows)
    out = sys.stdout
    out.write("\x1b[?25l\x1b[2J")                  # Cursor aus, Bildschirm leeren
    try:
        delay = 1.0 / FPS
        f = 0
        while True:
            t = time.perf_counter()
            out.write("\x1b[H" + frames[f])
            out.flush()
            f = (f + 1) % FRAMES
            time.sleep(max(0, delay - (time.perf_counter() - t)))
    except KeyboardInterrupt:
        pass
    finally:
        out.write("\x1b[0m\x1b[?25h\x1b[2J\x1b[H")


if __name__ == "__main__":
    main()
