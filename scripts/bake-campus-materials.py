"""Bake the procedural campus surface textures that have no photographic source.

    python3 scripts/bake-campus-materials.py [variant ...]

Writes public/textures/campus/dku-brick.webp and dku-brick-normal.webp: the salmon facing brick of the
engineering halls and the other 1990s brick buildings on the Jukjeon campus, in running bond with pale
mortar. The colours were sampled from a daylight photograph of the 공학관 south-west elevations; the
modules follow the Korean standard brick (190 x 57 mm with 10 mm joints), so one 1024 px tile covers
2.0 m by 2.0 m: 10 bricks across and 30 courses. Needs numpy and Pillow. The output is deterministic.

The east-brick variant is the paler tan brick of 인문관, 상경관 and 사범관, sampled from photographs that show
it beside the engineering halls (it reads about 12 % greener and 20 % bluer than the salmon brick). It shares
the joint layout, and so dku-brick-normal.webp. Name variants to bake only those; with none, all are baked.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[1] / 'public' / 'textures' / 'campus'
SIZE = 1024
SUPER = 2                 # render at twice the size, then filter down
TILE = 2.0                # metres covered by one texture repeat
COURSES, BRICKS = 30, 10  # 66.7 mm courses, 200 mm brick modules
JOINT = .010              # mortar joint in metres
BRICK = np.array([184, 118, 86], dtype=np.float32)    # sRGB face colour, measured from the reference photo
MORTAR = np.array([205, 194, 178], dtype=np.float32)
VARIANTS = {  # name: (face colour, mortar colour)
    'dku-brick': (BRICK, MORTAR),
    'east-brick': (np.array([192, 148, 116], dtype=np.float32), np.array([214, 204, 190], dtype=np.float32)),
}


def noise(rng, size, scale):
    """Smooth value noise: random lattice values upsampled with bilinear interpolation."""
    cells = max(2, size // scale)
    lattice = rng.random((cells + 1, cells + 1)).astype(np.float32)
    lattice[-1], lattice[:, -1] = lattice[0], lattice[:, 0]  # wrap so the texture tiles
    t = np.linspace(0, cells, size, endpoint=False)
    i = t.astype(int)
    f = (t - i)[None, :]
    g = (t - i)[:, None]
    f, g = f * f * (3 - 2 * f), g * g * (3 - 2 * g)
    a = lattice[i][:, i]
    b = lattice[i][:, i + 1]
    c = lattice[i + 1][:, i]
    d = lattice[i + 1][:, i + 1]
    return (a * (1 - f) + b * f) * (1 - g) + (c * (1 - f) + d * f) * g


def bake(name='dku-brick'):
    brick, mortar_colour = VARIANTS[name]
    rng = np.random.default_rng(1993)
    n = SIZE * SUPER
    metres = TILE / n
    y, x = np.mgrid[:n, :n].astype(np.float32) * metres
    course = np.floor(y / (TILE / COURSES)).astype(int)
    offset = np.where(course % 2 == 1, TILE / BRICKS / 2, 0)
    along = (x + offset) % TILE
    column = np.floor(along / (TILE / BRICKS)).astype(int) % BRICKS
    within_x = along - column * (TILE / BRICKS)
    within_y = y - course * (TILE / COURSES)
    # Distance into the brick face from the nearest joint, in metres (negative inside the mortar).
    edge = np.minimum.reduce([within_x - JOINT / 2, TILE / BRICKS - JOINT / 2 - within_x,
                              within_y - JOINT / 2, TILE / COURSES - JOINT / 2 - within_y])
    face = np.clip(edge / .0025 + .5, 0, 1)

    ids = (course % COURSES) * BRICKS + column
    tone = rng.normal(0, 1, (COURSES * BRICKS, 4)).astype(np.float32)
    shade = 1 + .055 * tone[ids, 0]
    warmth = .030 * tone[ids, 1]
    dark = (rng.random(COURSES * BRICKS) < .06)[ids]
    shade = np.where(dark, shade * .86, shade)
    speckle = noise(rng, n, 3) - .5
    cloud = noise(rng, n, 160) - .5
    grain = rng.normal(0, 1, (n, n)).astype(np.float32)

    color = brick[None, None, :] * shade[..., None]
    color[..., 0] *= 1 + warmth
    color[..., 2] *= 1 - warmth * 1.4
    color *= (1 + .10 * speckle + .05 * cloud + .018 * grain)[..., None]
    mortar = mortar_colour[None, None, :] * (1 + .05 * cloud + .03 * grain)[..., None]
    albedo = color * face[..., None] + mortar * (1 - face[..., None])

    height = face * .004 + (speckle * .0006 + grain * .00012) * face
    height -= (1 - face) * .0008
    image = Image.fromarray(np.clip(albedo, 0, 255).astype(np.uint8)).resize((SIZE, SIZE), Image.Resampling.LANCZOS)
    image.save(OUT / f'{name}.webp', quality=88, method=6)
    mean = np.asarray(image, dtype=np.float32).reshape(-1, 3).mean(0)
    print(f'{name}: {SIZE}px for {TILE} m, mean sRGB {mean.round(1)}')
    if name != 'dku-brick':
        return

    # OpenGL convention: green points along +v, which is up in the image as loaded by three.js and glTF.
    h = height.astype(np.float64)
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) / (2 * metres)
    dy = (np.roll(h, 1, axis=0) - np.roll(h, -1, axis=0)) / (2 * metres)
    normal = np.stack((-dx * .5, -dy * .5, np.ones_like(dx)), axis=2)
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    rgb = (normal * 127.5 + 127.5).astype(np.uint8)
    Image.fromarray(rgb).resize((SIZE, SIZE), Image.Resampling.LANCZOS).save(OUT / 'dku-brick-normal.webp', quality=90, method=6)


if __name__ == '__main__':
    for variant in sys.argv[1:] or VARIANTS:
        bake(variant)
