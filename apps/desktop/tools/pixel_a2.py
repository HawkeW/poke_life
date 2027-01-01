"""A2 fine-pixel art: an articulated pixel rig for the two people and painted rooms.

Every pixel is rasterised at the final resolution with hard edges: no blur, no
anti-aliasing and no upscaled source image. People are posed per action and
frame through a small skeleton, so each of the 11 rows has its own silhouette.
Run through apps/desktop/tools/make-appearance.py (Pillow 12).
"""
from math import cos, hypot, radians, sin
from PIL import Image, ImageColor, ImageDraw, ImageFilter

FRAME_W, FRAME_H = 96, 128
SHEET_W, SHEET_H = FRAME_W * 4, FRAME_H * 11
ROOM_W, ROOM_H = 960, 540
LIGHT = (0.55, -0.83)  # window light comes from the upper right
INK = '#2f2630'

SUNNY = dict(
    ink=INK,
    skin=('#c98562', '#eeb08a', '#f8cfae'),
    blush='#e88a7a',
    hair=('#3a2320', '#5a362b', '#8a5638'),
    cloth=('#9c6420', '#c98a2c', '#edbd52', '#fadb7e'),
    trim='#fff0c8',
    pants=('#27393f', '#344c55', '#4a6870'),
    shoes=('#8a3230', '#b5483f'),
    sole='#fff0d8',
    mouth='#9c3b3b',
    cup=('#6fb0c0', '#a8d0d5'),
    kind='hoodie',
)
RIVER = dict(
    ink=INK,
    skin=('#c58a6c', '#ecc0a0', '#f9dcc2'),
    blush='#e5958a',
    hair=('#1f1f33', '#302d3b', '#5a5675'),
    cloth=('#3d5f78', '#587e8c', '#86b4c2', '#b9d9de'),
    trim='#e6f2f0',
    pants=('#262d42', '#38435e', '#52607f'),
    shoes=('#a9a39b', '#e4dfd6'),
    sole='#fffaf0',
    mouth='#9c3b3b',
    cup=('#6fb0c0', '#a8d0d5'),
    kind='jacket',
)


def rot(x, y, deg):
    c, s = cos(radians(deg)), sin(radians(deg))
    return (x * c - y * s, x * s + y * c)


