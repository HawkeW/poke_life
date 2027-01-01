"""Official 3D assets for the v0.6.0 pack: people, furniture and rooms as GLB.

Everything is modelled from code (smooth primitives, painted texture atlases,
node hierarchies and keyframed poses) and written through glbkit. Coordinates
are Y up, the person faces +Z, and furniture is authored in the same world
frame the renderer uses. Run through apps/desktop/tools/make-appearance.py.
"""
from math import cos, pi, radians, sin
from PIL import ImageColor
from PIL import ImageColor
from glbkit import (Doc, Geo, Sheet, box, capsule, euler_xyz, join, lathe, planar_y, q_conj, q_from_to, q_mul, q_turn, quad, sel, sel_uv, shade, tube, two_bone, v_sub)

UPPER, FORE, THIGH, SHIN = 0.40, 0.43, 0.38, 0.38
SEAT_Y = 1.12  # hip height on the chair: seat top 0.94 plus the thigh radius

PEOPLE = {
    'sunny': dict(skin='#eeb08a', skin_d='#d2956f', hair='#5a362b', hair_l='#8a5638', cloth='#edbd52', cloth_d='#c98a2c', trim='#fff0c8',
                  pants='#344c55', pants_d='#26383e', shoes='#b5483f', sole='#fff0d8', blush='#f08f7c', mouth='#9c3b3b', kind='hoodie', long=False),
    'river': dict(skin='#ecc0a0', skin_d='#cf9c7c', hair='#302d3b', hair_l='#5a5675', cloth='#86b4c2', cloth_d='#587e8c', trim='#e6f2f0',
                  pants='#38435e', pants_d='#272e44', shoes='#e4dfd6', sole='#fffaf0', blush='#e5958a', mouth='#9c3b3b', kind='jacket', long=True),
}


def dot(d, cx, cy, r, color, r2=None):
    d.ellipse((cx - r, cy - (r2 or r), cx + r, cy + (r2 or r)), fill=color)


def build_person(who):
    c = PEOPLE[who]
    sheet = Sheet(1024, rough=0.78)
    skin = sheet.rect(320, 320, c['skin'], rough=0.7)
    skin_plain = sheet.rect(96, 96, c['skin'], rough=0.7)
    hair = sheet.rect(256, 256, c['hair'], rough=0.62)
    cloth = sheet.rect(320, 320, c['cloth'], rough=0.9)
    dark = sheet.rect(128, 128, c['cloth_d'], rough=0.9)
    pants = sheet.rect(128, 128, c['pants'], rough=0.88)
    pants_d = sheet.rect(64, 64, c['pants_d'], rough=0.88)
    shoe = sheet.rect(128, 128, c['shoes'], rough=0.6)
    sole = sheet.rect(64, 64, c['sole'], rough=0.7)
    trim = sheet.rect(64, 64, c['trim'], rough=0.8)
    ink = sheet.rect(64, 64, '#2f2630', rough=0.35)
    white = sheet.rect(32, 32, '#ffffff', rough=0.3)
    blush = sheet.rect(64, 64, c['blush'], rough=0.7)
    mouth = sheet.rect(32, 32, c['mouth'], rough=0.6)
    cup = sheet.rect(64, 64, '#a8d0d5', rough=0.3)
    cup_in = sheet.rect(64, 64, '#5aa9c4', rough=0.15)

    # --- painted details ---------------------------------------------------
    HRX, HRY, HRZ, HE = 0.62, 0.56, 0.58, 0.8

    def face_uv(x, y):
        return skin.px(*sel_uv(HRX, HRY, HRZ, HE, HE, x, y))

    # Soft shadow under the fringe and along the jaw.
    for k in range(26):
        x0, y0 = face_uv(-0.5 + k * 0.04, 0.33)
        skin.d.line([(x0, y0), (x0, y0 + 10)], fill=c['skin_d'], width=3)
    for k in range(40):
        x0, y0 = face_uv(-0.56 + k * 0.028, -0.47)
        skin.d.line([(x0, y0), (x0, y0 + 16)], fill=c['skin_d'], width=2)
    # Hair strands.
    for k in range(18):
        x = 14 + k * 14
        hair.d.line([(hair.x + x, hair.y + 8), (hair.x + x + 6, hair.y + 150)], fill=c['hair_l'] if k % 3 else shade(c['hair'], -0.3), width=3)
    hair.d.rectangle((hair.x, hair.y + 196, hair.x + hair.w - 1, hair.y + hair.h - 1), fill=shade(c['hair'], -0.25))
    # Clothes: front pocket, strings or zip, hem.
    TRX, TRY, TRZ, TE = 0.41, 0.34, 0.33, 0.6

    def body_uv(x, y):
        return cloth.px(*sel_uv(TRX, TRY, TRZ, TE, TE, x, y))

    cloth.d.rectangle((cloth.x, cloth.y + 292, cloth.x + cloth.w - 1, cloth.y + cloth.h - 1), fill=c['cloth_d'])
    for k in range(64):
        x0, y0 = body_uv(-0.4 + k * 0.0125, -0.3)
        cloth.d.line([(x0, y0), (x0, y0 + 8)], fill=shade(c['cloth_d'], -0.2), width=1)
    if c['kind'] == 'hoodie':
        pocket = [body_uv(-0.2, 0.02), body_uv(0.2, 0.02), body_uv(0.25, -0.2), body_uv(-0.25, -0.2)]
        cloth.d.polygon(pocket, fill=shade(c['cloth'], -0.1))
        cloth.d.line([pocket[0], pocket[1]], fill=c['cloth_d'], width=3)
        for sx in (-1, 1):
            a, b = body_uv(0.07 * sx, 0.26), body_uv(0.085 * sx, 0.14)
            cloth.d.line([a, b], fill=c['trim'], width=3)
    else:
        a, b = body_uv(0.0, 0.3), body_uv(0.0, -0.28)
        cloth.d.line([a, b], fill=c['trim'], width=4)
        cloth.d.line([(a[0] + 4, a[1]), (b[0] + 4, b[1])], fill=c['cloth_d'], width=2)
        for sx in (-1, 1):
            a, b = body_uv(0.16 * sx, -0.02), body_uv(0.25 * sx, -0.18)
            cloth.d.line([a, b], fill=c['cloth_d'], width=4)
        a, b = body_uv(0.2, 0.16), body_uv(0.3, 0.16)
        cloth.d.line([a, b], fill=c['cloth_d'], width=3)

    doc = Doc(f'person-{who}', sheet)
    # --- body --------------------------------------------------------------
    doc.node('hips', pos=(0, 1.0, 0), geo=sel(0.42, 0.2, 0.31, pants, e1=0.7, e2=0.75, seg=24).move(0, 0.0, 0))
    torso = sel(TRX, TRY, TRZ, cloth, e1=TE, e2=TE, seg=28, rings=16).move(0, 0.24, 0)
    torso.extend(lathe([(0.0, 0.46), (0.13, 0.46), (0.13, 0.66), (0.0, 0.66)], skin_plain, 14, cap0=(0, -1, 0), cap1=(0, 1, 0)))
    if c['kind'] == 'hoodie':
        torso.extend(sel(0.28, 0.16, 0.17, dark, e1=0.9).move(0, 0.56, -0.22))
    else:
        for sx in (-1, 1):
            torso.extend(sel(0.11, 0.07, 0.06, trim, e1=0.8).turn(0, 0, sx * 28).move(0.12 * sx, 0.57, 0.14))
    doc.node('torso', 'hips', pos=(0, 0.06, 0), geo=torso)
    # --- head --------------------------------------------------------------
    head = sel(HRX, HRY, HRZ, skin, e1=HE, e2=HE, seg=32, rings=20)
    for sx in (-1, 1):
        head.extend(sel(0.08, 0.13, 0.1, skin_plain, e1=0.9).move(0.62 * sx, -0.03, -0.02))
        head.extend(sel(0.09, 0.045, 0.02, blush, e1=0.9).turn(0, sx * 0.42 * 57.2958, 0).move(0.39 * sx, -0.2, 0.468))
    head.extend(tube([(-0.08, -0.2, 0.572), (0.0, -0.238, 0.585), (0.08, -0.2, 0.572)], 0.014, mouth, 6, cap0=(-1, 0, 0), cap1=(1, 0, 0)))
    hair_geo = sel(0.665, 0.52, 0.64, hair, e1=0.9, e2=0.9, seg=32, rings=18).move(0, 0.14, -0.1)
    for x, z, rz, s in ((-0.36, 0.4, 26, 1.0), (-0.12, 0.47, 10, 1.1), (0.14, 0.47, -10, 1.1), (0.38, 0.39, -28, 0.95)):
        hair_geo.extend(sel(0.19 * s, 0.11 * s, 0.07, hair, e1=0.9).turn(0, 0, rz).move(x, 0.39, z))
    hair_geo.extend(lathe([(0.0, 0.0), (0.075, 0.0), (0.05, 0.1), (0.0, 0.21)], hair, 10, cap0=(0, -1, 0), cap1=(0, 1, 0)).turn(0, 0, -24).move(0.06, 0.63, -0.06))
    if c['long']:
        hair_geo.extend(sel(0.62, 0.5, 0.3, hair, e1=0.85, e2=0.85).move(0, -0.3, -0.34))
        for sx in (-1, 1):
            hair_geo.extend(sel(0.13, 0.38, 0.17, hair, e1=0.85).move(0.56 * sx, -0.34, -0.06))
    head.extend(hair_geo)
    doc.node('head', 'torso', pos=(0, 1.08, 0.02), geo=head)
    for side, sx in (('l', 1), ('r', -1)):
        eye = sel(0.062, 0.1, 0.04, ink, e1=0.9)
        eye.extend(sel(0.022, 0.03, 0.012, white, e1=1.0).move(0.018, 0.045, 0.034))
        doc.node(f'eye_{side}', 'head', pos=(0.235 * sx, -0.06, 0.548), geo=eye)
    # --- arms --------------------------------------------------------------
    for side, sx in (('l', 1), ('r', -1)):
        doc.node(f'arm_{side}', 'torso', pos=(0.43 * sx, 0.5, 0), geo=capsule(0.16, 0.145, UPPER, cloth if c['kind'] == 'hoodie' else dark))
        fore = capsule(0.13, 0.118, 0.36, cloth)
        fore.extend(lathe([(0.0, -0.4), (0.135, -0.4), (0.135, -0.33), (0.0, -0.33)], dark, 14, cap0=(0, -1, 0), cap1=(0, 1, 0)))
        fore.extend(sel(0.125, 0.14, 0.13, skin_plain, e1=0.9).move(0, -FORE, 0))
        doc.node(f'forearm_{side}', f'arm_{side}', pos=(0, -UPPER, 0), geo=fore)
    mug = lathe([(0.0, -0.15), (0.12, -0.15), (0.135, -0.13), (0.14, 0.13), (0.125, 0.13), (0.12, 0.08), (0.0, 0.08)], cup, 16, cap0=(0, -1, 0), cap1=(0, 1, 0))
    mug.extend(lathe([(0.0, 0.08), (0.12, 0.08), (0.12, 0.085), (0.0, 0.085)], cup_in, 16, cap0=(0, -1, 0), cap1=(0, 1, 0)))
    mug.extend(tube([(0.13, 0.08, 0), (0.22, 0.06, 0), (0.22, -0.06, 0), (0.13, -0.08, 0)], 0.022, cup, 8, cap0=(-1, 0, 0), cap1=(-1, 0, 0)))
    doc.node('cup_prop', 'forearm_l', pos=(0, -FORE - 0.02, 0.0), scale=(0.001, 0.001, 0.001), geo=mug)
    # --- legs --------------------------------------------------------------
    for side, sx in (('l', 1), ('r', -1)):
        doc.node(f'leg_{side}', 'hips', pos=(0.2 * sx, -0.02, 0), geo=capsule(0.16, 0.145, THIGH, pants))
        doc.node(f'shin_{side}', f'leg_{side}', pos=(0, -THIGH, 0), geo=capsule(0.13, 0.12, SHIN, pants_d))
        foot = sel(0.175, 0.115, 0.275, shoe, e1=0.6, e2=0.7).move(0, -0.105, 0.075)
        foot.extend(sel(0.182, 0.036, 0.285, sole, e1=0.5, e2=0.7).move(0, -0.189, 0.075))
        foot.extend(sel(0.11, 0.035, 0.07, sole, e1=0.8).move(0, -0.02, 0.2))
        doc.node(f'foot_{side}', f'shin_{side}', pos=(0, -SHIN, 0), geo=foot)
    add_person_clips(doc)
    return doc


