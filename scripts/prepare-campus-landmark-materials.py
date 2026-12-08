"""Convert CC0 Poly Haven surface scans into textures for the campus landmarks.

Pass the directory containing concrete_wall_004_diffuse.jpg, concrete_wall_004_nor_gl.jpg,
brick_wall_09_diffuse.jpg and brick_wall_09_nor_gl.jpg (the 1k downloads).
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

source = Path(sys.argv[1])
out = Path(__file__).resolve().parents[1] / 'public' / 'textures' / 'campus'


def image(name, suffix):
    return Image.open(source / (name + '_' + suffix + '.jpg')).convert('RGB').resize((512, 512), Image.Resampling.LANCZOS)


def stone():
    scan = image('concrete_wall_004', 'diffuse').convert('L')
    raw = np.asarray(scan, dtype=np.float32)
    slow = np.asarray(scan.filter(ImageFilter.GaussianBlur(12)), dtype=np.float32)
    stone_color = np.array([207, 199, 185], dtype=np.float32)
    variation = .86 * (raw - np.median(raw)) + .41 * (raw - slow)
    color = stone_color + variation[..., None]
    Image.fromarray(np.clip(color, 0, 255).astype(np.uint8)).save(out / 'history-stone.webp', quality=85, method=6)
    norm = np.asarray(image('concrete_wall_004', 'nor_gl'), dtype=np.float32)
    norm = norm * .48 + np.array([128, 128, 255]) * .52
    Image.fromarray(np.clip(norm, 0, 255).astype(np.uint8)).save(out / 'history-stone-normal.webp', quality=87, method=6)


def brick():
    warm = np.asarray(image('brick_wall_09', 'diffuse'), dtype=np.float32)
    luma = .22 * warm[:, :, 0] + .70 * warm[:, :, 1] + .08 * warm[:, :, 2]
    color = warm * .83 + luma[..., None] * .17 + np.array([7, 4, 1])
    Image.fromarray(np.clip(color, 0, 255).astype(np.uint8)).save(out / 'engineering-brick.webp', quality=85, method=6)
    norm = np.asarray(image('brick_wall_09', 'nor_gl'), dtype=np.float32)
    norm = norm * .70 + np.array([128, 128, 255]) * .30
    Image.fromarray(np.clip(norm, 0, 255).astype(np.uint8)).save(out / 'engineering-brick-normal.webp', quality=86, method=6)


stone()
brick()


def water():
    y, x = np.mgrid[:256, :256] * (2 * np.pi / 256)
    h = .8 * np.sin(7*x + 4*y + .71*np.sin(3*y)) + .43 * np.sin(19*x - 11*y) + .25 * np.sin(29*x + 3*y)
    dx = (np.roll(h, -1, axis=1) - np.roll(h, 1, axis=1)) * .31
    dy = (np.roll(h, -1, axis=0) - np.roll(h, 1, axis=0)) * .31
    normal = np.stack((-dx, dy, np.ones_like(dx)), axis=2)
    normal /= np.linalg.norm(normal, axis=2, keepdims=True)
    Image.fromarray((normal * 127.5 + 127.5).astype(np.uint8)).save(out / 'canal-ripple-normal.webp', quality=91, method=6)


water()