def capsule(d, a, b, r1, r2, fill):
    """Tapered capsule between two joints, hard edged."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = hypot(dx, dy) or 1e-6
    nx, ny = -dy / length, dx / length
    d.polygon(
        [
            (a[0] + nx * r1, a[1] + ny * r1),
            (b[0] + nx * r2, b[1] + ny * r2),
            (b[0] - nx * r2, b[1] - ny * r2),
            (a[0] - nx * r1, a[1] - ny * r1),
        ],
        fill=fill,
    )
    for (x, y), r in ((a, r1), (b, r2)):
        d.ellipse((x - r, y - r, x + r, y + r), fill=fill)


def oval(d, tf, cx, cy, rx, ry, fill):
    """Rotated ellipse as a hard-edged polygon in the local frame `tf`."""
    d.polygon([tf(cx + rx * cos(radians(t)), cy + ry * sin(radians(t))) for t in range(0, 360, 12)], fill=fill)


def shift(p, q, r, k):
    """Move a point toward the light by a fraction of the limb radius."""
    return (p[0] + LIGHT[0] * r * k, p[1] + LIGHT[1] * r * k)


def along(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


class Canvas:
    """One sprite frame. Parts are drawn back to front through hard masks."""

    def __init__(self):
        self.im = Image.new('RGBA', (FRAME_W, FRAME_H), (0, 0, 0, 0))

    def part(self, mask_fn, tones_fn, outline=INK):
        mask = Image.new('L', self.im.size, 0)
        mask_fn(ImageDraw.Draw(mask))
        if outline:
            self.im.paste(outline, (0, 0), mask.filter(ImageFilter.MaxFilter(3)))
        layer = Image.new('RGBA', self.im.size, (0, 0, 0, 0))
        tones_fn(ImageDraw.Draw(layer))
        self.im.paste(layer, (0, 0), mask)


def limb(cv, a, b, r1, r2, ramp, outline=INK):
    """Three-tone shaded limb: dark side, body tone and a lit ridge."""
    def mask_fn(d):
        capsule(d, a, b, r1, r2, 255)

    def tones(d):
        capsule(d, a, b, r1, r2, ramp[0])
        capsule(d, shift(a, b, r1, 0.32), shift(b, a, r2, 0.32), r1 * 0.8, r2 * 0.8, ramp[1])
        if len(ramp) > 2:
            p, q = along(a, b, 0.22), along(a, b, 0.8)
            capsule(d, shift(p, q, r1, 0.6), shift(q, p, r2, 0.6), r1 * 0.27, r2 * 0.27, ramp[2])

    cv.part(mask_fn, tones, outline)


def joints(o, a_deg, b_deg, l1, l2):
    a, b = radians(a_deg), radians(b_deg)
    mid = (o[0] + l1 * sin(a), o[1] + l1 * cos(a))
    end = (mid[0] + l2 * sin(b), mid[1] + l2 * cos(b))
    return mid, end


def shoe(cv, ankle, deg, pal, far=False):
    def tf(x, y):
        rx, ry = rot(x, y, deg)
        return (ankle[0] + rx, ankle[1] + ry)

    def mask_fn(d):
        d.polygon([tf(-5, -2), tf(4, -3), tf(10, 1), tf(11, 5), tf(-5, 5)], fill=255)
        oval(d, tf, (-5+1)/2, (-1+5)/2, (1-(-5))/2, (5-(-1))/2, 255)

    def tones(d):
        base, shade = pal['shoes'][1], pal['shoes'][0]
        if far:
            base = shade
        d.polygon([tf(-5, -2), tf(4, -3), tf(10, 1), tf(11, 5), tf(-5, 5)], fill=base)
        oval(d, tf, (-5+1)/2, (-1+5)/2, (1-(-5))/2, (5-(-1))/2, base)
        d.polygon([tf(-5, 2), tf(-1, 2), tf(2, 5), tf(-5, 5)], fill=shade)
        d.polygon([tf(-5, 4), tf(11, 4), tf(11, 5), tf(-5, 5)], fill=pal['sole'])
        d.line([tf(2, -1), tf(6, 0)], fill=pal['sole'], width=1)
        d.line([tf(4, 1), tf(8, 2)], fill=pal['sole'], width=1)

    cv.part(mask_fn, tones)


def hand(cv, wrist, deg, pal, open_hand=False):
    def tf(x, y):
        rx, ry = rot(x, y, deg)
        return (wrist[0] + rx, wrist[1] + ry)

    def mask_fn(d):
        oval(d, tf, (-3.6+3.6)/2, (-3+4.6)/2, (3.6-(-3.6))/2, (4.6-(-3))/2, 255)
        if open_hand:
            for fx in (-2.4, 0, 2.4):
                oval(d, tf, fx, 4.7, 1.3, 2.7, 255)
            oval(d, tf, (2+5.4)/2, (-3.4+0.4)/2, (5.4-(2))/2, (0.4-(-3.4))/2, 255)

    def tones(d):
        oval(d, tf, (-3.6+3.6)/2, (-3+4.6)/2, (3.6-(-3.6))/2, (4.6-(-3))/2, pal['skin'][1])
        oval(d, tf, (-3.6+0.2)/2, (-1+4.6)/2, (0.2-(-3.6))/2, (4.6-(-1))/2, pal['skin'][0])
        oval(d, tf, (-0.6+3.4)/2, (-2.6+1.4)/2, (3.4-(-0.6))/2, (1.4-(-2.6))/2, pal['skin'][2])
        if open_hand:
            for fx in (-2.4, 0, 2.4):
                oval(d, tf, fx, 4.7, 1.3, 2.7, pal['skin'][1])
            oval(d, tf, (2+5.4)/2, (-3.4+0.4)/2, (5.4-(2))/2, (0.4-(-3.4))/2, pal['skin'][1])

    cv.part(mask_fn, tones)


def mug(cv, wrist, deg, pal):
    def tf(x, y):
        rx, ry = rot(x, y, deg)
        return (wrist[0] + rx, wrist[1] + ry)

    def mask_fn(d):
        d.polygon([tf(-1, -11), tf(9, -11), tf(8, 0), tf(0, 0)], fill=255)
        oval(d, tf, (-2.5+2.5)/2, (-6.5+-1.5)/2, (2.5-(-2.5))/2, (-1.5-(-6.5))/2, 255)

    def tones(d):
        d.polygon([tf(-1, -11), tf(9, -11), tf(8, 0), tf(0, 0)], fill=pal['cup'][1])
        d.polygon([tf(-1, -11), tf(2, -11), tf(2, 0), tf(0, 0)], fill=pal['cup'][0])
        d.polygon([tf(-1, -11), tf(9, -11), tf(9, -9.4), tf(-1, -9.4)], fill=pal['sole'])
        oval(d, tf, (-2.5+2.5)/2, (-6.5+-1.5)/2, (2.5-(-2.5))/2, (-1.5-(-6.5))/2, pal['cup'][1])
        oval(d, tf, (-1.3+1.3)/2, (-5.3+-2.7)/2, (1.3-(-1.3))/2, (-2.7-(-5.3))/2, pal['cup'][0])

    cv.part(mask_fn, tones)


def torso(cv, tf, pal, breathe=0):
    deep, shade, base, light = pal['cloth']

    def mask_fn(d):
        d.polygon([tf(-14, 5), tf(13, 5), tf(15, -8), tf(14, -24), tf(10, -33), tf(4, -36), tf(-5, -36), tf(-12, -32), tf(-16, -22), tf(-16, -6)], fill=255)
        oval(d, tf, (-15+-9)/2, (-1+5)/2, (-9-(-15))/2, (5-(-1))/2, 255)
        oval(d, tf, (8+14)/2, (-1+5)/2, (14-(8))/2, (5-(-1))/2, 255)

    def tones(d):
        d.polygon([tf(-14, 5), tf(13, 5), tf(15, -8), tf(14, -24), tf(10, -33), tf(4, -36), tf(-5, -36), tf(-12, -32), tf(-16, -22), tf(-16, -6)], fill=base)
        oval(d, tf, (-15+-9)/2, (-1+5)/2, (-9-(-15))/2, (5-(-1))/2, base)
        oval(d, tf, (8+14)/2, (-1+5)/2, (14-(8))/2, (5-(-1))/2, base)
        # Shadowed back half and the fold under the chest.
        d.polygon([tf(-14, 5), tf(-8, 5), tf(-10, -12), tf(-8.6, -30), tf(-12, -32), tf(-16, -22), tf(-16, -6)], fill=shade)
        d.polygon([tf(-14, 5), tf(-11.6, 5), tf(-13.4, -10), tf(-12.6, -28), tf(-12, -32), tf(-16, -22), tf(-16, -6)], fill=deep)
        # Lit chest.
        d.polygon([tf(7, -30), tf(13, -25), tf(14, -12), tf(11, -10), tf(9, -22)], fill=light)
        # Ribbed hem.
        d.polygon([tf(-14, 1), tf(13, 1), tf(13, 5), tf(-14, 5)], fill=shade)
        for x in range(-12, 13, 3):
            d.line([tf(x, 2), tf(x, 4)], fill=deep, width=1)
        if pal['kind'] == 'hoodie':
            # Kangaroo pocket, drawstrings and a soft fold.
            d.polygon([tf(1, -11), tf(11, -12), tf(13, -2), tf(0, -1)], fill=shade)
            d.line([tf(1, -11), tf(11, -12), tf(13, -2)], fill=deep, width=1)
            d.line([tf(3, -9), tf(9, -9.6)], fill=base, width=1)
            d.line([tf(4, -33), tf(3.4, -22 + breathe)], fill=pal['trim'], width=1)
            d.line([tf(8, -33), tf(8.6, -23 + breathe)], fill=pal['trim'], width=1)
            d.line([tf(-3, -16), tf(-1, -4)], fill=deep, width=1)
        else:
            # Jacket: zip, placket, welt pockets and a chest seam.
            d.line([tf(7, -34), tf(7.6, 1)], fill=deep, width=1)
            d.line([tf(8.4, -34), tf(9, 1)], fill=pal['trim'], width=1)
            d.line([tf(2, -9), tf(5, -3)], fill=deep, width=1)
            d.line([tf(11, -10), tf(13, -4)], fill=deep, width=1)
            d.line([tf(-3, -17), tf(-1, -5)], fill=deep, width=1)
            d.polygon([tf(10, -27), tf(13, -26), tf(13, -22), tf(10, -23)], fill=shade)

    cv.part(mask_fn, tones)


def hood(cv, tf, pal):
    """Hood or collar behind the neck."""
    shade, base = pal['cloth'][1], pal['cloth'][2]
    if pal['kind'] == 'hoodie':
        def mask_fn(d):
            d.polygon([tf(-14, -31), tf(-11.4, -37), tf(-5, -38.6), tf(1, -36), tf(-4, -31)], fill=255)

        def tones(d):
            d.polygon([tf(-14, -31), tf(-11.4, -37), tf(-5, -38.6), tf(1, -36), tf(-4, -31)], fill=shade)
            d.polygon([tf(-10.4, -35.6), tf(-5, -37), tf(-1, -35.6), tf(-5, -33.6)], fill=pal['cloth'][3])
    else:
        def mask_fn(d):
            d.polygon([tf(-13, -31), tf(-9, -39), tf(1, -40), tf(9, -37), tf(8, -31)], fill=255)

        def tones(d):
            d.polygon([tf(-13, -31), tf(-9, -39), tf(1, -40), tf(9, -37), tf(8, -31)], fill=shade)
            d.polygon([tf(-8, -37), tf(0, -38.4), tf(6, -36.4), tf(0, -34)], fill=base)

    cv.part(mask_fn, tones)


def head(cv, H, tilt, pal, eyes, mouth):
    skin_d, skin, skin_l = pal['skin']
    hair_d, hair, hair_l = pal['hair']

    def tf(x, y):
        rx, ry = rot(x, y, tilt)
        return (H[0] + rx, H[1] + ry)

    face = [(0, 0, 18, 17), (4, 3, 15, 14)]

    def mask_fn(d):
        for cx, cy, rx, ry in face:
            oval(d, tf, cx, cy, rx, ry, 255)
        oval(d, tf, -14, 3, 3.6, 5, 255)  # ear

    def tones(d):
        for cx, cy, rx, ry in face:
            oval(d, tf, cx, cy, rx, ry, skin_d)
        oval(d, tf, -14, 3, 3.6, 5, skin_d)
        for cx, cy, rx, ry in face:
            oval(d, tf, cx + 2.4, cy - 1.2, rx - 1.4, ry - 1.2, skin)
        oval(d, tf, -13.4, 2.6, 2.6, 3.8, skin)
        oval(d, tf, 12, 4, 4.6, 4.2, skin_l)
        oval(d, tf, -14.2, 3.4, 1.3, 2.4, skin_d)
        # Blush, nose and mouth.
        oval(d, tf, 4.6, 8.2, 2.8, 1.5, pal['blush'])
        oval(d, tf, 15.4, 7.6, 1.8, 1.4, pal['blush'])
        d.point(tf(17.4, 4.6), fill=skin_d)
        if mouth == 'open':
            d.polygon([tf(10, 10.4), tf(14.4, 10), tf(13.4, 13.6), tf(11, 13.8)], fill=pal['mouth'])
            d.line([tf(11, 10.6), tf(14, 10.4)], fill=INK, width=1)
        elif mouth == 'o':
            oval(d, tf, 12.4, 11.8, 1.5, 1.7, pal['mouth'])
        elif mouth == 'flat':
            d.line([tf(10.6, 11.6), tf(13.6, 11.4)], fill=pal['mouth'], width=1)
        else:
            d.line([tf(10, 10.8), tf(12, 12), tf(14.6, 10.6)], fill=pal['mouth'], width=1)

    cv.part(mask_fn, tones)

    # Eyes sit on top of the face so the expression can change per frame.
    layer = Image.new('RGBA', cv.im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for ex, w in ((7.4, 3), (15.2, 2)):
        if eyes == 'open':
            d.polygon([tf(ex - w / 2, -1.6), tf(ex + w / 2, -1.6), tf(ex + w / 2, 4.2), tf(ex - w / 2, 4.2)], fill=INK)
            d.point(tf(ex + 0.4, -0.6), fill=pal['sole'])
        elif eyes == 'half':
            d.polygon([tf(ex - w / 2, 1), tf(ex + w / 2, 1), tf(ex + w / 2, 4.2), tf(ex - w / 2, 4.2)], fill=INK)
        elif eyes == 'happy':
            d.line([tf(ex - w / 2 - 0.6, 2.6), tf(ex, 0.4), tf(ex + w / 2 + 0.6, 2.6)], fill=INK, width=1)
        else:
            d.line([tf(ex - w / 2 - 0.6, 2.2), tf(ex, 3.4), tf(ex + w / 2 + 0.6, 2.2)], fill=INK, width=1)
    cv.im.alpha_composite(layer)

    # Hair cap with a jagged fringe, sideburn, nape and one lifted tuft.
    long_hair = pal['kind'] == 'jacket'
    fringe = [(20, -6), (17.6, -2), (14.6, -7), (11.4, -1.6), (7.4, -7), (3, -2.6), (-1.4, -8), (-5.4, -2), (-9, 0.6), (-10, 7), (-13, 4), (-15, 10), (-19, 9), (-21.4, 2)]
    cap = [(-22, -8), (-17.6, -17), (-9, -22.4), (1, -24), (11.6, -21.6), (18.6, -15), (21.4, -8)] + fringe
    if long_hair:
        cap = [(-22, -8), (-17.6, -17), (-9, -22.4), (1, -24), (11.6, -21.6), (18.6, -15), (21.4, -8), (20, -5), (18, -1.4), (14.8, -6.4), (11.6, -1), (7.6, -6.4), (3.4, -2), (-1, -7.4), (-5, -1.6), (-8.4, 1), (-9, 8), (-12, 6), (-14, 13), (-19, 12), (-22, 4)]

    def hair_mask(d):
        d.polygon([tf(*p) for p in cap], fill=255)
        d.polygon([tf(-3, -23), tf(1, -28), tf(5.4, -23.4)], fill=255)
        if long_hair:
            d.polygon([tf(-22, 2), tf(-13, 8), tf(-10, 22), tf(-14, 30), tf(-22, 27), tf(-25, 15)], fill=255)

    def hair_tones(d):
        d.polygon([tf(*p) for p in cap], fill=hair)
        d.polygon([tf(-3, -23), tf(1, -28), tf(5.4, -23.4)], fill=hair)
        if long_hair:
            d.polygon([tf(-22, 2), tf(-13, 8), tf(-10, 22), tf(-14, 30), tf(-22, 27), tf(-25, 15)], fill=hair)
        # Dark underside along the back and the fringe tips.
        d.polygon([tf(-22, -8), tf(-17.6, -17), tf(-13, -12), tf(-16, -2), tf(-13, 4), tf(-15, 10), tf(-19, 9), tf(-21.4, 2)], fill=hair_d)
        for a, b in (((20, -6), (17.6, -2)), ((14.6, -7), (11.4, -1.6)), ((7.4, -7), (3, -2.6)), ((-1.4, -8), (-5.4, -2)), ((-9, 0.6), (-10, 7))):
            d.line([tf(a[0] - 2.4, a[1] - 1), tf(*b)], fill=hair_d, width=1)
        if long_hair:
            d.polygon([tf(-22, 2), tf(-19, 6), tf(-17, 22), tf(-22, 27), tf(-25, 15)], fill=hair_d)
            d.line([tf(-17, 10), tf(-15.6, 26)], fill=hair_d, width=1)
        # Lit band over the crown.
        d.polygon([tf(-8, -20.6), tf(1, -22.4), tf(10.6, -20), tf(16, -15.4), tf(13, -13.4), tf(7, -17.6), tf(0, -19), tf(-7, -17.6)], fill=hair_l)
        d.line([tf(-12, -12), tf(-6, -16.4)], fill=hair_l, width=1)
        d.line([tf(-4, -9.6), tf(2, -13.6)], fill=hair_d, width=1)
        d.line([tf(8, -10.6), tf(12, -13.6)], fill=hair_d, width=1)

    cv.part(hair_mask, hair_tones)


def neck(cv, a, b, pal):
    limb(cv, a, b, 3.4, 3.8, (pal['skin'][0], pal['skin'][1]), outline=pal['skin'][0])


def draw_person(pal, pose):
    """Render one 96x128 frame for a pose dictionary."""
    cv = Canvas()
    P = pose['p']
    lean = pose.get('lean', 0)
    ts = pose.get('stretch', 1.0)
    TL = 30

    def tf(x, y):
        rx, ry = rot(x, y * ts, lean)
        return (P[0] + rx, P[1] + ry)

    N = tf(0, -TL)
    hx, hy, tilt = pose.get('head', (2, -20, 0))
    hrx, hry = rot(hx, hy, lean * 0.6)
    H = (N[0] + hrx, N[1] + hry)
    S_near, S_far = tf(-6, -TL + 6), tf(7, -TL + 6)
    H_near, H_far = (P[0] - 4, P[1] + 1), (P[0] + 5, P[1])  # hips stay level while the torso leans
    thigh, shin = pose.get('leg_len', (17, 17))
    upper, fore = 16, 15
    eyes, mouth = pose.get('eyes', 'open'), pose.get('mouth', 'smile')
    breathe = pose.get('breathe', 0)

    def arm(shoulder, angles, far):
        elbow, wrist = joints(shoulder, angles[0], angles[0] + angles[1], upper, fore)
        ramp = (pal['cloth'][0], pal['cloth'][1], pal['cloth'][2]) if far else pal['cloth'][1:]
        limb(cv, shoulder, elbow, 5.2, 4.6, ramp)
        limb(cv, elbow, wrist, 4.4, 3.8, ramp)
        # Cuff.
        cuff = along(elbow, wrist, 0.86)
        limb(cv, cuff, wrist, 4.2, 4.2, (pal['cloth'][0], pal['cloth'][1]), outline=pal['cloth'][0])
        if pose.get('prop') == 'cup' and not far:
            mug(cv, wrist, pose.get('cup_deg', 0), pal)
        hand(cv, wrist, angles[0] + angles[1], pal, open_hand=pose.get('open', False))
        return wrist

    def leg(hip, angles, far):
        knee, ankle = joints(hip, angles[0], angles[0] - angles[1], thigh, shin)
        ramp = (pal['pants'][0], pal['pants'][1]) if far else pal['pants']
        limb(cv, hip, knee, 6, 5, ramp)
        limb(cv, knee, ankle, 4.8, 4.2, ramp)
        if not far:
            d = ImageDraw.Draw(cv.im)
            d.line([along(hip, knee, 0.25), along(knee, ankle, 0.8)], fill=pal['pants'][2], width=1)
        shoe(cv, ankle, pose.get('foot', 0) if not far else pose.get('far_foot', 0), pal, far)

    far_wrist = arm(S_far, pose['fa'], True)
    leg(H_far, pose['fl'], True)
    leg(H_near, pose['nl'], False)
    if pal['kind'] == 'jacket':
        # Long hair falls behind the shoulders.
        def back_mask(d):
            d.polygon([(H[0] - 21, H[1] + 2), (H[0] - 9, H[1] + 8), (H[0] - 8, H[1] + 24), (H[0] - 20, H[1] + 26), (H[0] - 24, H[1] + 14)], fill=255)

        def back_tones(d):
            d.polygon([(H[0] - 21, H[1] + 2), (H[0] - 9, H[1] + 8), (H[0] - 8, H[1] + 24), (H[0] - 20, H[1] + 26), (H[0] - 24, H[1] + 14)], fill=pal['hair'][1])
            d.polygon([(H[0] - 21, H[1] + 2), (H[0] - 17, H[1] + 6), (H[0] - 16, H[1] + 24), (H[0] - 20, H[1] + 26), (H[0] - 24, H[1] + 14)], fill=pal['hair'][0])

        cv.part(back_mask, back_tones)
    hood(cv, tf, pal)
    torso(cv, tf, pal, breathe)
    neck(cv, tf(0, -TL + 1), (H[0] - 1, H[1] + 9), pal)
    head(cv, H, tilt + lean * 0.4, pal, eyes, mouth)
    near_wrist = arm(S_near, pose['na'], False)
    return cv.im


def poses():
    """44 poses: 11 actions x 4 frames. Angles are degrees from straight down."""
    out = []

    def add(action, frames):
        out.append((action, frames))

    # 0 idle: breathing, relaxed arms, one blink at the end of the loop.
    add('idle', [
        dict(p=(45, 83), lean=1, na=(6, 8), fa=(-8, 10), nl=(3, 0), fl=(-4, 0), head=(2, -20, 0)),
        dict(p=(45, 83), lean=1, na=(8, 10), fa=(-6, 12), nl=(3, 0), fl=(-4, 0), head=(2, -19, 1), breathe=1),
        dict(p=(45, 83), lean=2, na=(7, 9), fa=(-7, 11), nl=(3, 0), fl=(-4, 0), head=(2, -19, 1), breathe=1),
        dict(p=(45, 83), lean=1, na=(5, 8), fa=(-8, 10), nl=(3, 0), fl=(-4, 0), head=(2, -20, 0), eyes='half'),
    ])
    # 1 walk: contact, passing, contact (other leg), passing.
    add('walk', [
        dict(p=(45, 87), lean=5, na=(-26, 14), fa=(28, 22), nl=(30, 6), fl=(-26, 20), foot=-6, far_foot=-22, head=(3, -20, 0)),
        dict(p=(45, 83), lean=4, na=(-6, 12), fa=(8, 16), nl=(4, 2), fl=(10, 58), foot=0, far_foot=-34, head=(3, -20, 0)),
        dict(p=(45, 87), lean=5, na=(28, 22), fa=(-26, 14), nl=(-26, 20), fl=(30, 6), foot=-22, far_foot=-6, head=(3, -20, 0)),
        dict(p=(45, 83), lean=4, na=(8, 16), fa=(-6, 12), nl=(10, 58), fl=(4, 2), foot=-34, far_foot=0, head=(3, -20, 0)),
    ])
    # 2 sit: upright on the chair, hands resting on the lap, one foot swinging.
    seat = dict(leg_len=(24, 24), foot=0)
    add('sit', [
        dict(p=(43, 86), lean=1, na=(20, 60), fa=(27, 55), nl=(78, 74), fl=(70, 76), head=(3, -20, 0), **seat),
        dict(p=(43, 86), lean=2, na=(21, 61), fa=(28, 56), nl=(78, 74), fl=(76, 70), head=(3, -19, 1), breathe=1, **seat),
        dict(p=(43, 86), lean=2, na=(21, 61), fa=(28, 56), nl=(78, 74), fl=(70, 76), head=(3, -19, 1), breathe=1, **seat),
        dict(p=(43, 86), lean=1, na=(20, 60), fa=(27, 55), nl=(78, 74), fl=(64, 82), head=(3, -20, 0), eyes='half', **seat),
    ])
    # 3 work: leaning in to type on the laptop, hands alternating on the keys.
    add('work', [
        dict(p=(43, 86), lean=12, na=(62, 24), fa=(72, 14), nl=(78, 74), fl=(70, 76), head=(6, -19, 8), **seat),
        dict(p=(43, 86), lean=12, na=(66, 20), fa=(69, 17), nl=(78, 74), fl=(70, 76), head=(6, -19, 9), breathe=1, **seat),
        dict(p=(43, 86), lean=13, na=(60, 27), fa=(74, 12), nl=(78, 74), fl=(70, 76), head=(6, -18, 9), breathe=1, **seat),
        dict(p=(43, 86), lean=12, na=(67, 18), fa=(70, 16), nl=(78, 74), fl=(70, 76), head=(6, -19, 8), eyes='half', **seat),
    ])
    # 4 rest: leaning back on the sofa with knees up, eyes closed.
    sofa = dict(leg_len=(22, 22), foot=-14)
    add('rest', [
        dict(p=(39, 87), lean=-13, na=(58, 14), fa=(64, 10), nl=(112, 138), fl=(104, 134), head=(0, -19, -8), eyes='closed', **sofa),
        dict(p=(39, 87), lean=-12, na=(59, 15), fa=(65, 11), nl=(112, 138), fl=(104, 134), head=(0, -18, -7), eyes='closed', breathe=1, **sofa),
        dict(p=(39, 87), lean=-12, na=(59, 15), fa=(65, 11), nl=(112, 138), fl=(104, 134), head=(0, -18, -7), eyes='closed', breathe=1, **sofa),
        dict(p=(39, 87), lean=-13, na=(58, 14), fa=(64, 10), nl=(112, 138), fl=(104, 134), head=(0, -19, -8), eyes='closed', **sofa),
    ])
    # 5 sleep: slumped forward with the head drooping onto the knees.
    add('sleep', [
        dict(p=(38, 87), lean=20, na=(40, 30), fa=(48, 26), nl=(110, 136), fl=(102, 132), head=(8, -13, 30), eyes='closed', mouth='o', **sofa),
        dict(p=(38, 87), lean=21, na=(41, 31), fa=(49, 27), nl=(110, 136), fl=(102, 132), head=(8, -13, 32), eyes='closed', mouth='o', breathe=1, **sofa),
        dict(p=(38, 87), lean=22, na=(41, 31), fa=(49, 27), nl=(110, 136), fl=(102, 132), head=(8, -13, 33), eyes='closed', mouth='o', breathe=1, **sofa),
        dict(p=(38, 87), lean=20, na=(40, 30), fa=(48, 26), nl=(110, 136), fl=(102, 132), head=(8, -13, 30), eyes='closed', mouth='o', **sofa),
    ])
    # 6 drink: raising the mug and tilting it back.
    add('drink', [
        dict(p=(45, 83), lean=0, na=(62, 118), fa=(-8, 10), nl=(3, 0), fl=(-4, 0), head=(2, -20, -2), prop='cup', cup_deg=-8, eyes='half'),
        dict(p=(45, 83), lean=-2, na=(66, 124), fa=(-8, 10), nl=(3, 0), fl=(-4, 0), head=(2, -20, -7), prop='cup', cup_deg=-26, eyes='closed'),
        dict(p=(45, 83), lean=-3, na=(68, 127), fa=(-8, 10), nl=(3, 0), fl=(-4, 0), head=(2, -20, -9), prop='cup', cup_deg=-34, eyes='closed'),
        dict(p=(45, 83), lean=-1, na=(64, 120), fa=(-8, 10), nl=(3, 0), fl=(-4, 0), head=(2, -20, -4), prop='cup', cup_deg=-14, eyes='half'),
    ])
    # 7 wave: near arm thrown up and out, forearm swinging, happy face.
    add('wave', [
        dict(p=(45, 83), lean=0, na=(222, -14), fa=(-8, 10), nl=(3, 0), fl=(-4, 0), head=(2, -20, 4), open=True, eyes='happy', mouth='open'),
        dict(p=(45, 83), lean=1, na=(228, -32), fa=(-8, 10), nl=(3, 0), fl=(-4, 0), head=(2, -19, 5), open=True, eyes='happy', mouth='open', breathe=1),
        dict(p=(45, 83), lean=1, na=(232, -50), fa=(-8, 10), nl=(3, 0), fl=(-4, 0), head=(2, -19, 5), open=True, eyes='happy', mouth='open', breathe=1),
        dict(p=(45, 83), lean=0, na=(225, -24), fa=(-8, 10), nl=(3, 0), fl=(-4, 0), head=(2, -20, 4), open=True, eyes='happy', mouth='open'),
    ])
    # 8 yay: a small jump with both arms thrown up.
    add('yay', [
        dict(p=(45, 88), lean=3, na=(196, -22), fa=(150, -14), nl=(34, 64), fl=(-20, 50), foot=0, far_foot=0, head=(2, -19, 3), open=True, eyes='happy', mouth='open'),
        dict(p=(45, 83), lean=-2, na=(212, -10), fa=(142, -6), nl=(10, 8), fl=(-14, 30), foot=-20, far_foot=-24, head=(2, -20, -4), open=True, eyes='happy', mouth='open'),
        dict(p=(45, 82), lean=-3, na=(215, -6), fa=(140, -4), nl=(6, 4), fl=(-16, 34), foot=-22, far_foot=-26, head=(2, -20, -5), open=True, eyes='happy', mouth='open'),
        dict(p=(45, 87), lean=2, na=(200, -18), fa=(148, -12), nl=(30, 56), fl=(-18, 44), foot=0, far_foot=0, head=(2, -19, 2), open=True, eyes='happy', mouth='open'),
    ])
    # 9 stretch: straight arms in a wide Y, back arched, yawning.
    add('stretch', [
        dict(p=(45, 83), lean=-3, na=(196, -8), fa=(160, 6), nl=(3, 0), fl=(-4, 0), head=(1, -20, -4), open=True, eyes='half', mouth='flat'),
        dict(p=(45, 83), lean=-9, stretch=1.05, na=(210, -4), fa=(152, 4), nl=(3, 0), fl=(-4, 0), head=(0, -20, -10), open=True, eyes='closed', mouth='open'),
        dict(p=(45, 83), lean=-11, stretch=1.07, na=(214, -2), fa=(149, 2), nl=(3, 0), fl=(-4, 0), head=(-1, -20, -12), open=True, eyes='closed', mouth='open'),
        dict(p=(45, 83), lean=-4, na=(199, -7), fa=(158, 5), nl=(3, 0), fl=(-4, 0), head=(1, -20, -5), open=True, eyes='half', mouth='flat'),
    ])
    # 10 cat: crouching low, reaching down and forward to pat.
    add('cat', [
        dict(p=(42, 90), lean=28, na=(46, 26), fa=(38, 44), nl=(40, 70), fl=(-14, 30), head=(3, -19, 14), open=True, eyes='happy', mouth='smile'),
        dict(p=(42, 90), lean=29, na=(50, 20), fa=(38, 44), nl=(40, 70), fl=(-14, 30), head=(3, -19, 15), open=True, eyes='happy', mouth='smile', breathe=1),
        dict(p=(42, 90), lean=30, na=(44, 30), fa=(38, 44), nl=(40, 70), fl=(-14, 30), head=(3, -18, 16), open=True, eyes='happy', mouth='smile', breathe=1),
        dict(p=(42, 90), lean=28, na=(48, 22), fa=(38, 44), nl=(40, 70), fl=(-14, 30), head=(3, -19, 14), open=True, eyes='happy', mouth='smile'),
    ])
    return out


# ---------------------------------------------------------------------------
# A2 rooms: 960x540, same composition and hotspots as the A1 480x270 rooms.
# Coordinates below are A2 pixels (twice the A1 grid).
# ---------------------------------------------------------------------------
BAYER = ((0, 8, 2, 10), (12, 4, 14, 6), (3, 11, 1, 9), (15, 7, 13, 5))


def rgb(value):
    return ImageColor.getrgb(value)


def mix(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def pick(x, y, t):
    """Ordered dither: True when the lighter of two tones is used."""
    return (BAYER[y & 3][x & 3] + 0.5) / 16 < t


class Painter:
    def __init__(self, transparent=False):
        self.im = Image.new('RGBA' if transparent else 'RGB', (ROOM_W, ROOM_H), (0, 0, 0, 0) if transparent else (0, 0, 0))
        self.d = ImageDraw.Draw(self.im)

    def rect(self, x0, y0, x1, y1, fill):
        self.d.rectangle((x0, y0, x1, y1), fill=fill)

    def line(self, points, fill, width=1):
        self.d.line(points, fill=fill, width=width)

    def poly(self, points, fill):
        self.d.polygon(points, fill=fill)

    def oval(self, x0, y0, x1, y1, fill):
        self.d.ellipse((x0, y0, x1, y1), fill=fill)

    def box(self, x0, y0, x1, y1, fill, hi=None, lo=None, outline=None):
        """A flat panel with an optional lit top edge, shaded bottom edge and outline."""
        if outline:
            self.rect(x0 - 1, y0 - 1, x1 + 1, y1 + 1, outline)
        self.rect(x0, y0, x1, y1, fill)
        if hi:
            self.rect(x0, y0, x1, y0 + 1, hi)
        if lo:
            self.rect(x0, y1 - 1, x1, y1, lo)
            self.rect(x1 - 1, y0, x1, y1, lo)

    def tint(self, x0, y0, x1, y1, color, amount, keep=None):
        """Dithered light or shadow over what is already painted."""
        color = rgb(color)
        px = self.im.load()
        for y in range(max(0, y0), min(ROOM_H, y1 + 1)):
            for x in range(max(0, x0), min(ROOM_W, x1 + 1)):
                if keep and not keep(x, y):
                    continue
                if pick(x, y, amount):
                    px[x, y] = mix(px[x, y], color, 0.5)

    def dither_gradient(self, x0, y0, x1, y1, stops, bands=12):
        """Vertical gradient quantised into bands with dithered transitions."""
        px = self.im.load()
        for y in range(y0, y1 + 1):
            t = (y - y0) / max(1, y1 - y0)
            pos = t * bands
            low = min(bands - 1, int(pos))
            frac = pos - low

            def at(index):
                u = index / bands
                for (a, ca), (b, cb) in zip(stops, stops[1:]):
                    if u <= b:
                        return mix(rgb(ca), rgb(cb), 0 if b == a else (u - a) / (b - a))
                return rgb(stops[-1][1])

            c0, c1 = at(low), at(low + 1)
            for x in range(x0, x1 + 1):
                px[x, y] = c1 if pick(x, y, frac) else c0


def room_palette(moon):
    if moon:
        return dict(
            wall=('#8f9cab', '#a3aebb', '#b7c0ca'), motif='#98a3b0', glow='#d5dbe6',
            base=('#39303d', '#4d3f4d', '#665362'), base_hi='#7d6876',
            floor=('#58434e', '#6b5259', '#7f646b'), seam='#46353f', grain='#8a6f76',
            frame=('#3a2a31', '#55404a', '#74605f'), sill=('#8d8791', '#b3b5b1', '#d2d5d1'),
            sky=((0.0, '#121838'), (0.4, '#1d2858'), (0.75, '#30417a'), (1.0, '#4c5f98')),
            orb=('#f6f3dc', '#dcd9c2'), orb_glow='#aeb9e6', orb_kind='moon',
            far='#3c4a80', near='#262f5c', near_hi='#34407a', lit='#f2d58c', dim='#55628f',
            cloud='#4a5a94', glass='#9fb0e0',
            sofa=('#22393a', '#34524e', '#47665b', '#5b7c6b'), pillow=('#8c5340', '#b27052', '#c98a66'),
            blanket=('#b9b3a6', '#d6d1c2', '#ece8dc'), blanket_line='#a59f93',
            desk=('#5e3d33', '#96623f', '#c08a55', '#e0b06e'), desk_hi='#f0c98a',
            chair=('#2b403e', '#3f5a55', '#56726a'), rug=('#a8877a', '#c2a08c'), rug_a='#667c78', rug_b='#b2665a',
            plant=('#2f5a3e', '#46794c', '#6f9a57'), pot=('#8a5238', '#b97551', '#d99a6c'), soil='#4a3228',
            shelf=('#4a3833', '#654b40', '#85654f'), book=('#7a4a44', '#5f7a74', '#b08e60', '#5a6278'),
            lamp=('#b98a3e', '#f5ce80', '#fff0b8'), lamp_glow='#ffd98a', light='#cfd8ff', light_amount=0.42,
            cat=('#a85f2e', '#d08a45', '#edb06a'), cat_dark='#7c4424', cat_cream='#fff0d6',
            outline='#221c28',
        )
    return dict(
        wall=('#a8786a', '#bb8b79', '#cc9d88'), motif='#b3836f', glow='#ffd9a8',
        base=('#5a3324', '#7c4935', '#96604a'), base_hi='#b07a5c',
        floor=('#8f543a', '#aa6743', '#c17f52'), seam='#6f4130', grain='#d39a66',
        frame=('#4a302c', '#6c4941', '#8f675a'), sill=('#b07c5c', '#d3a17a', '#ecc09a'),
        sky=((0.0, '#4a3f7a'), (0.35, '#8a4f8f'), (0.6, '#d96f7c'), (0.8, '#f59a62'), (1.0, '#ffd27f')),
        orb=('#fff6cf', '#ffe08a'), orb_glow='#fff0b0', orb_kind='sun',
        far='#c98a94', near='#8f5a7c', near_hi='#a8708a', lit='#ffe2a0', dim='#b67f96',
        cloud='#f7a98a', glass='#ffd9b0',
        sofa=('#273e3d', '#314f4c', '#446959', '#577468'), pillow=('#87513f', '#b27052', '#cf8a62'),
        blanket=('#b6a087', '#dac5a1', '#efe0c2'), blanket_line='#a8947a',
        desk=('#714b37', '#a57046', '#d19a60', '#e8b97a'), desk_hi='#f6d29a',
        chair=('#2e4240', '#415b55', '#587065'), rug=('#b08a6c', '#c09b7d'), rug_a='#71877d', rug_b='#c7745e',
        plant=('#3f6a45', '#55734b', '#8fa45b'), pot=('#8f5539', '#b97551', '#dc9c6e'), soil='#4a3228',
        shelf=('#523a31', '#654b40', '#86654f'), book=('#8f574a', '#718b83', '#c29e6c', '#6a7283'),
        lamp=('#b98a3e', '#f5ce80', '#fff0b8'), lamp_glow='#ffe2a0', light='#ffd9a0', light_amount=0.5,
        cat=('#b0642c', '#d98f45', '#f2b56c'), cat_dark='#844822', cat_cream='#fff0d6',
        outline='#2f2630',
    )


def paint_sky(p, pal, moon):
    x0, y0, x1, y1 = 262, 50, 700, 306
    p.dither_gradient(x0, y0, x1, y1, pal['sky'])
    px = p.im.load()
    # Streaky clouds.
    for cx, cy, w, h in ((330, 96, 120, 9), (470, 78, 90, 7), (640, 110, 110, 8), (400, 150, 150, 8), (560, 176, 120, 6)):
        for y in range(cy, cy + h):
            span = w * (1 - abs((y - cy) / h - 0.5) * 1.3)
            for x in range(int(cx - span / 2), int(cx + span / 2)):
                if pick(x, y, 0.55):
                    px[x, y] = mix(px[x, y], rgb(pal['cloud']), 0.55)
    # Sun or moon with a dithered halo.
    ox, oy = 591, 143
    glow = rgb(pal['orb_glow'])
    for y in range(oy - 40, oy + 41):
        for x in range(ox - 40, ox + 41):
            r = ((x - ox) ** 2 + (y - oy) ** 2) ** 0.5
            if r < 40 and pick(x, y, 1 - r / 40):
                px[x, y] = mix(px[x, y], glow, 0.45)
    if pal['orb_kind'] == 'moon':
        p.oval(ox - 16, oy - 16, ox + 16, oy + 16, pal['orb'][0])
        p.oval(ox + 4, oy - 15, ox + 18, oy + 6, pal['sky'][1][1])
        p.rect(ox - 15, oy + 6, ox + 16, oy + 7, pal['orb'][1])
        for cx, cy, r in ((ox - 6, oy - 5, 3), (ox + 3, oy + 4, 2), (ox - 2, oy + 9, 1)):
            p.oval(cx - r, cy - r, cx + r, cy + r, pal['orb'][1])
        for sx, sy in ((300, 70), (352, 120), (410, 62), (508, 96), (668, 66), (690, 150), (452, 132), (300, 176), (640, 200)):
            p.px_add = None
            px[sx, sy] = rgb('#f6f3dc')
            if (sx + sy) % 3 == 0:
                px[sx + 1, sy] = rgb('#c9d2f2')
    else:
        p.oval(ox - 18, oy - 18, ox + 18, oy + 18, pal['orb'][1])
        p.oval(ox - 15, oy - 15, ox + 15, oy + 15, pal['orb'][0])
    # Far skyline, then the near row with lit windows.
    for i in range(15):
        bx = 258 + i * 31
        top = 214 + (i * 23 % 37) * 2
        p.rect(bx, top, bx + 27, 306, pal['far'])
        p.rect(bx, top, bx + 27, top + 1, mix(rgb(pal['far']), (255, 255, 255), 0.25))
    for i in range(18):
        bx = 262 + i * 26
        top = 192 + (i * 19 % 31) * 2
        w = 22
        p.rect(bx, top, bx + w - 1, 306, pal['near'])
        p.rect(bx, top, bx + w - 1, top + 2, pal['near_hi'])
        p.rect(bx + w - 2, top, bx + w - 1, 306, mix(rgb(pal['near']), (0, 0, 0), 0.25))
        if i % 4 == 1:
            p.rect(bx + 9, top - 8, bx + 10, top, pal['near'])
        if i % 5 == 2:
            p.rect(bx + 4, top - 5, bx + 12, top, pal['near_hi'])
        for wy in range(top + 8, 300, 12):
            for wx in range(bx + 3, bx + w - 5, 7):
                lit = (i * 7 + wy * 3 + wx * 5) % 4 != 0 if moon else (i * 7 + wy * 3 + wx * 5) % 3 == 0
                p.rect(wx, wy, wx + 3, wy + 5, pal['lit'] if lit else pal['dim'])
    # Glass sheen.
    for k in range(150):
        x, y = 300 + k, 60 + k
        if x < 470 and pick(x, y, 0.5):
            px[x, y] = mix(px[x, y], rgb(pal['glass']), 0.5)
        x2, y2 = 322 + k, 60 + k
        if x2 < 470 and pick(x2, y2, 0.3):
            px[x2, y2] = mix(px[x2, y2], rgb(pal['glass']), 0.5)


def paint_window(p, pal):
    f_d, f_m, f_l = pal['frame']
    p.rect(250, 28, 712, 324, pal['outline'])
    p.rect(252, 30, 710, 322, f_d)
    p.rect(256, 34, 706, 318, f_m)
    p.rect(256, 34, 706, 36, f_l)
    paint_sky(p, pal, pal['orb_kind'] == 'moon')
    # Mullions and the inner frame.
    for x in (260, 476, 692):
        p.rect(x, 50, x + 8, 308, f_d)
        p.rect(x + 2, 50, x + 6, 308, f_m)
        p.rect(x + 2, 50, x + 3, 308, f_l)
    p.rect(262, 48, 700, 50, f_d)
    p.rect(262, 306, 700, 309, f_d)
    # Valance.
    p.rect(248, 26, 714, 54, pal['outline'])
    p.rect(250, 28, 712, 52, f_m)
    p.rect(250, 28, 712, 30, f_l)
    p.rect(250, 34, 712, 35, f_l)
    p.rect(250, 48, 712, 52, f_d)
    # Sill with a shadow underneath.
    p.tint(250, 328, 712, 336, pal['wall'][0], 0.6)
    p.rect(242, 310, 720, 328, pal['outline'])
    p.rect(244, 312, 718, 326, pal['sill'][1])
    p.rect(244, 312, 718, 316, pal['sill'][2])
    p.rect(244, 322, 718, 326, pal['sill'][0])


def paint_books(p, pal):
    for shelf_y in (96, 182):
        p.tint(18, shelf_y + 9, 200, shelf_y + 14, pal['wall'][0], 0.6)
        p.box(16, shelf_y, 202, shelf_y + 7, pal['shelf'][1], hi=pal['shelf'][2], lo=pal['shelf'][0], outline=pal['outline'])
        for i in range(10):
            x = 22 + i * 18
            h = 32 + (i * 7 + shelf_y) % 13 * 2
            top = shelf_y - h
            color = pal['book'][(i + shelf_y) % 4]
            dark = mix(rgb(color), (0, 0, 0), 0.35)
            light = mix(rgb(color), (255, 255, 255), 0.3)
            p.rect(x - 1, top - 1, x + 13, shelf_y - 1, pal['outline'])
            p.rect(x, top, x + 12, shelf_y - 2, color)
            p.rect(x, top, x + 1, shelf_y - 2, light)
            p.rect(x + 10, top, x + 12, shelf_y - 2, dark)
            p.rect(x + 2, top + 5, x + 9, top + 7, pal['blanket'][2])
            p.rect(x + 2, shelf_y - 9, x + 9, shelf_y - 8, dark)


def paint_wall_decor(p, pal):
    o = pal['outline']
    # Framed print.
    p.rect(744, 48, 806, 114, o)
    p.rect(746, 50, 804, 112, pal['shelf'][1])
    p.rect(746, 50, 804, 51, pal['shelf'][2])
    p.rect(752, 56, 798, 106, pal['blanket'][1])
    p.rect(756, 60, 794, 102, '#797b98' if pal['orb_kind'] == 'sun' else '#3c4a80')
    p.oval(770, 66, 782, 78, pal['orb'][0])
    p.poly([(756, 90), (770, 80), (782, 88), (794, 82), (794, 102), (756, 102)], pal['rug_a'])
    p.rect(756, 96, 794, 102, mix(rgb(pal['rug_a']), (0, 0, 0), 0.3))
    # Shelf with a plant and a jar lamp.
    p.tint(778, 143, 946, 150, pal['wall'][0], 0.6)
    p.box(776, 134, 948, 141, pal['shelf'][1], hi=pal['shelf'][2], lo=pal['shelf'][0], outline=o)
    plant(p, pal, 852, 114, 1.0)
    p.rect(902, 82, 930, 134, o)
    p.rect(904, 90, 926, 132, pal['lamp'][1])
    p.rect(904, 90, 909, 132, pal['lamp'][2])
    p.rect(918, 90, 926, 132, pal['lamp'][0])
    p.rect(902, 84, 928, 91, pal['shelf'][0])
    p.rect(904, 84, 926, 85, pal['shelf'][2])


def plant(p, pal, x, y, scale=1.0, leaves=True):
    """Potted plant whose pot base centre is (x, y)."""
    o = pal['outline']
    s = scale
    p.rect(int(x - 11 * s) - 1, int(y - 21 * s) - 1, int(x + 11 * s) + 1, int(y) + 1, o)
    p.rect(int(x - 11 * s), int(y - 21 * s), int(x + 11 * s), int(y), pal['pot'][1])
    p.rect(int(x - 11 * s), int(y - 21 * s), int(x - 7 * s), int(y), pal['pot'][2])
    p.rect(int(x + 6 * s), int(y - 21 * s), int(x + 11 * s), int(y), pal['pot'][0])
    p.rect(int(x - 13 * s) - 1, int(y - 25 * s) - 1, int(x + 13 * s) + 1, int(y - 19 * s) + 1, o)
    p.rect(int(x - 13 * s), int(y - 25 * s), int(x + 13 * s), int(y - 19 * s), pal['pot'][2])
    p.rect(int(x - 13 * s), int(y - 21 * s), int(x + 13 * s), int(y - 19 * s), pal['pot'][1])
    p.rect(int(x - 10 * s), int(y - 25 * s), int(x + 10 * s), int(y - 23 * s), pal['soil'])
    if not leaves:
        return
    for dx, dy, w, h, tone in ((-12, -38, 12, 16, 0), (0, -46, 12, 22, 1), (11, -38, 12, 16, 0), (-6, -32, 10, 10, 1), (7, -31, 10, 10, 2)):
        x0, y0 = int(x + (dx - w / 2) * s), int(y + (dy - h / 2) * s)
        x1, y1 = int(x + (dx + w / 2) * s), int(y + (dy + h / 2) * s)
        p.oval(x0 - 1, y0 - 1, x1 + 1, y1 + 1, o)
        p.oval(x0, y0, x1, y1, pal['plant'][tone])
        p.line([(int(x + dx * s * 0.4), y1 - 2), (int(x + dx * s), y0 + 2)], pal['plant'][2], 1)
        p.oval(x0 + 1, y0 + 1, x0 + max(2, (x1 - x0) // 2), y0 + max(2, (y1 - y0) // 2), pal['plant'][2])


def paint_floor(p, pal):
    p.rect(0, 362, 959, 375, pal['base'][1])
    p.rect(0, 362, 959, 364, pal['base_hi'])
    p.rect(0, 372, 959, 375, pal['base'][0])
    for x in range(0, 960, 48):
        p.rect(x, 366, x + 1, 371, pal['base'][0])
    p.rect(0, 376, 959, 539, pal['floor'][1])
    px = p.im.load()
    rows = list(range(376, 540, 30))
    for r, y in enumerate(rows):
        y1 = min(539, y + 29)
        for k in range(-1, 9):
            x = k * 144 + (r % 2) * 72
            tone = (r * 5 + k * 3) % 4
            if tone == 0:
                for yy in range(y, y1 + 1):
                    for xx in range(max(0, x), min(960, x + 143)):
                        px[xx, yy] = rgb(pal['floor'][0])
            elif tone == 2:
                for yy in range(y, y1 + 1):
                    for xx in range(max(0, x), min(960, x + 143)):
                        px[xx, yy] = rgb(pal['floor'][2])
            if 0 <= x < 960:
                p.rect(x, y, x + 1, y1, pal['seam'])
            # Grain.
            for g in range(3):
                gx = x + 20 + ((r * 31 + k * 17 + g * 41) % 100)
                gy = y + 6 + ((r * 7 + k * 13 + g * 11) % 20)
                if 0 <= gx < 940:
                    p.rect(gx, gy, gx + 14 + (g * 5) % 9, gy, pal['grain'])
        p.rect(0, y1, 959, y1, pal['seam'])
        p.rect(0, y, 959, y, mix(rgb(pal['floor'][2]), (255, 255, 255), 0.15))


def paint_rug(p, pal):
    o = pal['outline']
    for x in range(500, 936, 6):
        p.rect(x, 452, x + 2, 454, pal['rug'][0])
        p.rect(x, 508, x + 2, 510, pal['rug'][0])
    p.rect(503, 447, 933, 515, o)
    p.rect(504, 448, 932, 514, pal['rug'][1])
    p.rect(504, 448, 932, 450, pal['rug'][0])
    p.rect(504, 510, 932, 514, pal['rug'][0])
    for i, x in enumerate(range(516, 920, 26)):
        p.rect(x, 455, x + 9, 507, pal['rug_a'] if i % 2 == 0 else pal['rug_b'])
        p.rect(x, 455, x + 1, 507, mix(rgb(pal['rug_a'] if i % 2 == 0 else pal['rug_b']), (255, 255, 255), 0.25))
    p.rect(510, 453, 926, 454, pal['rug'][0])
    p.rect(510, 508, 926, 509, pal['rug'][0])


def paint_sofa(p, pal):
    o = pal['outline']
    d, m, l, h = pal['sofa']
    for x in (694, 906):
        p.rect(x - 1, 422, x + 11, 465, o)
        p.rect(x, 423, x + 9, 464, '#513e37' if pal['orb_kind'] == 'sun' else '#33283a')
        p.rect(x, 423, x + 2, 464, '#6b5248' if pal['orb_kind'] == 'sun' else '#463852')
    p.box(678, 282, 934, 414, d, hi=l, lo=o, outline=o)
    for x0, x1 in ((688, 800), (806, 920)):
        p.box(x0, 288, x1, 366, l, hi=h, lo=m, outline=o)
        p.rect(x0 + 4, 356, x1 - 4, 364, m)
        p.rect(x0 + 2, 300, x0 + 3, 340, h)
    p.box(678, 370, 934, 424, m, hi=l, lo=d, outline=o)
    for x0, x1 in ((692, 798), (806, 920)):
        p.box(x0, 376, x1, 412, h, hi=mix(rgb(h), (255, 255, 255), 0.18), lo=l, outline=o)
    for x0, x1 in ((666, 690), (922, 948)):
        p.box(x0, 344, x1, 416, l, hi=h, lo=m, outline=o)
    # Cushion.
    pd, pm, pl = pal['pillow']
    p.rect(700, 318, 750, 370, o)
    p.rect(702, 320, 748, 368, pm)
    p.rect(702, 320, 748, 323, pl)
    p.rect(702, 320, 705, 368, pl)
    p.rect(742, 324, 748, 368, pd)
    p.rect(702, 362, 748, 368, pd)
    # Blanket with woven stripes.
    bd, bm, bl = pal['blanket']
    p.rect(848, 288, 896, 398, o)
    p.rect(850, 290, 894, 396, bm)
    p.rect(850, 290, 853, 396, bl)
    p.rect(888, 290, 894, 396, bd)
    for x in range(856, 890, 8):
        p.rect(x, 292, x + 1, 394, pal['blanket_line'])
    for x in range(850, 895, 6):
        p.rect(x, 397, x + 1, 401, bm)
        p.rect(x + 3, 397, x + 4, 400, bd)


def paint_chair(p, pal):
    o = pal['outline']
    d, m, l = pal['chair']
    p.rect(146, 412, 158, 444, o)
    p.rect(148, 414, 156, 442, '#3b3e3d' if pal['orb_kind'] == 'sun' else '#2a2a38')
    p.rect(110, 440, 188, 450, o)
    p.rect(112, 442, 186, 448, '#3b3e3d' if pal['orb_kind'] == 'sun' else '#2a2a38')
    for x in (110, 178):
        p.rect(x, 444, x + 10, 453, o)
        p.rect(x + 1, 445, x + 9, 452, '#302f36' if pal['orb_kind'] == 'sun' else '#22222e')
    p.box(122, 310, 166, 398, m, hi=l, lo=d, outline=o)
    p.rect(126, 320, 162, 388, d)
    p.rect(128, 322, 160, 386, m)
    p.box(114, 394, 184, 412, l, hi=mix(rgb(l), (255, 255, 255), 0.2), lo=m, outline=o)


def paint_desk(p, pal):
    o = pal['outline']
    d, m, l, h = pal['desk']
    # Laptop behind the desk edge.
    p.rect(180, 296, 238, 340, o)
    p.rect(182, 298, 236, 338, '#393c49' if pal['orb_kind'] == 'sun' else '#2a2c3c')
    p.rect(188, 304, 230, 332, '#91a4ad' if pal['orb_kind'] == 'sun' else '#6f86a6')
    for i, y in enumerate(range(309, 330, 5)):
        p.rect(192, y, 204 + (i * 7) % 16, y + 1, '#d0d6ca' if pal['orb_kind'] == 'sun' else '#c9d6ee')
    p.rect(168, 337, 244, 345, o)
    p.rect(170, 339, 242, 343, '#5c5d62' if pal['orb_kind'] == 'sun' else '#44465a')
    p.rect(170, 339, 242, 340, '#8a8b90' if pal['orb_kind'] == 'sun' else '#6a6c84')
    # Mug.
    p.rect(240, 324, 254, 343, o)
    p.rect(242, 326, 252, 342, pal['blanket'][2])
    p.rect(248, 326, 252, 342, pal['blanket'][0])
    p.rect(254, 330, 258, 338, o)
    p.rect(254, 332, 256, 336, pal['blanket'][1])
    # Drawer unit and legs.
    p.box(52, 358, 112, 460, m, hi=l, lo=d, outline=o)
    for y in (366, 398, 432):
        p.rect(56, y, 108, y + 1, d)
        p.rect(56, y + 2, 108, y + 2, l)
        p.rect(78, y + 14, 90, y + 17, d)
        p.rect(79, y + 14, 89, y + 15, h)
    p.box(260, 356, 272, 460, d, hi=m, lo=d, outline=o)
    # Desk top.
    p.tint(54, 360, 258, 366, d, 0.7)
    p.box(46, 344, 278, 356, l, hi=pal['desk_hi'], lo=m, outline=o)
    for x in range(60, 270, 38):
        p.rect(x, 350, x + 18, 350, m)
    # Lamp.
    p.line([(74, 338), (84, 270), (124, 254)], o, 8)
    p.line([(74, 338), (84, 270), (124, 254)], '#3f4240' if pal['orb_kind'] == 'sun' else '#2c2e3c', 6)
    p.oval(79, 265, 89, 275, o)
    p.oval(80, 266, 88, 274, pal['lamp'][0])
    p.rect(112, 250, 140, 270, o)
    p.rect(114, 252, 138, 268, pal['lamp'][1])
    p.rect(114, 252, 138, 254, pal['lamp'][2])
    p.rect(114, 264, 138, 268, pal['lamp'][0])
    p.box(64, 336, 94, 342, '#48443c' if pal['orb_kind'] == 'sun' else '#34343e', hi='#6a655a' if pal['orb_kind'] == 'sun' else '#4c4c5c', outline=o)


def paint_cat(p, pal):
    """Orange tabby lying on the rug in front of the sofa, facing left."""
    o = pal['outline']
    d, m, l = pal['cat']
    cx, cy = 691, 448  # anchor [0.72, 0.83] in 960x540
    # Tail curls around the front.
    p.line([(cx + 40, cy - 6), (cx + 50, cy - 16), (cx + 44, cy - 28)], o, 11)
    p.line([(cx + 40, cy - 6), (cx + 50, cy - 16), (cx + 44, cy - 28)], m, 8)
    p.oval(cx + 39, cy - 34, cx + 49, cy - 24, pal['cat_cream'])
    # Body.
    p.oval(cx - 26, cy - 30, cx + 44, cy + 2, o)
    p.oval(cx - 24, cy - 28, cx + 42, cy, m)
    p.oval(cx - 18, cy - 28, cx + 30, cy - 14, l)
    for sx in (cx + 4, cx + 14, cx + 24):
        p.line([(sx, cy - 27), (sx + 3, cy - 17)], d, 2)
    p.oval(cx - 18, cy - 12, cx + 6, cy, pal['cat_cream'])
    # Paws.
    p.oval(cx - 38, cy - 8, cx - 16, cy + 2, o)
    p.oval(cx - 36, cy - 6, cx - 18, cy, pal['cat_cream'])
    # Head.
    hx, hy = cx - 30, cy - 26
    for ex in (hx - 13, hx + 5):
        p.poly([(ex, hy - 10), (ex + 3, hy - 22), (ex + 10, hy - 12)], o)
        p.poly([(ex + 1, hy - 11), (ex + 3.4, hy - 19), (ex + 8, hy - 12)], m)
        p.poly([(ex + 3, hy - 12), (ex + 4, hy - 16.4), (ex + 6.4, hy - 12.4)], pal['cat_cream'])
    p.oval(hx - 18, hy - 15, hx + 18, hy + 13, o)
    p.oval(hx - 16, hy - 13, hx + 16, hy + 11, m)
    p.oval(hx - 12, hy - 1, hx + 12, hy + 11, pal['cat_cream'])
    for sx in (hx - 4, hx, hx + 4):
        p.line([(sx, hy - 12), (sx, hy - 7)], d, 2)
    for ex in (hx - 8, hx + 7):
        p.oval(ex - 2, hy - 3, ex + 2, hy + 3, o)
        p.px_add = None
        p.im.putpixel((ex - 1, hy - 2), rgb('#ffffff'))
    p.poly([(hx - 2, hy + 3), (hx + 2, hy + 3), (hx, hy + 5)], pal['cat_dark'])
    p.line([(hx, hy + 5), (hx - 3, hy + 7)], o, 1)
    p.line([(hx, hy + 5), (hx + 3, hy + 7)], o, 1)


def paint_room(moon):
    """960x540 RGB room background with the A1 composition."""
    pal = room_palette(moon)
    p = Painter()
    # Wall with a soft glow around the window and a faint wallpaper motif.
    p.rect(0, 0, 959, 361, pal['wall'][1])
    px = p.im.load()
    glow = rgb(pal['glow'])
    for y in range(0, 362):
        for x in range(0, 960):
            dx = max(252 - x, 0, x - 710)
            dy = max(40 - y, 0, y - 322)
            t = 1 - min(1, (dx * dx + dy * dy) ** 0.5 / 150)
            if t > 0 and pick(x, y, t * 0.75):
                px[x, y] = mix(rgb(pal['wall'][1]), glow, 0.4)
            elif (x + y) % 32 == 0 and (x - y) % 32 == 0:
                px[x, y] = rgb(pal['motif'])
            elif (x + y) % 32 == 0 and (x - y) % 32 == 0:
                px[x, y] = rgb(pal['motif'])
    for y in range(0, 362, 4):
        for x in range((y // 4 % 2) * 16, 960, 32):
            px[x, y] = rgb(pal['motif'])
    paint_window(p, pal)
    paint_books(p, pal)
    paint_wall_decor(p, pal)
    paint_floor(p, pal)
    # Window light falling across the floor.
    light = pal['light']
    def in_patch(x, y):
        if y < 378:
            return False
        k = (y - 378) / 162
        left = 330 - 210 * k
        right = 680 - 90 * k
        return left <= x <= right
    p.tint(0, 378, 959, 539, light, pal['light_amount'], keep=in_patch)
    paint_rug(p, pal)
    paint_sofa(p, pal)
    # Lamp light on the desk at night.
    if moon:
        def in_cone(x, y):
            if y < 268 or y > 344:
                return False
            k = (y - 268) / 76
            return abs(x - 126) <= 10 + 80 * k
        p.tint(40, 268, 220, 344, pal['lamp_glow'], 0.5, keep=in_cone)
    paint_chair(p, pal)
    paint_desk(p, pal)
    if moon:
        p.tint(40, 268, 220, 343, pal['lamp_glow'], 0.34, keep=lambda x, y: y >= 270 and abs(x - 126) <= 8 + 80 * (y - 268) / 76)
    plant(p, pal, 218, 316, 1.0)
    plant(p, pal, 686, 318, 1.0, leaves=False)  # today's flower grows here at runtime
    paint_cat(p, pal)
    return p.im


def paint_front(moon):
    """960x540 RGBA foreground layer: only the plant in front of the desk."""
    pal = room_palette(moon)
    p = Painter(transparent=True)
    o = pal['outline']
    pd, pm, pl = pal['pot']
    for (x0, y0, x1, y1, tone, rib) in ((4, 404, 44, 470, 0, (24, 462, 14, 420)), (26, 384, 66, 462, 1, (46, 458, 42, 398)), (52, 402, 96, 468, 0, (74, 462, 86, 418)), (10, 436, 52, 492, 2, (30, 488, 18, 446)), (44, 430, 88, 490, 1, (66, 486, 80, 440))):
        p.oval(x0 - 2, y0 - 2, x1 + 2, y1 + 2, o)
        p.oval(x0, y0, x1, y1, pal['plant'][tone])
        p.oval(x0 + 3, y0 + 3, x0 + (x1 - x0) // 2, y0 + (y1 - y0) // 2, pal['plant'][2])
        p.line([rib[0], rib[1], rib[2], rib[3]], pal['plant'][2], 2)
    p.rect(18, 472, 78, 540, o)
    p.rect(20, 474, 76, 539, pm)
    p.rect(20, 474, 30, 539, pl)
    p.rect(64, 474, 76, 539, pd)
    p.rect(14, 462, 82, 478, o)
    p.rect(16, 464, 80, 476, pl)
    p.rect(16, 472, 80, 476, pm)
    return p.im


def person_sheet(alternate):
    """384x1408 RGBA sheet, 4 columns x 11 rows, facing right."""
    pal = RIVER if alternate else SUNNY
    sheet = Image.new('RGBA', (SHEET_W, SHEET_H), (0, 0, 0, 0))
    for row, (_action, frames) in enumerate(poses()):
        for col, pose in enumerate(frames):
            frame = draw_person(pal, pose)
            box = frame.getbbox()
            assert box is None or (box[0] >= 2 and box[1] >= 2 and box[2] <= FRAME_W - 2 and box[3] <= FRAME_H - 2), f'frame {row},{col} leaves the safe margin: {box}'
            sheet.paste(frame, (col * FRAME_W, row * FRAME_H))
    return sheet