# --- poses ------------------------------------------------------------------

def solve(pose):
    """Turn a hand/foot-target pose into local node rotations."""
    hips = pose.get('hips', (0.0, 1.0, 0.0))
    q_t = euler_xyz(*pose.get('torso', (0, 0, 0)))
    t_pos = (hips[0], hips[1] + 0.06, hips[2])
    out = dict(hips=('pos', hips), torso=('rot', q_t), head=('rot', euler_xyz(*pose.get('head', (0, 0, 0)))))
    out['torso_scale'] = ('scale', pose.get('tscale', 1.0))
    q_h = euler_xyz(*pose.get('head', (0, 0, 0)))
    out['mouth'] = tuple(t_pos[k] + q_turn(q_t, (0, 1.08, 0.02))[k] + q_turn(q_mul(q_t, q_h), (0, -0.22, 0.6))[k] for k in range(3))
    for side, sx in (('l', 1), ('r', -1)):
        root = tuple(t_pos[k] + q_turn(q_t, (0.43 * sx, 0.5, 0))[k] for k in range(3))
        mid, end = two_bone(root, pose[f'hand_{side}'], UPPER, FORE, pose.get(f'elbow_{side}', (0.5 * sx, -0.7, -0.5)))
        q_u = q_from_to((0, -1, 0), v_sub(mid, root))
        q_f = q_from_to((0, -1, 0), v_sub(end, mid))
        out[f'arm_{side}'] = ('rot', q_mul(q_conj(q_t), q_u))
        out[f'forearm_{side}'] = ('rot', q_mul(q_conj(q_u), q_f))
        out[f'_fore_{side}'] = q_f
        out[f'_hand_{side}'] = end
        hip = (hips[0] + 0.2 * sx, hips[1] - 0.02, hips[2])
        mid, end = two_bone(hip, pose[f'foot_{side}'], THIGH, SHIN, pose.get(f'knee_{side}', (0.0, 0.25, 1.0)))
        q_u = q_from_to((0, -1, 0), v_sub(mid, hip))
        q_s = q_from_to((0, -1, 0), v_sub(end, mid))
        out[f'leg_{side}'] = ('rot', q_u)
        out[f'shin_{side}'] = ('rot', q_mul(q_conj(q_u), q_s))
        out[f'foot_{side}'] = ('rot', q_mul(q_conj(q_s), euler_xyz(pose.get(f'toe_{side}', 0.0), 0, 0)))
    eyes = pose.get('eyes', 1.0)
    out['eye_l'] = out['eye_r'] = ('scale', (1.0, eyes, 1.0))
    if 'cup' in pose:
        # The mug is placed relative to the hand in the room frame, then
        # expressed in the forearm frame so it stays upright whatever the arm does.
        q_f, hand = out['_fore_l'], out['_hand_l']
        offset = q_turn(q_conj(q_f), pose.get('cup_at', (-0.10, 0.11, 0.17)))
        out['cup_prop'] = ('rot', q_mul(q_conj(q_f), euler_xyz(*pose['cup'])))
        out['cup_pos'] = ('pos', (offset[0], offset[1] - FORE, offset[2]))
        out['cup_scale'] = ('scale', 1.0)
    return out


def add_clip(doc, name, times, poses):
    clip = doc.clip(name, times)
    solved = [solve(p) for p in poses]
    nodes = sorted({k for s in solved for k in s if not k.startswith('_') and k not in ('mouth', 'cup_pos', 'cup_scale', 'torso_scale')})
    clip.key('torso', scale=[s['torso_scale'][1] for s in solved])
    if 'cup_pos' in solved[0]:
        clip.key('cup_prop', pos=[s['cup_pos'][1] for s in solved], scale=[s['cup_scale'][1] for s in solved])
    for node in nodes:
        kind = solved[0][node][0]
        values = [s[node][1] for s in solved]
        if kind == 'pos':
            clip.key(node, pos=values)
        elif kind == 'scale':
            clip.key(node, scale=values)
        else:
            clip.key(node, rot=values)
    return clip


def seated(**kw):
    lap = SEAT_Y + 0.28
    pose = dict(hips=(0.0, SEAT_Y, 0.0), foot_l=(0.2, 0.72, 0.4), foot_r=(-0.2, 0.72, 0.4), hand_l=(0.22, lap, 0.3), hand_r=(-0.22, lap, 0.3))
    pose.update(kw)
    return pose


