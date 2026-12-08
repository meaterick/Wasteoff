"""Bake the surveyed Peace Plaza paving and normal map from the scene's metre coordinates."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance

ROOT = Path(__file__).resolve().parents[1]
SITE = json.loads((ROOT / 'src/market/peacePlazaSite.json').read_text())['paving']
OUTPUT = ROOT / 'public/textures/campus'
PIXELS_PER_METRE = 28


def ring_edge(value, width):
    return np.clip(1 - np.abs(value) / width, 0, 1)


def joint(value, interval, seam):
    return ring_edge((value + interval / 2) % interval - interval / 2, seam)


def bake():
    left, back, right, front = SITE['textureBounds']
    width, height = round((right - left) * PIXELS_PER_METRE), round((front - back) * PIXELS_PER_METRE)
    u = left + (np.arange(width, dtype=np.float32)[None, :] + .5) / PIXELS_PER_METRE
    v = front - (np.arange(height, dtype=np.float32)[:, None] + .5) / PIXELS_PER_METRE
    (ax, az), (bx, bz) = SITE['rings']
    radius_a, radius_b = np.hypot(u - ax, v - az), np.hypot(u - bx, v - bz)
    d = np.minimum(radius_a, radius_b)
    angle = np.where(radius_a < radius_b, np.arctan2(v - az, u - ax), np.arctan2(v - bz, u - bx))
    hue = np.zeros((height, width, 3), dtype=np.float32)
    hue[:] = (197, 165, 146)
    bands = [
        (0, 2.2, (209, 183, 158)), (5.4, 6.9, (168, 150, 139)), (9.7, 11.0, (185, 149, 133)),
        (14.0, 15.68, (165, 152, 141)), (18.6, 20.53, (180, 145, 130)), (23.1, 24.97, (173, 152, 138)),
        (27.6, 29.15, (190, 156, 141)),
    ]
    for near, far, color in bands:
        hue[(d >= near) & (d <= far)] = color
    for start, depth, count in [(2.55, 1.43, 14), (7.42, 1.57, 32), (15.86, 1.38, 56), (22.04, .85, 74)]:
        zigzag = 1 - 2 * np.abs((angle * count / (2 * np.pi)) % 1 - .5)
        hue[(d > start) & (d < start + depth * zigzag)] = (181, 150, 135)
    (cx, cz), radius = SITE['court']['center'], SITE['court']['radius']
    dc = np.hypot(u - cx, v - cz)
    theta = np.arctan2(v - cz, u - cx)
    centre = dc <= radius
    hue[centre] = (185, 184, 173)
    hue[(dc >= radius - .24) & (dc < radius + .37)] = (154, 149, 136)
    hue[(dc < 10.25) & (dc >= 2.2)] = (195, 184, 168)
    hue[((dc >= 10.18) & (dc < 10.33)) | (dc < 2.2)] = (139, 141, 130)
    spokes = np.cos(theta * 8)
    star = (dc < 4.2 + 5.16 * np.maximum(0, spokes) ** 2.1) & (dc >= 2.2)
    hue[star & (np.sin(theta * 4) > 0)] = (151, 126, 118)
    hue[star & (np.sin(theta * 4) <= 0)] = (119, 133, 119)
    grout = np.where(centre,
        np.maximum(joint(u, .56, .022), joint(v, .56, .022)),
        np.maximum(joint(d, .39, .018), joint(angle * np.maximum(1, np.floor(d / .39) * .39), .47, .019)))
    # Keep the baked color lighting neutral. The renderer supplies shadows and sun.
    rng = np.random.default_rng(1252)
    grain = rng.normal(0, 1.5, (height, width)).astype(np.float32)
    coarse = Image.fromarray(rng.integers(65, 191, (height // 16 + 1, width // 16 + 1), dtype=np.uint8))
    weathering = (np.asarray(coarse.resize((width, height), Image.Resampling.BICUBIC), dtype=np.float32) - 127) / 16
    block = np.sin(np.floor(u * 2.32) * 13.7 + np.floor(v * 2.64) * 5.3) * 1.85
    shade = weathering + grain + block - 11.5 * grout
    albedo = Image.fromarray(np.uint8(np.clip(hue + shade[..., None], 0, 255)))
    relief = -grout * .34 + grain * .007 + weathering * .016
    dy, dx = np.gradient(relief)
    magnitude = np.sqrt(1 + dx * dx + dy * dy)
    rgb = np.stack((-dx / magnitude, dy / magnitude, 1 / magnitude), axis=-1)
    normals = Image.fromarray(np.uint8(np.round(127.5 * (rgb + 1))))
    albedo.save(OUTPUT / 'peace-paving.webp', quality=88, method=6)
    normals.save(OUTPUT / 'peace-paving-normal.webp', quality=87, method=6)


def crop_plaque(reference):
    # Coordinates on HanKooKin's 750 × 500 public-domain photograph.
    with Image.open(reference) as image:
        if image.size != (750, 500):
            raise ValueError('Use the full 750 by 500 pixel photograph of the bear.')
        plaque = image.convert('RGB').transform((224, 224), Image.Transform.QUAD,
            (598, 330, 610, 394, 666, 390, 655, 329), Image.Resampling.BICUBIC)
    ImageEnhance.Color(plaque).enhance(.8).save(OUTPUT / 'peace-plaque.webp', quality=91, method=6)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plaque-reference', type=Path, help='Original public-domain photograph for the plaque crop')
    args = parser.parse_args()
    bake()
    if args.plaque_reference:
        crop_plaque(args.plaque_reference)
