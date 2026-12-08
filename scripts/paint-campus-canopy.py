"""Generate a seamless, metre-scale canopy study for the Jukjeon terrain and tree crowns."""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

SIZE = 864
rng = np.random.default_rng(327617)
height = np.zeros((SIZE, SIZE), dtype=np.float32)
species = np.zeros_like(height)

# Paint irregular, interleaved broadleaf crowns. All stamps wrap at the edge
# so the forest map tiles on the surrounding hills without seams.
for j in range(15):
    for i in range(15):
        x = round((i + rng.uniform(-.38, .38)) * SIZE / 15)
        y = round((j + rng.uniform(-.38, .38)) * SIZE / 15)
        radius = rng.uniform(18, 40)
        crown = rng.uniform(.17, .55)
        tint = rng.uniform(-1, 1)
        for lobe in range(7):
            angle = rng.uniform(0, np.pi * 2)
            reach = radius * rng.uniform(.04, .68)
            loc_x = round(x + np.cos(angle) * reach)
            loc_y = round(y + np.sin(angle) * reach)
            rx, ry = rng.uniform(.38, .78, 2) * radius
            span = int(np.ceil(max(rx, ry)))
            sy, sx = np.mgrid[-span:span+1, -span:span+1]
            q = (sx / rx)**2 + (sy / ry)**2
            bulge = crown * np.maximum(0, 1 - q)**.52 + rng.uniform(.001, .055)
            bulge[q > 1] = 0
            picks = np.ix_((loc_y + np.arange(-span, span+1)) % SIZE, (loc_x + np.arange(-span, span+1)) % SIZE)
            before = height[picks]
            species[picks] = np.where(bulge > before, tint, species[picks])
            height[picks] = np.maximum(before, bulge)

noise = height.copy()
for scale, amount in [(3, .026), (7, .012), (19, .006)]:
    low = rng.integers(0, 256, (SIZE // scale, SIZE // scale), dtype=np.uint8)
    noise += amount * (np.asarray(Image.fromarray(low).resize((SIZE, SIZE), Image.Resampling.BICUBIC)) / 128 - 1)
ridge = (np.roll(noise, -2, axis=1) - np.roll(noise, 2, axis=1)) * 4.0
ridge -= (np.roll(noise, -2, axis=0) - np.roll(noise, 2, axis=0)) * 3.8
slope = np.minimum(.68, np.maximum(-.55, ridge))
canopy = np.maximum(0, np.minimum(1, noise * 1.24))
dark = np.array([26, 45, 31])
light = np.array([78, 101, 52])
pixels = dark + canopy[..., None] * (light - dark)
pixels += slope[..., None] * np.array([22, 27, 14])
pixels += species[..., None] * np.array([11, 8, 3]) * canopy[..., None]
pixels += rng.normal(0, 1.2, (SIZE, SIZE, 1))
out = Path(__file__).resolve().parents[1] / 'public' / 'textures' / 'campus' / 'woodland-canopy.webp'
Image.fromarray(np.clip(pixels, 0, 255).astype(np.uint8)).save(out, quality=87, method=6)

# A small alpha-cut branch spray for the flowering alleys in the spring guide.
spray = Image.new('RGBA', (352, 352))
draw = ImageDraw.Draw(spray, 'RGBA')
branch = [(185, 350), (173, 265), (182, 202), (157, 139), (176, 69)]
draw.line(branch, fill=(80, 65, 49, 255), width=5)
for i in range(58):
    z = rng.uniform(.07, .99)
    y = int(330 - 276 * z)
    x = int(177 + rng.normal(0, 64 * (1 - .62 * z)))
    draw.line([(177 + int(15 * np.cos(z * 9)), y + 44), (x, y)], fill=(104, 87, 69, 230), width=2)
    if i % 4 == 0:
        draw.ellipse((x - 14, y - 5, x + 5, y + 6), fill=(110, 130, 65, 232))
    for k in range(int(rng.integers(3, 8))):
        bx = x + rng.normal(0, 8.3)
        by = y + rng.normal(0, 9.5)
        scale = rng.uniform(2.1, 4.1)
        pink = (int(rng.integers(221, 255)), int(rng.integers(146, 204)), int(rng.integers(172, 218)), 255)
        for j in range(5):
            t = j * np.pi * .4
            px, py = bx + np.cos(t) * scale, by + np.sin(t) * scale
            draw.ellipse((px - scale, py - scale, px + scale, py + scale), fill=pink)
        draw.ellipse((bx - 1.4, by - 1.4, bx + 1.4, by + 1.4), fill=(193, 108, 125, 255))
spray.save(out.with_name('spring-cherry.webp'), quality=87, method=6)