def add_person_clips(doc):
    # idle: seated at the desk, hands on the lap, breathing and one blink.
    idle = [seated(torso=(2, 0, 0), head=(2, 0, 0), tscale=1.0), seated(torso=(3, 0, 0), head=(3, 0, 0), tscale=1.016),
            seated(torso=(2, 0, 0), head=(2, 0, 0), tscale=1.0), seated(torso=(2, 0, 0), head=(2, 0, 0), tscale=1.0),
            seated(torso=(2, 0, 0), head=(2, 0, 0), tscale=1.0, eyes=0.12), seated(torso=(2, 0, 0), head=(2, 0, 0), tscale=1.0),
            seated(torso=(2, 0, 0), head=(2, 0, 0), tscale=1.0)]
    add_clip(doc, 'idle', [0, 1, 2, 2.8, 3.0, 3.2, 4], idle)

    # walk: in-place cycle, contact and passing poses, arms counter-swinging.
    def step(lead, lift):
        s = 1 if lead == 'l' else -1
        if lift:
            return dict(hips=(0, 1.0, 0), torso=(4, 0, 0), head=(0, 0, 0),
                        foot_l=(0.2, 0.22 if lead == 'l' else 0.42, 0.0 if lead == 'l' else -0.04), foot_r=(-0.2, 0.42 if lead == 'l' else 0.22, -0.04 if lead == 'l' else 0.0),
                        toe_l=0 if lead == 'l' else 28, toe_r=28 if lead == 'l' else 0,
                        hand_l=(0.47, 0.84, 0.04 * s), hand_r=(-0.47, 0.84, -0.04 * s))
        return dict(hips=(0, 0.95, 0), torso=(5, 0, 0), head=(0, 0, 0),
                    foot_l=(0.2, 0.22 if lead == 'l' else 0.27, 0.24 if lead == 'l' else -0.22), foot_r=(-0.2, 0.27 if lead == 'l' else 0.22, -0.22 if lead == 'l' else 0.24),
                    toe_l=0 if lead == 'l' else 24, toe_r=24 if lead == 'l' else 0,
                    hand_l=(0.47, 1.04, -0.3 * s), hand_r=(-0.47, 1.04, 0.3 * s))
    walk = [step('l', False), step('l', True), step('r', False), step('r', True), step('l', False)]
    add_clip(doc, 'walk', [0, 0.1667, 0.3333, 0.5, 0.6667], walk)

    # sit: upright, hands on the lap, one foot swinging.
    sit = [seated(), seated(head=(2, 0, 0), tscale=1.012, foot_r=(-0.2, 0.75, 0.46), toe_r=14), seated(head=(2, 0, 0), tscale=1.012), seated(eyes=0.12), seated()]
    add_clip(doc, 'sit', [0, 1, 2, 3, 4], sit)

    # work: leaning in, hands alternating on the keyboard.
    def typing(left_low):
        return seated(torso=(11, 0, 0), head=(9, 0, 0), hand_l=(0.2, 1.43 if left_low else 1.5, 0.8), hand_r=(-0.2, 1.5 if left_low else 1.43, 0.8),
                      elbow_l=(0.8, -0.6, -0.3), elbow_r=(-0.8, -0.6, -0.3))
    add_clip(doc, 'work', [0, 0.25, 0.5, 0.75, 1.0], [typing(True), typing(False), typing(True), typing(False), typing(True)])

    # rest: leaning back with closed eyes.
    def resting(k):
        return seated(torso=(-13, 0, 0), head=(13, 0, 10), eyes=0.12, tscale=1.0 + 0.02 * k, hand_l=(0.24, SEAT_Y + 0.3, 0.26), hand_r=(-0.24, SEAT_Y + 0.3, 0.26))
    add_clip(doc, 'rest', [0, 1, 2, 3, 4], [resting(0), resting(1), resting(0), resting(1), resting(0)])

    # sleep: slumped forward, head drooping, slow breathing.
    def sleeping(k):
        return seated(torso=(21 + 2 * k, 0, 0), head=(37 + 3 * k, 0, 5), eyes=0.12, tscale=1.0 + 0.025 * k, hand_l=(0.26, SEAT_Y + 0.26, 0.32), hand_r=(-0.26, SEAT_Y + 0.26, 0.32))
    add_clip(doc, 'sleep', [0, 1.5, 3, 4.5, 6], [sleeping(0), sleeping(1), sleeping(0), sleeping(1), sleeping(0)])

    # drink: the left hand lifts the mug to the mouth and tips it.
    def drinking(k):
        pose = seated(torso=(1 - 2 * k, 0, 0), head=(-3 - 5 * k, 0, 0), eyes=0.12 if k else 1.0)
        mouth = solve(pose)['mouth']
        reach = [(0.3, 1.62, 0.5), (0.22, -0.12, -0.06), (0.22, -0.1, -0.05), (0.22, -0.1, -0.05), (0.3, 1.62, 0.5)][k]
        pose['hand_l'] = tuple(mouth[i] + reach[i] for i in range(3)) if k else reach
        pose['elbow_l'] = (0.9, -0.5, 0.1)
        if not k:
            pose['cup_at'] = (0.0, 0.1, 0.1)
        pose['cup'] = [(0, 0, 0), (-14, 0, 0), (-34, 0, 0), (-40, 0, 0), (0, 0, 0)][k]
        pose['hand_r'] = (-0.22, SEAT_Y + 0.28, 0.3)
        return pose
    add_clip(doc, 'drink', [0, 0.5, 1.0, 1.5, 2.0], [drinking(k) for k in range(5)])

    # wave: left arm up and out, forearm swinging.
    def waving(x, y):
        return seated(head=(0, 0, 6), eyes=0.12, hand_l=(x, y, 0.12), elbow_l=(1.0, -0.4, -0.2), torso=(0, 0, 0))
    add_clip(doc, 'wave', [0, 0.3, 0.6, 0.9, 1.2], [waving(1.08, 2.12), waving(0.8, 2.3), waving(1.08, 2.12), waving(0.8, 2.3), waving(1.08, 2.12)])

    # yay: both arms thrown up with a bounce in the chair.
    def cheering(k):
        return seated(hips=(0, SEAT_Y + (0.0, 0.07, 0.09, 0.05, 0.0)[k], 0), torso=(-3, 0, 0), head=(-8, 0, 0), eyes=0.12,
                      hand_l=(0.86, 2.3 + (0, 0.06, 0.1, 0.04, 0)[k], 0.16), hand_r=(-0.86, 2.3 + (0, 0.06, 0.1, 0.04, 0)[k], 0.16),
                      elbow_l=(1.0, -0.3, -0.2), elbow_r=(-1.0, -0.3, -0.2))
    add_clip(doc, 'yay', [0, 0.2, 0.4, 0.6, 0.8], [cheering(k) for k in range(5)])

    # stretch: straight arms overhead, back arched, yawn.
    def stretching(k):
        return seated(torso=(-6 - 3 * k, 0, 0), head=(-8 - 3 * k, 0, 0), eyes=0.12 if k else 1.0, tscale=1.0 + 0.03 * k,
                      hand_l=(0.46, 2.38 + 0.03 * k, -0.1 - 0.04 * k), hand_r=(-0.46, 2.38 + 0.03 * k, -0.1 - 0.04 * k),
                      elbow_l=(1.0, 0.0, -0.3), elbow_r=(-1.0, 0.0, -0.3))
    add_clip(doc, 'stretch', [0, 0.8, 1.6, 2.4, 3.2], [stretching(0), stretching(1), stretching(1), stretching(1), stretching(0)])

    # cat: leaning in and patting the air in front of the chair.
    def petting(k):
        return seated(torso=(24, 0, 0), head=(12, 0, 0), eyes=0.12, hand_l=(0.3, (1.16, 1.24, 1.16, 1.24, 1.16)[k], (0.76, 0.84, 0.76, 0.84, 0.76)[k]),
                      elbow_l=(0.8, -0.5, -0.3), hand_r=(-0.22, SEAT_Y + 0.28, 0.3))
    add_clip(doc, 'cat', [0, 0.3, 0.6, 0.9, 1.2], [petting(k) for k in range(5)])


# --- furniture --------------------------------------------------------------

def paint_wood(rect, base, planks=4, seed=0):
    """Plank texture: tone variation, grain and seams."""
    d = rect.d
    x0, y0, w, h = rect.x, rect.y, rect.w, rect.h
    d.rectangle((x0, y0, x0 + w - 1, y0 + h - 1), fill=shade(base, -0.25))
    step = (h - 4) / planks
    for k in range(planks):
        top = int(y0 + 2 + k * step)
        bottom = int(y0 + 2 + (k + 1) * step) - 2
        tone = shade(base, (0.06, -0.05, 0.03, -0.08)[(k + seed) % 4])
        d.rectangle((x0 + 2, top, x0 + w - 3, bottom), fill=tone)
        for g in range(7):
            gy = top + 3 + (g * 13 + k * 7 + seed * 5) % max(1, bottom - top - 5)
            gx = x0 + 6 + (g * 53 + k * 31 + seed * 17) % (w - 60)
            d.line([(gx, gy), (gx + 20 + (g * 11) % 30, gy)], fill=shade(tone, -0.12), width=1)
        d.line([(x0 + 2, bottom + 1), (x0 + w - 3, bottom + 1)], fill=shade(base, -0.3), width=1)
    rect.gloss(0.55)


