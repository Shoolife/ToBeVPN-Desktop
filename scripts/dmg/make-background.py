#!/usr/bin/env python3
"""The macOS installer window's background (scripts/macos-dmg.sh): a caption,
an arrow from ToBeVPN to Applications, a line above the uninstaller.
Window 660 x 440 points; written at 1x and 2x (Retina).
Run: python3 scripts/dmg/make-background.py  (needs Pillow and Noto Sans)."""

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 660, 440
# Where create-dmg puts the icons' centres (points): keep in step with macos-dmg.sh.
APP = (165, 205)
APPS = (495, 205)
FONT_BOLD = "/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf"
FONT = "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"
HERE = Path(__file__).resolve().parent


def draw(scale: int) -> Image.Image:
    s = scale
    img = Image.new("RGB", (W * s, H * s))
    px = img.load()
    # A soft light background, a cool tint toward the top (as the app's light theme).
    top, bottom = (238, 246, 252), (250, 252, 254)
    for y in range(H * s):
        k = y / (H * s - 1)
        c = tuple(round(top[i] + (bottom[i] - top[i]) * k) for i in range(3))
        for x in range(W * s):
            px[x, y] = c
    d = ImageDraw.Draw(img)

    title = ImageFont.truetype(FONT_BOLD, 22 * s)
    sub = ImageFont.truetype(FONT, 13 * s)
    caption = "Перетащите ToBeVPN в «Программы»"
    tw = d.textlength(caption, font=title)
    d.text(((W * s - tw) / 2, 34 * s), caption, font=title, fill=(18, 24, 38))
    hint = "Drag ToBeVPN to Applications"
    hw = d.textlength(hint, font=sub)
    d.text(((W * s - hw) / 2, 68 * s), hint, font=sub, fill=(110, 120, 140))

    # The arrow between the icons: a gentle arc, the app's teal, a soft glow.
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    x0, x1 = (APP[0] + 78) * s, (APPS[0] - 78) * s
    y = APP[1] * s
    pts = []
    for i in range(41):
        t = i / 40
        pts.append((x0 + (x1 - x0) * t, y - math.sin(t * math.pi) * 14 * s))
    teal = (0, 190, 170, 255)
    ld.line(pts, fill=teal, width=6 * s, joint="curve")
    # Its head, along the arc's end.
    ex, ey = pts[-1]
    px_, py_ = pts[-4]
    ang = math.atan2(ey - py_, ex - px_)
    size = 18 * s
    head = [
        (ex + math.cos(ang) * 4 * s, ey + math.sin(ang) * 4 * s),
        (ex - math.cos(ang - 0.5) * size, ey - math.sin(ang - 0.5) * size),
        (ex - math.cos(ang + 0.5) * size, ey - math.sin(ang + 0.5) * size),
    ]
    ld.polygon(head, fill=teal)
    glow = layer.filter(ImageFilter.GaussianBlur(6 * s))
    glow_alpha = glow.split()[3].point(lambda a: a * 0.35)
    glow.putalpha(glow_alpha)
    img = Image.alpha_composite(img.convert("RGBA"), glow)
    img = Image.alpha_composite(img, layer)

    # A thin line between the install and the uninstaller below it (Finder
    # writes its name under it).
    d = ImageDraw.Draw(img)
    d.line([(60 * s, 302 * s), ((W - 60) * s, 302 * s)], fill=(214, 224, 236), width=1 * s)
    return img.convert("RGB")


if __name__ == "__main__":
    draw(1).save(HERE / "background.png")
    draw(2).save(HERE / "background@2x.png")
    print("written", HERE / "background.png", HERE / "background@2x.png")
