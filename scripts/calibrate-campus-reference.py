"""Align a top-down reference image to campus metre coordinates using control points."""

import argparse
import json
from math import ceil, floor, hypot, isfinite, sqrt
from pathlib import Path

from PIL import Image, ImageDraw


def fit(anchors):
    pixels = [(float(a['pixel'][0]), -float(a['pixel'][1])) for a in anchors]
    survey = [tuple(map(float, a['world'])) for a in anchors]
    if len(pixels) < 3 or not all(isfinite(k) for point in pixels + survey for k in point):
        raise ValueError('Provide at least three finite pixel and world coordinate pairs.')
    px, py = [sum(axis) / len(pixels) for axis in zip(*pixels)]
    sx, sz = [sum(axis) / len(survey) for axis in zip(*survey)]
    source = [(x - px, y - py) for x, y in pixels]
    target = [(x - sx, z - sz) for x, z in survey]
    xx = sum(x * x for x, _ in source)
    yy = sum(y * y for _, y in source)
    xy = sum(x * y for x, y in source)
    if xx * yy - xy * xy <= 1e-7 * (xx + yy) ** 2:
        raise ValueError('Choose well-spaced anchors around the area, away from a single line.')
    a = sum(x * u + y * v for (x, y), (u, v) in zip(source, target)) / (xx + yy)
    b = sum(x * v - y * u for (x, y), (u, v) in zip(source, target)) / (xx + yy)
    tx, tz = sx - a * px + b * py, sz - b * px - a * py
    scale = a * a + b * b
    if scale <= 1e-12:
        raise ValueError('Check the world anchors. The estimated image scale is zero.')
    errors = [hypot(a*x - b*y + tx - u, b*x + a*y + tz - v) for (x, y), (u, v) in zip(pixels, survey)]

    def inverse(x, z):
        return ((a * (x - tx) + b * (z - tz)) / scale, (b * (x - tx) - a * (z - tz)) / scale)

    return inverse, errors, sqrt(scale)


def calibrate(image, specification, output, pixels_per_metre, grid):
    anchors = specification['anchors']
    to_image, errors, metres_per_pixel = fit(anchors)
    points = [a['world'] for a in anchors]
    left, south, right, north = specification.get('bounds', [
        floor(min(p[0] for p in points)) - 10, floor(min(p[1] for p in points)) - 10,
        ceil(max(p[0] for p in points)) + 10, ceil(max(p[1] for p in points)) + 10,
    ])
    width, height = round((right - left) * pixels_per_metre), round((north - south) * pixels_per_metre)
    if width < 1 or height < 1 or max(width, height) > 8192:
        raise ValueError('The output bounds and resolution must produce an image between 1 and 8192 pixels per side.')
    x, y = to_image(left, north)
    u, v = to_image(left + 1 / pixels_per_metre, north)
    s, t = to_image(left, north - 1 / pixels_per_metre)
    with Image.open(image) as base:
        result = base.convert('RGB').transform((width, height), Image.Transform.AFFINE,
            (u - x, s - x, x, v - y, t - y, y), Image.Resampling.BICUBIC)
    draw = ImageDraw.Draw(result)

    def on_grid(x, z):
        return (x - left) * pixels_per_metre, (north - z) * pixels_per_metre

    for x in range(ceil(left / grid) * grid, ceil(right), grid):
        px, _ = on_grid(x, north)
        draw.line((px, 0, px, height), fill='#e5d3a1')
        draw.text((px + 3, 4), str(x), fill='white', stroke_width=1, stroke_fill='#333333')
    for z in range(ceil(south / grid) * grid, ceil(north), grid):
        _, py = on_grid(left, z)
        draw.line((0, py, width, py), fill='#e5d3a1')
        draw.text((4, py + 3), str(z), fill='white', stroke_width=1, stroke_fill='#333333')
    for anchor, error in zip(anchors, errors):
        px, py = on_grid(*anchor['world'])
        draw.ellipse((px - 4, py - 4, px + 4, py + 4), fill='#ffe0a3', outline='#1c2222')
        print(f"{anchor['name']}: {error:.2f} m residual")
    for path in specification.get('paths', []):
        coordinates = path['points']
        draw.line([on_grid(*p) for p in coordinates], fill='#f5c572', width=3)
        length = sum(hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(coordinates, coordinates[1:]))
        print(f"{path['name']}: {length:.2f} m plan length")
    result.save(output)
    print(f"Fitted {metres_per_pixel:.3f} m/pixel. Anchor RMS residual {sqrt(sum(e*e for e in errors)/len(errors)):.2f} m.")


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('image', type=Path)
    parser.add_argument('specification', type=Path, help='JSON anchors and optional bounds and paths')
    parser.add_argument('output', type=Path)
    parser.add_argument('--pixels-per-metre', type=float, default=6)
    parser.add_argument('--grid', type=int, default=5)
    args = parser.parse_args()
    if not isfinite(args.pixels_per_metre) or args.pixels_per_metre <= 0 or args.grid <= 0:
        parser.error('Grid size and pixels per metre must be positive.')
    try:
        calibrate(args.image, json.loads(args.specification.read_text()), args.output, args.pixels_per_metre, args.grid)
    except (OSError, KeyError, ValueError) as exc:
        parser.error(str(exc))