def build_desk():
    """Desk with chair, laptop, lamp, books and a plant.

    Authored in the seat frame (origin on the floor under the seated person,
    +Z toward the desk) and shifted so the GLB origin sits at the manifest
    position [-0.63, 0, -0.46] with the chair exactly under the seat group.
    """
    sheet = Sheet(1024, rough=0.78)
    top = sheet.rect(512, 224)
    paint_wood(top, '#dba467', 4)
    wood_d = sheet.rect(128, 64, '#a8703f', rough=0.6)
    oak = sheet.rect(96, 96, '#c98b50', rough=0.6)
    teal = sheet.rect(96, 96, '#569f98', rough=0.85)
    teal_l = sheet.rect(96, 96, '#6db8ad', rough=0.85)
    metal = sheet.rect(64, 64, '#4a5350', rough=0.4, metal=0.6)
    dark = sheet.rect(64, 64, '#3a3d4a', rough=0.5)
    keys = sheet.rect(192, 128)
    keys.d.rectangle((keys.x, keys.y, keys.x + 191, keys.y + 127), fill='#d9dde2')
    keys.d.rectangle((keys.x + 6, keys.y + 6, keys.x + 185, keys.y + 84), fill='#33363f')
    for r in range(5):
        for c in range(13):
            keys.d.rectangle((keys.x + 10 + c * 13.4, keys.y + 10 + r * 14.6, keys.x + 20 + c * 13.4, keys.y + 20 + r * 14.6), fill='#565a66')
    keys.d.rectangle((keys.x + 66, keys.y + 94, keys.x + 126, keys.y + 120), fill='#c3c8cf')
    keys.gloss(0.45)
    screen = sheet.rect(160, 104, '#1f2a3c', rough=0.2)
    for i, (w, col) in enumerate(((70, '#7fd6c8'), (110, '#ffd166'), (54, '#f88974'), (96, '#9ad0ff'), (80, '#7fd6c8'), (40, '#ffd166'))):
        screen.d.rectangle((screen.x + 12, screen.y + 12 + i * 14, screen.x + 12 + w, screen.y + 20 + i * 14), fill=col)
    lid = sheet.rect(96, 96, '#cfd4da', rough=0.35, metal=0.5)
    dot(lid.d, lid.x + 48, lid.y + 48, 13, '#8fd3c8')
    dot(lid.d, lid.x + 48, lid.y + 48, 7, '#cfd4da')
    brass = sheet.rect(64, 64, '#e2a93b', rough=0.35, metal=0.7)
    bulb = sheet.rect(64, 64, '#fff3c4', rough=0.4)
    pink = sheet.rect(64, 64, '#f88974', rough=0.8)
    cream = sheet.rect(64, 64, '#fff2ce', rough=0.8)
    pot = sheet.rect(64, 64, '#f7935c', rough=0.7)
    leaf = sheet.rect(64, 64, '#5fae52', rough=0.7)
    leaf_d = sheet.rect(64, 64, '#3f8f4a', rough=0.7)

    g = Geo()
    cx, cz = 0.21, 1.355
    g.extend(sel(1.6, 0.09, 0.665, top, e1=0.3, e2=0.3, seg=48, rings=12, uvfn=planar_y(1.6, 0.665)).move(cx, 1.2, cz))
    g.extend(box(3.0, 0.16, 1.09, wood_d).move(cx, 1.06, cz))
    for x in (-1.17, 1.56):
        for z in (0.9, 1.84):
            g.extend(sel(0.075, 0.59, 0.075, oak, e1=0.3, e2=0.4, seg=12, rings=6).move(x, 0.59, z))
    # Laptop.
    g.extend(box(0.92, 0.035, 0.6, keys, faces={'+y': keys, '-y': dark, '+z': dark, '-z': dark, '+x': dark, '-x': dark}).move(0.0, 1.308, 1.06))
    g.extend(box(0.92, 0.58, 0.03, lid, faces={'-z': screen, '+z': lid}).turn(12, 0, 0).move(0.0, 1.325 + 0.29 * cos(radians(12)), 1.36 + 0.29 * sin(radians(12))))
    # Lamp.
    lx, lz = -1.06, 1.55
    g.extend(lathe([(0.0, 0.0), (0.2, 0.0), (0.2, 0.04), (0.13, 0.075), (0.0, 0.075)], brass, 20, cap0=(0, -1, 0), cap1=(0, 1, 0)).move(lx, 1.29, lz))
    g.extend(tube([(lx, 1.36, lz), (lx - 0.09, 2.02, lz), (lx + 0.24, 2.29, lz)], 0.035, brass, 8))
    g.extend(sel(0.07, 0.07, 0.07, brass).move(lx - 0.09, 2.02, lz))
    g.extend(lathe([(0.3, -0.16), (0.12, 0.12), (0.0, 0.12), (0.0, 0.08), (0.1, 0.08), (0.28, -0.16)], brass, 20).turn(0, 0, -32).move(lx + 0.27, 2.2, lz))
    g.extend(sel(0.1, 0.1, 0.1, bulb).move(lx + 0.24, 2.14, lz))
    # Books and a small plant.
    g.extend(box(0.52, 0.1, 0.38, pink).turn(0, 6, 0).move(-1.03, 1.34, 1.06))
    g.extend(box(0.48, 0.1, 0.36, cream).turn(0, 16, 0).move(-1.02, 1.44, 1.05))
    px, pz = 1.41, 0.94
    g.extend(lathe([(0.0, 0.0), (0.12, 0.0), (0.16, 0.2), (0.17, 0.22), (0.0, 0.22)], pot, 16, cap0=(0, -1, 0), cap1=(0, 1, 0)).move(px, 1.29, pz))
    for j in range(7):
        a = j * 2.4
        g.extend(sel(0.07, 0.17, 0.04, leaf if j % 2 else leaf_d, seg=10, rings=6).turn(0, 0, -28 - (j % 3) * 24).turn(0, a * 57.2958, 0).move(px + 0.09 * sin(a), 1.56 + (j % 4) * 0.03, pz + 0.09 * cos(a)))
    # Swivel chair under the seat anchor.
    g.extend(sel(0.5, 0.1, 0.46, teal_l, e1=0.5, e2=0.5, seg=28, rings=10).move(0, 0.84, -0.02))
    g.extend(sel(0.48, 0.6, 0.09, teal, e1=0.5, e2=0.5, seg=28, rings=12).turn(-8, 0, 0).move(0, 1.52, -0.5))
    g.extend(lathe([(0.0, 0.1), (0.07, 0.1), (0.07, 0.76), (0.0, 0.76)], metal, 12, cap0=(0, -1, 0), cap1=(0, 1, 0)))
    for k in range(5):
        a = k * 2 * pi / 5 + 0.3
        ex, ez = 0.5 * sin(a), 0.5 * cos(a)
        g.extend(tube([(0, 0.16, 0), (ex, 0.1, ez)], 0.045, metal, 8, cap0=(-ex, 0, -ez), cap1=(ex, 0, ez)))
        g.extend(sel(0.07, 0.07, 0.07, dark, seg=10, rings=6).move(ex, 0.07, ez))
    g.move(-0.098, 0, 0.175)
    doc = Doc('desk', sheet)
    doc.node('desk', geo=g)
    return doc


