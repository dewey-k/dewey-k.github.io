"""Cut a generated sprite out of its plain white background.

Flood-fills from the image border over near-white pixels (the subjects all have a
dark outline, so the fill stops there), feathers the edge, trims and pads.
Usage: python3 tools/cutout.py in.png out.png [crop=x0,y0,x1,y1] [scale=2]
"""
import sys
from collections import deque
from PIL import Image, ImageFilter

src, dst = sys.argv[1], sys.argv[2]
opts = dict(a.split('=') for a in sys.argv[3:])
im = Image.open(src).convert('RGB')
if 'crop' in opts:
    im = im.crop(tuple(int(v) for v in opts['crop'].split(',')))
scale = int(opts.get('scale', 2))
im = im.resize((im.width * scale, im.height * scale), Image.LANCZOS)
w, h = im.size
px = im.load()
TOL = int(opts.get('tol', 38))

def whiteish(p):
    return min(p) >= 255 - TOL and max(p) - min(p) < 28

bg = bytearray(w * h)
q = deque()
for x in range(w):
    q.append((x, 0)); q.append((x, h - 1))
for y in range(h):
    q.append((0, y)); q.append((w - 1, y))
while q:
    x, y = q.popleft()
    i = y * w + x
    if bg[i] or not whiteish(px[x, y]):
        continue
    bg[i] = 1
    if x > 0: q.append((x - 1, y))
    if x < w - 1: q.append((x + 1, y))
    if y > 0: q.append((x, y - 1))
    if y < h - 1: q.append((x, y + 1))

mask = Image.new('L', (w, h), 0)
mask.putdata([0 if b else 255 for b in bg])
# shrink one pixel to drop the light halo, then soften the edge
mask = mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
out = im.convert('RGBA')
out.putalpha(mask)
box = mask.point(lambda v: 255 if v > 20 else 0).getbbox()
if box:
    out = out.crop(box)
pad = 6
canvas = Image.new('RGBA', (out.width + pad * 2, out.height + pad * 2), (0, 0, 0, 0))
canvas.paste(out, (pad, pad))
canvas.save(dst, optimize=True)
print(dst, canvas.size)