def build_sofa():
    """Two-seat sofa. The origin is the floor point just in front of the seat."""
    sheet = Sheet(512, rough=0.9)
    body = sheet.rect(96, 96, '#3f6f66', rough=0.92)
    seat = sheet.rect(96, 96, '#55897a', rough=0.92)
    light = sheet.rect(96, 96, '#6a9d8a', rough=0.92)
    wood = sheet.rect(64, 64, '#8a5a3a', rough=0.6)
    pillow = sheet.rect(64, 64, '#d9825a', rough=0.9)
    blanket = sheet.rect(96, 96, '#f3e3c3', rough=0.95)
    for k in range(8):
        blanket.d.line([(blanket.x + 6 + k * 12, blanket.y), (blanket.x + 6 + k * 12, blanket.y + 95)], fill='#d9c49c', width=3)
    g = Geo()
    g.extend(sel(1.08, 0.2, 0.5, body, e1=0.35, e2=0.35, seg=36, rings=10).move(0, 0.3, -0.55))
    for x in (-0.92, 0.92):
        for z in (-0.93, -0.17):
            g.extend(lathe([(0.0, 0.0), (0.05, 0.0), (0.07, 0.13), (0.0, 0.13)], wood, 10, cap0=(0, -1, 0), cap1=(0, 1, 0)).move(x, 0, z))
    for x in (-0.47, 0.47):
        g.extend(sel(0.46, 0.11, 0.4, seat, e1=0.45, e2=0.45, seg=28, rings=10).move(x, 0.57, -0.5))
        g.extend(sel(0.45, 0.3, 0.12, light, e1=0.5, e2=0.5, seg=28, rings=10).turn(-8, 0, 0).move(x, 1.0, -0.8))
    g.extend(sel(1.04, 0.5, 0.14, body, e1=0.4, e2=0.4, seg=36, rings=12).turn(-6, 0, 0).move(0, 0.96, -0.92))
    for x in (-1.0, 1.0):
        g.extend(sel(0.15, 0.33, 0.5, light, e1=0.5, e2=0.5, seg=24, rings=10).move(x, 0.64, -0.55))
    g.extend(sel(0.26, 0.23, 0.1, pillow, e1=0.7, e2=0.7, seg=20, rings=10).turn(-14, 18, 0).move(-0.62, 0.86, -0.62))
    g.extend(sel(0.26, 0.46, 0.04, blanket, e1=0.4, e2=0.5, seg=20, rings=10).turn(-8, 0, 0).move(0.82, 0.9, -0.7))
    doc = Doc('sofa', sheet)
    doc.node('sofa', geo=g)
    return doc


def build_cup():
    """Mug on the desk; the origin is the middle of the cup."""
    sheet = Sheet(256, rough=0.3)
    body = sheet.rect(96, 96, '#8fd3e6', rough=0.28)
    band = sheet.rect(96, 32, '#fff2ce', rough=0.35)
    water = sheet.rect(64, 64, '#3fa9d6', rough=0.08)
    g = lathe([(0.0, -0.184), (0.14, -0.184), (0.168, -0.16), (0.172, 0.14), (0.166, 0.166), (0.15, 0.166), (0.146, 0.12), (0.0, 0.12)], body, 28, cap0=(0, -1, 0))
    g.extend(lathe([(0.0, 0.12), (0.146, 0.12), (0.146, 0.125), (0.0, 0.125)], water, 28, cap0=(0, -1, 0), cap1=(0, 1, 0)))
    g.extend(lathe([(0.173, -0.06), (0.176, -0.06), (0.176, 0.02), (0.173, 0.02)], band, 28))
    g.extend(tube([(0.15 + 0.15 * cos(radians(a)), 0.085 * sin(radians(a)), 0) for a in range(-100, 101, 25)], 0.026, body, 8, cap0=(-1, 0, 0), cap1=(-1, 0, 0)))
    doc = Doc('cup', sheet)
    doc.node('cup', geo=g)
    return doc


def build_cat():
    """Cat bed with a curled-up orange tabby. The `cat` node is the hotspot
    anchor 1.0 above the floor so the engine marker sits over the cat."""
    sheet = Sheet(512, rough=0.9)
    bed = sheet.rect(96, 96, '#e48550', rough=0.95)
    bed_in = sheet.rect(96, 96, '#ffbc5c', rough=0.95)
    fur = sheet.rect(96, 96, '#f49a3d', rough=0.9)
    stripe = sheet.rect(64, 64, '#c96732', rough=0.9)
    cream = sheet.rect(64, 64, '#fff2ce', rough=0.9)
    dark = sheet.rect(32, 32, '#432321', rough=0.4)
    pink = sheet.rect(32, 32, '#ff9782', rough=0.7)
    white = sheet.rect(32, 32, '#ffffff', rough=0.3)
    g = lathe([(0.0, 0.02), (0.8, 0.02), (0.95, 0.12), (0.97, 0.3), (0.9, 0.34), (0.82, 0.26), (0.6, 0.16), (0.0, 0.14)], bed, 36, cap0=(0, -1, 0), cap1=(0, 1, 0))
    g.extend(lathe([(0.0, 0.15), (0.6, 0.17), (0.82, 0.27), (0.86, 0.3), (0.0, 0.3)], bed_in, 36, cap1=(0, 1, 0)))
    g.scale(1.0, 1.0, 0.77)
    cat = Geo()
    cat.extend(sel(0.568, 0.331, 0.393, fur, seg=28, rings=16).move(0.135, 0.558, -0.054))
    for j in range(3):
        cat.extend(sel(0.09, 0.167, 0.54, stripe, seg=12, rings=8).move(-0.3 + j * 0.36, 0.7, -0.12))
    cat.extend(tube([(0.56, 0.55, 0.025), (0.75, 0.57, 0.165), (0.7, 0.55, 0.385), (0.35, 0.49, 0.51)], 0.1, fur, 10, cap0=(1, 0, 0), cap1=(-1, 0, 0)))
    cat.extend(sel(0.123, 0.104, 0.103, cream, seg=12, rings=8).move(0.36, 0.49, 0.51))
    for x in (-0.44, -0.13):
        cat.extend(sel(0.17, 0.082, 0.143, cream, seg=12, rings=8).move(x, 0.472, 0.391))
    head = Geo()
    head.extend(sel(0.41, 0.324, 0.336, fur, seg=24, rings=14))
    head.extend(sel(0.345, 0.217, 0.178, cream, seg=20, rings=10).move(0, -0.091, 0.175))
    for s in (-1, 1):
        head.extend(lathe([(0.0, -0.1), (0.17, -0.1), (0.0, 0.2)], fur, 4, cap0=(0, -1, 0), cap1=(0, 1, 0)).turn(0, 45, 0).turn(0, 0, -s * 16).move(0.245 * s, 0.253, 0))
        head.extend(lathe([(0.0, -0.06), (0.1, -0.06), (0.0, 0.12)], pink, 4, cap0=(0, -1, 0), cap1=(0, 1, 0)).turn(0, 45, 0).turn(0, 0, -s * 16).move(0.245 * s, 0.245, 0.06))
        head.extend(sel(0.034, 0.06, 0.03, dark, seg=10, rings=6).move(0.15 * s, 0.007, 0.332))
        head.extend(sel(0.055, 0.025, 0.024, pink, seg=10, rings=6).move(0.235 * s, -0.077, 0.29))
        head.extend(sel(0.028, 0.071, 0.04, stripe, seg=10, rings=6).move(0.1 * s, 0.219, 0.22))
    head.extend(sel(0.033, 0.024, 0.016, pink, seg=10, rings=6).move(0, -0.088, 0.35))
    head.turn(-7.5, 24, -5).move(-0.355, 0.717, 0.166)
    cat.extend(head)
    cat.turn(0, 9.7, 0)
    g.extend(cat)
    g.move(0, -1.0, 0)
    doc = Doc('cat', sheet)
    doc.node('cat', pos=(0, 1.0, 0), geo=g)
    return doc


def build_plant():
    """Pot and soil for today's flower; the stem is grown by the renderer.
    The origin is the soil surface and the `flower` node is the anchor."""
    sheet = Sheet(256, rough=0.6)
    pot = sheet.rect(96, 96, '#67b3bf', rough=0.45)
    rim = sheet.rect(64, 64, '#fff2ce', rough=0.5)
    soil = sheet.rect(64, 64, '#6b4226', rough=0.95)
    dark = sheet.rect(32, 32, '#432321', rough=0.4)
    pink = sheet.rect(32, 32, '#ffae97', rough=0.7)
    moss = sheet.rect(32, 32, '#6bb852', rough=0.9)
    pebble = sheet.rect(32, 32, '#c9b79c', rough=0.8)
    g = lathe([(0.0, -0.6), (0.27, -0.6), (0.31, -0.56), (0.4, -0.12), (0.44, -0.1), (0.44, 0.0), (0.4, 0.0), (0.385, -0.03), (0.0, -0.03)], pot, 32, cap0=(0, -1, 0))
    g.extend(lathe([(0.4, -0.1), (0.445, -0.1), (0.465, -0.07), (0.465, -0.03), (0.44, 0.0), (0.385, 0.0), (0.385, -0.03)], rim, 32))
    g.extend(lathe([(0.0, -0.03), (0.39, -0.03), (0.39, -0.015), (0.0, -0.015)], soil, 32, cap1=(0, 1, 0)))
    for s in (-1, 1):
        g.extend(sel(0.025, 0.045, 0.02, dark, seg=10, rings=6).move(0.119 * s, -0.315, 0.352))
        g.extend(sel(0.046, 0.026, 0.024, pink, seg=10, rings=6).move(0.204 * s, -0.378, 0.318))
    g.extend(tube([(-0.045, -0.35, 0.372), (0, -0.375, 0.38), (0.045, -0.35, 0.372)], 0.012, dark, 6, cap0=(-1, 0, 0), cap1=(1, 0, 0)))
    for a, r, tone in ((0.6, 0.25, moss), (2.2, 0.28, pebble), (3.6, 0.24, moss), (5.1, 0.27, pebble)):
        g.extend(sel(0.05, 0.022, 0.04, tone, seg=10, rings=6).move(r * sin(a), -0.008, r * cos(a)))
    doc = Doc('plant', sheet)
    doc.node('flower', geo=g)
    return doc


def build_souvenir():
    """Water-drop keepsake on its stand; the origin is the middle of the drop."""
    sheet = Sheet(256, rough=0.4)
    wood = sheet.rect(64, 64, '#985635', rough=0.6)
    brass = sheet.rect(64, 64, '#e2a93b', rough=0.3, metal=0.8)
    cream = sheet.rect(64, 64, '#fff2ce', rough=0.5)
    crystal = sheet.rect(128, 128, '#29bbdc', rough=0.16, metal=0.2)
    shine = sheet.rect(32, 32, '#f1ffff', rough=0.1)
    g = lathe([(0.0, -0.13), (0.225, -0.13), (0.225, -0.04), (0.0, -0.04)], wood, 28, cap0=(0, -1, 0), cap1=(0, 1, 0))
    g.extend(lathe([(0.0, -0.04), (0.21, -0.04), (0.21, 0.0), (0.0, 0.0)], brass, 28, cap0=(0, -1, 0), cap1=(0, 1, 0)))
    g.extend(lathe([(0.0, 0.0), (0.18, 0.0), (0.18, 0.025), (0.0, 0.025)], cream, 28, cap0=(0, -1, 0), cap1=(0, 1, 0)))
    g.extend(lathe([(0.0, 0.01), (0.105, 0.029), (0.169, 0.08), (0.19, 0.15), (0.184, 0.22), (0.14, 0.29), (0.07, 0.38), (0.017, 0.48), (0.0, 0.512)], crystal, 32, cap0=(0, -1, 0), cap1=(0, 1, 0)))
    g.extend(sel(0.031, 0.061, 0.02, shine, seg=10, rings=6).turn(0, 0, -19.5).move(-0.06, 0.22, 0.16))
    doc = Doc('souvenir', sheet)
    doc.node('souvenir', geo=g)
    return doc


# --- rooms ------------------------------------------------------------------

def paint_floor(rect, base, moon):
    d = rect.d
    x0, y0, w, h = rect.x, rect.y, rect.w, rect.h
    rows = 14
    step = h / rows
    for r in range(rows):
        top, bottom = int(y0 + r * step), int(y0 + (r + 1) * step) - 1
        x = x0 - (r * 97) % 180
        k = 0
        while x < x0 + w:
            length = 240 + ((r * 53 + k * 71) % 5) * 46
            tone = shade(base, (0.0, -0.07, 0.05, -0.03, 0.08, -0.1)[(r * 3 + k * 5) % 6])
            d.rectangle((max(x, x0), top, min(x + length - 2, x0 + w - 1), bottom), fill=tone)
            for g in range(4):
                gy = top + 5 + (g * 17 + r * 7 + k * 3) % max(1, bottom - top - 9)
                gx = max(x, x0) + 8 + (g * 61 + r * 29 + k * 13) % max(1, min(length, x0 + w - max(x, x0)) - 70)
                d.line([(gx, gy), (min(gx + 30 + (g * 7) % 40, x0 + w - 2), gy)], fill=shade(tone, -0.1), width=1)
            if x > x0:
                d.line([(x - 1, top), (x - 1, bottom)], fill=shade(base, -0.32), width=1)
            x += length
            k += 1
        d.line([(x0, bottom + 1), (x0 + w - 1, bottom + 1)], fill=shade(base, -0.32), width=1)
    # Soft contact darkening along the two walls.
    px = rect.sheet.color.load()
    for y in range(y0, y0 + h):
        for x in range(x0, x0 + w):
            k = min(1.0, (x - x0) / 90) * min(1.0, (y - y0) / 70)
            if k < 1:
                px[x, y] = shade(px[x, y], -0.3 * (1 - k))
    rect.gloss(0.5)


def paint_wall(rect, upper, lower, trim, moon):
    d = rect.d
    x0, y0, w, h = rect.x, rect.y, rect.w, rect.h
    px = rect.sheet.color.load()
    for y in range(y0, y0 + h):
        k = (y - y0) / h
        tone = shade(upper, 0.05 - 0.1 * k)
        for x in range(x0, x0 + w):
            px[x, y] = tone
    for y in range(y0 + 30, y0 + h - 150, 28):
        for x in range(x0 + ((y // 28) % 2) * 20 + 10, x0 + w - 4, 40):
            px[x, y] = shade(upper, -0.08)
            px[x + 1, y] = shade(upper, -0.08)
    rail = y0 + h - 135
    d.rectangle((x0, rail, x0 + w - 1, y0 + h - 1), fill=lower)
    for x in range(x0 + 8, x0 + w, 40):
        d.rectangle((x, rail + 20, x + 3, y0 + h - 20), fill=shade(lower, 0.14))
        d.rectangle((x + 4, rail + 20, x + 5, y0 + h - 20), fill=shade(lower, -0.16))
    d.rectangle((x0, rail - 6, x0 + w - 1, rail + 14), fill=trim)
    d.rectangle((x0, rail + 12, x0 + w - 1, rail + 16), fill=shade(lower, -0.3))
    d.rectangle((x0, y0 + h - 18, x0 + w - 1, y0 + h - 1), fill=shade(lower, -0.22))
    d.rectangle((x0, y0, x0 + w - 1, y0 + 16), fill=trim)
    d.rectangle((x0, y0 + 15, x0 + w - 1, y0 + 19), fill=shade(upper, -0.2))
    rect.gloss(0.9)


def paint_view(rect, moon):
    """What is seen through the window: sky, sun or moon, skyline and trees."""
    d = rect.d
    x0, y0, w, h = rect.x, rect.y, rect.w, rect.h
    stops = ((0.0, '#2a2f6e'), (0.4, '#7a4a8c'), (0.7, '#e2737a'), (1.0, '#ffc978')) if not moon else ((0.0, '#0d1233'), (0.5, '#1b2656'), (1.0, '#3b4c8c'))
    for y in range(h):
        t = y / h
        for (a, ca), (b, cb) in zip(stops, stops[1:]):
            if t <= b:
                col = shade(ca, 0.0)
                r1, g1, b1 = ImageColor.getrgb(ca)
                r2, g2, b2 = ImageColor.getrgb(cb)
                k = (t - a) / (b - a)
                col = (int(r1 + (r2 - r1) * k), int(g1 + (g2 - g1) * k), int(b1 + (b2 - b1) * k))
                break
        d.line([(x0, y0 + y), (x0 + w - 1, y0 + y)], fill=col)
    ox, oy = x0 + int(w * 0.66), y0 + int(h * 0.34)
    if moon:
        for i in range(60):
            sx, sy = x0 + (i * 97) % (w - 8) + 4, y0 + (i * 53) % int(h * 0.6)
            d.point((sx, sy), fill='#f4f1d8')
        d.ellipse((ox - 26, oy - 26, ox + 26, oy + 26), fill='#f6f3dc')
        d.ellipse((ox + 6, oy - 24, ox + 34, oy + 8), fill='#1b2656')
    else:
        d.ellipse((ox - 44, oy - 44, ox + 44, oy + 44), fill='#ffd98a')
        d.ellipse((ox - 32, oy - 32, ox + 32, oy + 32), fill='#fff3c4')
    far = '#c98a94' if not moon else '#2c3a70'
    near = '#7d4f78' if not moon else '#18204a'
    lit = '#ffe2a0'
    for i in range(16):
        bx = x0 + i * 34 - 8
        top = y0 + int(h * 0.5) + (i * 23) % 60
        d.rectangle((bx, top, bx + 30, y0 + h - 1), fill=far)
    for i in range(13):
        bx = x0 + i * 42 - 10
        top = y0 + int(h * 0.62) + (i * 31) % 50
        d.rectangle((bx, top, bx + 36, y0 + h - 1), fill=near)
        for wy in range(top + 8, y0 + h - 8, 14):
            for wx in range(bx + 5, bx + 30, 10):
                if (i * 7 + wy * 3 + wx) % 3:
                    d.rectangle((wx, wy, wx + 4, wy + 6), fill=lit if (moon or (i + wy) % 4 == 0) else shade(near, 0.2))
    for i in range(9):
        cx = x0 + i * 62 + 10
        d.ellipse((cx - 34, y0 + h - 46, cx + 34, y0 + h + 20), fill='#3f8f5a' if not moon else '#1f4a44')
        d.ellipse((cx - 22, y0 + h - 58, cx + 22, y0 + h + 10), fill='#5fae62' if not moon else '#2a5c50')
    rect.gloss(0.12)


def potted(sheet_rects, x, y, z, scale, flowers=False):
    """Leafy potted plant; returns geometry placed at (x, y, z)."""
    pot, leaves, soil, paper, gold, stem = sheet_rects
    g = lathe([(0.0, 0.0), (0.18, 0.0), (0.25, 0.38), (0.27, 0.44), (0.0, 0.44)], pot, 18, cap0=(0, -1, 0), cap1=(0, 1, 0))
    g.extend(lathe([(0.0, 0.44), (0.23, 0.44), (0.23, 0.45), (0.0, 0.45)], soil, 18, cap1=(0, 1, 0)))
    for j in range(10):
        a = j * 2.4
        length = 0.22 + (j % 4) * 0.047
        g.extend(sel(0.125, length, 0.085, leaves[j % len(leaves)], seg=10, rings=6).turn(0, 0, -(22 + (j % 3) * 22)).turn(0, a * 57.2958, 0).move(0.17 * sin(a), 0.39 + length * 0.6, 0.17 * cos(a)))
    if flowers:
        for j in range(3):
            fx, fy = (j - 1) * 0.22, 1.02 - abs(j - 1) * 0.14
            g.extend(lathe([(0.0, 0.0), (0.018, 0.0), (0.018, fy - 0.39), (0.0, fy - 0.39)], stem, 6, cap0=(0, -1, 0), cap1=(0, 1, 0)).move(fx, 0.39, 0.1))
            for i in range(6):
                a = i * 1.047
                g.extend(sel(0.072, 0.072, 0.03, paper, seg=8, rings=6).move(fx + 0.105 * sin(a), fy + 0.105 * cos(a), 0.1))
            g.extend(sel(0.082, 0.082, 0.05, gold, seg=8, rings=6).move(fx, fy, 0.13))
    g.scale(scale)
    g.move(x, y, z)
    return g


def build_room(moon):
    """Static room: floor, walls, window, cabinet, shelves, clock, rug and door.

    World frame: Y up, floor centred on the origin, open toward +Z. The door
    anchor sits at the top of the frame because the renderer places its
    hotspot 0.55 above the anchor node.
    """
    sheet = Sheet(2048, rough=0.85)
    theme = dict(wall='#dca98f', wains='#5f9f95', trim='#ffe7b8', floor='#e2aa6a', edge='#c9956f') if not moon else dict(wall='#9fb1c6', wains='#4f8791', trim='#e9e4d4', floor='#c09272', edge='#8fa0b4')
    floor = sheet.rect(1024, 800)
    paint_floor(floor, theme['floor'], moon)
    back = sheet.rect(1024, 480)
    paint_wall(back, theme['wall'], theme['wains'], theme['trim'], moon)
    side = sheet.rect(1024, 480)
    paint_wall(side, theme['wall'], theme['wains'], theme['trim'], moon)
    view = sheet.rect(512, 360)
    paint_view(view, moon)
    edge = sheet.rect(64, 64, theme['edge'], rough=0.85)
    under = sheet.rect(64, 64, shade(theme['floor'], -0.45), rough=0.8)
    cream = sheet.rect(96, 96, '#fff2ce', rough=0.85)
    oak = sheet.rect(96, 96, '#d68b4a', rough=0.6)
    wood_d = sheet.rect(64, 64, '#b27048', rough=0.65)
    shelf = sheet.rect(64, 64, '#efad69', rough=0.6)
    door_c = sheet.rect(96, 96, '#f8cb83', rough=0.6)
    teal = sheet.rect(96, 96, '#399b8a', rough=0.55)
    teal_l = sheet.rect(96, 96, '#54b7a1', rough=0.55)
    teal_d = sheet.rect(64, 64, '#338c7b', rough=0.55)
    dark = sheet.rect(64, 64, '#5a3a2c', rough=0.6)
    ink = sheet.rect(64, 64, '#3a2a26', rough=0.5)
    glass = sheet.rect(64, 64, '#88d9fb', rough=0.1)
    gold = sheet.rect(64, 64, '#ffb52b', rough=0.35, metal=0.6)
    paper = sheet.rect(64, 64, '#fff8df', rough=0.9)
    pink = sheet.rect(64, 64, '#f88974', rough=0.85)
    rug_a = sheet.rect(96, 96, '#fdf0c3', rough=0.95)
    rug_b = sheet.rect(96, 96, '#78b9ac', rough=0.95)
    rug_c = sheet.rect(64, 64, '#ffe6b6', rough=0.95)
    mat = sheet.rect(96, 96, '#e7824d', rough=0.95)
    pot = sheet.rect(64, 64, '#f7935c', rough=0.7)
    soil = sheet.rect(32, 32, '#744930', rough=0.95)
    leaves = [sheet.rect(48, 48, c, rough=0.75) for c in ('#519d47', '#83bd49', '#277f4d', '#71ac3a')]
    stem = sheet.rect(32, 32, '#459758', rough=0.8)
    book = [sheet.rect(32, 64, c, rough=0.8) for c in ('#569f98', '#f88974', '#fff2ce', '#ffb52b', '#8aaa65', '#5281ab', '#fab297')]
    curtain = [sheet.rect(64, 64, c, rough=0.9) for c in ('#ffbb70', '#ffcd89')] if not moon else [sheet.rect(64, 64, c, rough=0.9) for c in ('#8fa6d6', '#a9bbe3')]
    picture = sheet.rect(128, 104)
    picture.d.rectangle((picture.x, picture.y, picture.x + 127, picture.y + 103), fill='#3a2a26')
    picture.d.rectangle((picture.x + 6, picture.y + 6, picture.x + 121, picture.y + 97), fill='#fff8df')
    picture.d.rectangle((picture.x + 12, picture.y + 12, picture.x + 115, picture.y + 89), fill='#90d9e5' if not moon else '#2c3a70')
    dot(picture.d, picture.x + 86, picture.y + 34, 13, '#ffdf5d' if not moon else '#f6f3dc')
    for i, c in enumerate(('#68baa5', '#539d77', '#9bc765')):
        picture.d.ellipse((picture.x + 14 + i * 22, picture.y + 56 + i * 8, picture.x + 78 + i * 22, picture.y + 110), fill=c)
    clock = sheet.rect(96, 96, '#3a2a26', rough=0.6)
    dot(clock.d, clock.x + 48, clock.y + 48, 44, '#fff8df')
    for i in range(12):
        a = i * pi / 6
        dot(clock.d, clock.x + 48 + 36 * sin(a), clock.y + 48 - 36 * cos(a), 2.4, '#3a2a26')
    dot(clock.d, clock.x + 48, clock.y + 48, 4, '#f88974')

    g = Geo()
    # Floor slab and walls (inner faces textured, the rest plain).
    g.extend(box(7.34, 0.5, 6.34, under, faces={'+y': floor}).move(0, -0.25, 0))
    g.extend(box(7.28, 3.8, 0.2, edge, faces={'+z': back}).move(0, 1.9, -3.068))
    side_x, thickness = -3.475, 0.2
    # Terminate inside the posts and keep their caps clear of the wall tops.
    g.extend(box(6.1, 3.8, thickness, edge, faces={'+z': side}).turn(0, 90, 0).move(side_x, 1.9, 0.1))
    g.extend(box(0.3, 3.82, 0.3, cream).move(-3.5, 1.91, -2.95))
    g.extend(box(0.3, 3.82, 0.22, cream).move(3.64, 1.91, -3.05))
    g.extend(box(0.22, 3.82, 0.3, cream).move(-3.55, 1.91, 3.15))
    # Window on the left wall, authored against the wall plane then turned in.
    win = Geo()
    win.extend(quad(3.76, 2.6, view, axis='z').move(0, 2.32, 0.012))
    for a in (-1.85, 0, 1.85):
        win.extend(box(0.12, 2.65, 0.16, cream).move(a, 2.32, 0.08))
    for y in (1.0, 2.65, 3.6):
        win.extend(box(3.82, 0.105, 0.17, cream).move(0, y, 0.085))
    win.extend(box(4.05, 0.14, 0.46, cream).move(0, 0.98, 0.23))
    win.extend(box(4.42, 0.075, 0.075, oak).move(0, 3.72, 0.31))
    for s in (-1, 1):
        win.extend(sel(0.09, 0.09, 0.09, oak, seg=10, rings=6).move(2.24 * s, 3.72, 0.31))
        for j in range(5):
            a = (1.47 + j * 0.142) * s
            win.extend(box(0.23, 2.5 - (j % 2) * 0.06, 0.17, curtain[j % 2]).turn(0, 0, s * (7.4 - j * 1.4)).move(a, 2.4, 0.29 + (j % 2) * 0.064))
    win.extend(potted((pot, leaves, soil, paper, gold, stem), -0.89, 1.055, 0.32, 0.63, True))
    g.extend(win.turn(0, 90, 0).move(side_x + thickness / 2, 0, 0))
    # Cabinet with books, a box, a plant and a framed print.
    cab = Geo()
    for x in (-1, 1):
        cab.extend(box(0.115, 1.88, 0.7, oak).move(x, 1.02, 0))
        for z in (-0.22, 0.22):
            cab.extend(lathe([(0.0, 0.0), (0.07, 0.0), (0.07, 0.24), (0.0, 0.24)], ink, 10, cap0=(0, -1, 0), cap1=(0, 1, 0)).move(x * 0.9, 0, z))
        cab.extend(box(0.95, 0.65, 0.63, door_c).move(0.49 * x, 0.62, 0.04))
        cab.extend(sel(0.061, 0.061, 0.061, ink, seg=10, rings=6).move(0.2 * x, 0.66, 0.37))
    cab.extend(box(2.0, 1.65, 0.05, wood_d).move(0, 1.0, -0.32))
    for y in (0.22, 1.02, 1.95):
        cab.extend(box(2.22, 0.13, 0.77, shelf).move(0, y, 0))

    def books(geo, x, y, z, n):
        for i in range(n):
            h = 0.39 + ((i * 13) % 6) * 0.039
            b = box(0.125, h, 0.36, book[i % 7]).move(x + i * 0.128, y + h / 2, z)
            b.extend(box(0.094, 0.025, 0.008, paper).move(x + i * 0.128, y + h - 0.075, z + 0.182))
            geo.extend(b)

    books(cab, -0.86, 1.085, 0.08, 7)
    cab.extend(box(0.65, 0.42, 0.51, teal).move(0.52, 1.31, 0.03))
    cab.extend(box(0.69, 0.06, 0.53, teal_l).move(0.52, 1.53, 0.03))
    cab.extend(box(0.24, 0.1, 0.012, cream).move(0.52, 1.36, 0.3))
    cab.extend(potted((pot, leaves, soil, paper, gold, stem), 0.62, 2.02, 0.02, 0.96, True))
    cab.extend(box(1.12, 0.92, 0.09, ink, faces={'+z': picture}).move(-0.38, 2.34, 0))
    cab.scale(0.87)
    g.extend(cab.move(0.48, 0, -2.52))
    # Wall shelf, vine, prints, notes, clock and bunting.
    g.extend(box(2.85, 0.12, 0.51, oak).move(-1.71, 2.82, -2.66))
    books(g, -2.08, 2.88, -2.65, 5)
    g.extend(potted((pot, leaves, soil, paper, gold, stem), -2.78, 2.88, -2.61, 0.83))
    for j in range(12):
        g.extend(sel(0.091, 0.149, 0.036, leaves[j % 2], seg=8, rings=6).turn(0, 0, sin(j * 2) * 57.3).move(-2.83 + 0.09 * cos(j * 2), 2.83 - j * 0.115, -2.37))
    g.extend(box(0.83, 0.68, 0.07, ink, faces={'+z': picture}).move(-0.81, 3.2, -2.93))
    g.extend(box(1.09, 0.89, 0.09, ink, faces={'+z': picture}).move(-2.04, 1.91, -2.9))
    for j in range(3):
        x, y = -1.21 + j * 0.36, 2.0 + (j % 2) * 0.24
        g.extend(box(0.31, 0.39, 0.037, (pink, cream, gold)[j]).turn(0, 0, 6.9 - j * 6.9).move(x, y, -2.93))
        g.extend(sel(0.034, 0.034, 0.034, ink, seg=8, rings=6).move(x, y + 0.15, -2.9))
    g.extend(lathe([(0.0, 0.0), (0.47, 0.0), (0.47, 0.11), (0.0, 0.11)], ink, 32, cap0=(0, 0, -1), cap1=(0, 0, 1)).turn(90, 0, 0).move(1.0, 3.15, -2.96))
    g.extend(quad(0.66, 0.66, clock).move(1.0, 3.15, -2.845))
    g.extend(box(0.046, 0.215, 0.037, ink).turn(0, 0, 60).move(1.09, 3.2, -2.815))
    g.extend(box(0.03, 0.301, 0.028, ink).turn(0, 0, -40).move(1.1, 3.26, -2.8))
    g.extend(tube([(1.6, 3.62, -2.9), (2.1, 3.42, -2.9), (2.6, 3.27, -2.9), (3.1, 3.34, -2.9), (3.58, 3.48, -2.9)], 0.012, ink, 6))
    for i in range(5):
        x = 1.78 + i * 0.39
        y = 3.27 + 0.9 * (x - 2.6) ** 2
        g.extend(box(0.234, 0.234, 0.04, (gold, pink, cream, teal, pink)[i]).turn(0, 0, 45).move(x, y - 0.14, -2.89))
    # Floor plant, doormat and rug.
    g.extend(potted((pot, leaves, soil, paper, gold, stem), 1.28, 0, -1.72, 1.15))
    g.extend(box(1.74, 0.045, 0.82, mat).move(2.55, 0.024, -2.06))
    for x in (1.89, 3.21):
        g.extend(box(0.06, 0.012, 0.77, cream).move(x, 0.052, -2.06))
    g.extend(lathe([(0.0, 0.0), (2.03, 0.0), (2.03, 0.034), (0.0, 0.034)], rug_a, 72, cap1=(0, 1, 0)).move(0.06, 0.004, 0.62))
    g.extend(lathe([(0.0, 0.0), (1.94, 0.0), (1.94, 0.021), (0.0, 0.021)], rug_b, 72, cap1=(0, 1, 0)).move(0.06, 0.038, 0.62))
    for radius in (1.69, 1.79):
        g.extend(lathe([(radius - 0.03, 0.0), (radius + 0.03, 0.0), (radius + 0.03, 0.012), (radius - 0.03, 0.012)], rug_c, 72, cap1=(0, 1, 0)).move(0.06, 0.059, 0.62))
    doc = Doc('room-moon' if moon else 'room-sunset', sheet)
    doc.node('room', geo=g)
    doc.node('desk', pos=(-0.63, 0, -0.46))
    # Door: frame, leaf, porthole and knob, hung under the hotspot anchor.
    door = Geo()
    door.extend(box(1.84, 2.92, 0.3, ink).move(0, 1.46, -0.04))
    door.extend(box(1.74, 2.9, 0.16, door_c).move(0, 1.45, 0.08))
    door.extend(box(1.52, 2.72, 0.06, cream).move(0, 1.37, 0.17))
    door.extend(box(1.84, 0.09, 0.46, oak).move(0, 0.045, 0.21))
    door.extend(box(1.5, 2.64, 0.12, teal).move(0, 1.4, 0.2))
    for j in range(5):
        door.extend(box(0.28, 2.54, 0.02, teal_l).move(-0.6 + j * 0.3, 1.4, 0.265))
    door.extend(box(1.26, 0.78, 0.05, teal_d).move(0, 0.62, 0.27))
    door.extend(box(1.14, 0.66, 0.04, teal_l).move(0, 0.62, 0.3))
    door.extend(lathe([(0.0, 0.0), (0.425, 0.0), (0.425, 0.05), (0.0, 0.05)], glass, 28, cap0=(0, 0, -1), cap1=(0, 0, 1)).turn(90, 0, 0).move(0, 1.98, 0.27))
    door.extend(lathe([(0.36, 0.0), (0.42, 0.0), (0.42, 0.065), (0.36, 0.065)], cream, 28).turn(90, 0, 0).move(0, 1.98, 0.3))
    door.extend(box(0.055, 0.81, 0.05, cream).move(0, 1.98, 0.34))
    door.extend(box(0.81, 0.055, 0.05, cream).move(0, 1.98, 0.34))
    door.extend(sel(0.124, 0.124, 0.056, ink, seg=12, rings=8).move(0.54, 1.23, 0.3))
    door.extend(sel(0.095, 0.095, 0.095, gold, seg=12, rings=8).move(0.54, 1.23, 0.37))
    doc.node('door', pos=(2.55, 2.63, -2.79))
    doc.node('door_leaf', 'door', pos=(0, -2.63, 0), geo=door)
    return doc
