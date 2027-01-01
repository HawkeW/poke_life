"""Deterministic original assets for the official pack; no concept image is embedded or sampled.

Run: python apps/desktop/tools/make-appearance.py (Pillow 12).
Writes the A1 coarse pixel art, the A2 fine pixel art (pixel_a2.py), the 3D
GLB models (models3d.py, glbkit.py), manifest.json and officialManifest.ts.
"""
from pathlib import Path
import hashlib
import json
import sys
from PIL import Image, ImageDraw

sys.dont_write_bytecode = True  # keep the tools directory free of __pycache__
sys.path.insert(0, str(Path(__file__).resolve().parent))
import models3d
import pixel_a2

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'apps/desktop/public/packs/official'
MODELS = OUT / 'models'
OUT.mkdir(parents=True, exist_ok=True)
MODELS.mkdir(parents=True, exist_ok=True)

def room(style, moon):
    """Room backgrounds. A1 keeps the coarse grid; A2 is painted at 960x540."""
    if style == 'a2':
        file = f'a2-{"moon" if moon else "sunset"}.png'
        pixel_a2.paint_room(moon).save(OUT / file)
        front = f'a2-{"moon" if moon else "sunset"}-front.png'
        pixel_a2.paint_front(moon).save(OUT / front)
        return file, [960, 540], front
    s = 1
    W,H = 480*s,270*s
    im = Image.new('RGB', (W,H))
    d = ImageDraw.Draw(im)
    def r(a, c, outline=None): d.rectangle(tuple(int(v*s) for v in a), c, outline, width=s)
    def line(a,c,width=1): d.line(tuple(int(v*s) for v in a),c,width*s)
    wall = '#b0b8bb' if moon else '#bb8b79'
    r((0,0,480,270), wall)
    r((0,185,480,270), '#71565a' if moon else '#aa6743')
    r((0,181,480,188), '#5e4850' if moon else '#7c4935')
    for y in range(193,270,15):
        line((0,y,480,y),'#987078' if moon else '#c68b57')
        for x in range((y//15%2)*36,480,72): line((x,y,x,y+15),'#604c55' if moon else '#8a533c')
    # Window and distant city; deterministic skyline.
    r((126,20,355,161),'#62433d')
    for y in range(24,154):
        t=(y-24)/130
        color=(int(68+45*t),int(81+25*t),int(125+22*t)) if moon else (int(185+68*t),int(116+79*t),int(139-12*t))
        r((130,y,351,y+1),color)
    d.ellipse((int(287*s),int(63*s),int(304*s),int(80*s)), fill='#f7e9b0' if moon else '#ffe6a4')
    for i in range(18):
        x=131+i*13; top=96+(i*19%31)
        r((x,top,x+11,153),'#5f667f' if moon else '#a06d85')
        for yy in range(top+4,153,9):
            for xx in range(x+3,x+10,5): r((xx,yy,xx+1,yy+2),'#e7ce94' if (i+yy)%3 else '#c3929a')
    for x in (130,239,348): r((x,23,x+3,156),'#6c4941')
    r((122,156,359,163),'#d3a17a')
    r((125,15,355,25),'#7c564e')
    for y in (16,20): line((126,y,355,y),'#d2a68d')
    # Shelves, books and plants.
    for yy in (48,91):
        r((8,yy,101,yy+4),'#654b40')
        for i in range(10):
            xx=11+i*8; height=16+i*7%13
            r((xx,yy-height,xx+5,yy-1),['#8f574a','#718b83','#c29e6c','#6a7283'][i%4])
            line((xx+2,yy-height+3,xx+2,yy-4),'#d0bba1')
    def plant(x,y):
        r((x-5,y,x+6,y+10),'#b97551')
        for a,b in ((-8,-10),(0,-15),(8,-9),(-5,-4),(5,-3)):
            r((x+a-4,y+b,x+a+3,y+b+6),'#55734b')
            line((x+a-2,y+b,x+a+2,y+b+2),'#99a45b')
    plant(109,148);plant(343,149);plant(426,57)
    r((388,67,474,71),'#69503e')
    r((452,45,463,64),'#f5ce80')
    r((451,42,464,46),'#674d40')
    # Picture frame.
    r((373,25,402,56),'#694b41');r((376,28,399,53),'#e3c6a0');r((378,30,397,51),'#797b98')
    r((379,43,396,50),'#c49693');r((383,38,390,43),'#e8bc88')
    # Rug, sofa, chair and desk. Their occlusion rectangles are in manifest.
    r((252,224,466,257),'#c09b7d')
    for x in range(258,460,13): r((x,227,x+5,253),'#71877d' if x%2 else '#c7745e')
    r((347,211,352,232),'#513e37');r((453,211,459,232),'#513e37')
    r((339,141,467,207),'#314f4c','#273e3d')
    r((344,144,400,183),'#577468','#2e4f48');r((403,144,460,183),'#577468','#2e4f48')
    r((339,185,467,212),'#446959','#2c4b43')
    r((346,188,399,205),'#5e8069');r((403,188,460,205),'#5e8069')
    r((333,172,345,208),'#668369','#2c4b43');r((461,172,474,208),'#668369','#2c4b43')
    r((351,160,374,184),'#b27052','#87513f')
    r((425,145,447,198),'#dac5a1')
    for x in range(427,447,4): line((x,146,x,207),'#b6a087')
    # Desk chair behind character.
    r((61,148,82,185),'#415b55','#2e4240');r((58,182,91,191),'#587065','#304743')
    r((73,192,77,218),'#3b3e3d');line((55,220,93,220),'#3b3e3d',3)
    for x in (54,89):r((x,219,x+5,224),'#302f36')
    # Desk front.
    r((23,172,139,178),'#d19a60','#714b37')
    r((26,179,56,230),'#a57046','#714b37')
    for y in (183,199,216):line((29,y,53,y),'#dbad70');r((43,y+4,49,y+5),'#654b3b')
    r((130,178,136,230),'#79513c')
    # Laptop, mug, lamp.
    r((91,149,118,169),'#393c49');r((94,152,115,166),'#91a4ad')
    for y in range(155,165,3):line((96,y,111,y),'#d0d6ca')
    r((85,169,121,172),'#5c5d62');r((121,163,126,171),'#e0ca9b')
    line((37,168,42,135),'#3f4240',3);line((42,135,62,127),'#3f4240',3)
    r((57,127,69,134),'#d0a663');r((32,168,47,171),'#48443c')
    # Foreground plant and orange cat.
    plant(13,219)
    r((290,215,313,226),'#bd8051');r((306,207,316,219),'#d6995a')
    r((307,204,309,210),'#d6995a');r((314,204,316,210),'#d6995a')
    r((310,212,311,213),'#393438');line((290,219,282,214),'#a66a43',3)
    file=f'{style}-{"moon" if moon else "sunset"}.png'
    im.save(OUT/file)
    return file,[W,H],None

def person(style, alternate):
    """Articulated original silhouettes: A1 on the coarse grid, A2 from the fine pixel rig."""
    if style == 'a2':
        file = f'a2-{"river" if alternate else "sunny"}.png'
        pixel_a2.person_sheet(alternate).save(OUT / file)
        return file, [96, 128]
    s = 1
    W,H=48*s,64*s
    sheet=Image.new('RGBA',(W*4,H*11))
    ink='#322b32'; skin='#d49b79' if alternate else '#efb58f'
    hair='#302d3b' if alternate else '#4b302a'
    light_hair='#6e5a73' if alternate else '#926047'
    cloth='#92b7bc' if alternate else '#edbd52'
    shade='#587e8c' if alternate else '#bf8430'
    for row in range(11):
      for f in range(4):
        im=Image.new('RGBA',(W,H)); d=ImageDraw.Draw(im)
        bob=(f%2)*.5 if row in (0,1,4,5) else 0
        def poly(points,c,outline=ink):
          pts=[(round(x*s),round((y+bob)*s)) for x,y in points]
          d.polygon(pts,fill=c)
          if outline:d.line(pts+[pts[0]],fill=outline,width=s)
        def line(points,c,width=1):d.line([(round(x*s),round((y+bob)*s)) for x,y in points],fill=c,width=max(1,round(width*s)))
        def rect(a,c):d.rectangle(tuple(round(v*s) for v in a),fill=c)
        curled=row in (4,5)
        seated=row in (2,3)
        stride=[-5,0,5,0][f] if row==1 else 0
        if curled:
          # Side-lying head on hands, curved back and folded knees on cushion.
          poly([(19,38),(26,34),(34,37),(38,43),(34,49),(25,48),(18,44)],cloth)
          poly([(31,45),(39,43),(43,47),(39,54),(29,55),(26,52),(34,49)],'#354f59')
          line([(36,46),(39,48),(35,52),(29,53)],'#70888a')
          poly([(29,52),(32,54),(32,58),(25,59),(22,57),(24,53)],'#b0524c')
          line([(23,57),(31,57)],'#fff0d3',2)
          poly([(18,39),(22,41),(22,45),(13,45),(10,43),(13,40)],cloth)
          poly([(11,39),(19,40),(20,44),(14,46),(9,43)],skin)
          poly([(8,32),(15,30),(21,34),(22,39),(19,43),(11,42),(7,38)],skin)
          poly([(6,33),(10,29),(17,29),(20,31),(23,31),(22,35),(20,37),(17,34),(16,38),(12,36),(10,40),(6,38)],hair)
          line([(13,39),(16,40)],ink)
          line([(24,39),(29,40),(32,43)],'#ffe0a0' if not alternate else '#c7dce0')
        else:
          # Legs use distinct knee bends instead of sliding rectangular columns.
          if seated:
            poly([(15,42),(24,42),(32,45),(34,54),(30,58),(27,56),(27,49),(17,49)],'#344c55')
            poly([(18,45),(24,46),(24,55),(20,59),(16,57)],'#405b62')
            legs=[(18,58),(31,58)]
          else:
            poly([(15,41),(24,42),(22+stride,51),(18+stride,58),(13+stride,57),(15+stride,49)],'#344c55')
            poly([(23,42),(29,41),(30-stride,49),(31-stride,57),(26-stride,59),(24-stride,51)],'#405b62')
            line([(18,45),(18+stride,52),(15+stride,55)],'#6a8381')
            line([(26,45),(27-stride,51),(28-stride,56)],'#748d8a')
            legs=[(15+stride,58),(28-stride,58)]
          for x,y in legs:
            poly([(x-2,y-2),(x+3,y-2),(x+5,y),(x+9,y+1),(x+9,y+4),(x-3,y+4),(x-4,y+2)],'#af4c48')
            line([(x-3,y+3),(x+8,y+3)],'#ffefd3',1.5)
            for k in range(3):line([(x+1+k,y),(x+3+k,y+.5)],'#f4dfc8',.5)
          # Hood, tapered torso, pocket, hem and fabric folds.
          poly([(15,26),(21,23),(27,25),(30,29),(29,40),(26,44),(16,43),(13,38)],cloth)
          poly([(15,26),(18,23),(25,24),(27,27),(21,30),(16,29)],shade)
          line([(17,27),(20,28),(24,27)],'#ffe2a3' if not alternate else '#c5d9db')
          poly([(19,35),(25,34),(27,38),(24,40),(18,39)],shade, None)
          line([(16,40),(20,41),(27,40)],shade)
          line([(20,29),(20,33)],'#f4e5be');line([(24,29),(24,33)],'#f4e5be')
          # Far and near arms, articulated at elbow, with visible hands.
          if seated:
            poly([(27,28),(30,31),(31,35),(37,36),(37,39),(28,39),(25,34)],cloth)
            poly([(36,36),(41,36+(f%2)),(42,38),(40,40),(35,39)],skin)
            poly([(15,28),(18,30),(17,36),(25,37),(25,40),(14,39),(12,35)],shade)
            poly([(24,37),(30,37+(f%2)),(31,39),(28,40),(23,40)],skin)
          elif row in (7,8,9):
            arm_y=12+(f%2)*3
            poly([(27,28),(30,27),(33,18),(31,arm_y),(35,arm_y-1),(37,19),(33,31),(29,34)],cloth)
            poly([(31,arm_y),(30,arm_y-4),(32,arm_y-7),(36,arm_y-6),(37,arm_y-3),(35,arm_y)],skin)
            if row in (8,9):
              poly([(15,28),(12,29),(8,20),(9,arm_y),(13,arm_y),(12,20),(18,29)],shade)
              poly([(9,arm_y),(7,arm_y-4),(9,arm_y-7),(13,arm_y-6),(14,arm_y-3),(13,arm_y)],skin)
            else:
              poly([(15,28),(17,31),(14,41),(10,42),(9,38),(12,30)],shade)
              poly([(10,41),(14,41),(14,46),(11,48),(8,45)],skin)
          elif row==6:
            poly([(27,28),(30,29),(31,26),(28,22),(30,19),(34,24),(35,29),(31,35),(27,34)],cloth)
            poly([(28,22),(27,19),(30,17),(33,19),(32,23)],skin)
            poly([(29,16),(34,16),(34,22),(30,22)],'#a8d0d5')
            poly([(14,28),(17,31),(15,41),(11,43),(9,39),(11,31)],shade)
          else:
            swing=stride*.45
            poly([(14,28),(18,31),(16-swing,38),(13-swing,43),(9-swing,41),(11-swing,35)],shade)
            poly([(10-swing,41),(14-swing,42),(13-swing,46),(10-swing,48),(8-swing,45)],skin)
            poly([(27,28),(30,30),(32+swing,37),(34+swing,40),(31+swing,43),(28+swing,39),(25,33)],cloth)
            poly([(31+swing,41),(35+swing,41),(36+swing,45),(33+swing,47),(30+swing,45)],skin)
          # Neck and face; stepped curls make the two hair silhouettes distinct.
          poly([(20,21),(25,21),(25,26),(21,27),(18,24)],skin)
          poly([(16,10),(23,8),(29,12),(29,16),(32,18),(30,21),(27,24),(20,23),(16,19)],skin)
          poly([(12,9),(16,6),(20,5),(20,2),(24,3),(23,6),(28,7),(31,10),(29,14),(26,12),(24,15),(21,11),(19,16),(17,15),(16,20),(12,18),(13,15),(10,14)],hair)
          if alternate:
            poly([(12,11),(16,12),(16,21),(18,26),(13,25),(10,21)],hair)
          line([(14,10),(18,8),(22,8)],light_hair)
          line([(23,9),(27,10),(28,12)],light_hair)
          line([(26,15),(28,15)],ink)
          rect((27,16,28,18),ink)
          line([(28,21),(30,20)],'#a45c4c')
          line([(19,18),(21,17),(21,20)],'#b87960')
        sheet.paste(im,(f*W,row*H))
    file=f'{style}-{"river" if alternate else "sunny"}.png'
    sheet.save(OUT/file)
    return file,[W,H]

# The manifest is versioned and shared by every renderer. The common slots name
# their 2D occlusion rectangle and their 3D placement; every 3D slot now points
# at a GLB file, and the procedural adapters stay available to external packs.
CLIPS = ('idle','walk','sit','work','rest','sleep','drink','wave','yay','stretch','cat')
# Clip length in seconds and declared frame rate, matching the GLB keyframes.
CLIP_TIMES = dict(idle=(4, 3), walk=(0.6667, 6), sit=(4, 3), work=(1, 3), rest=(4, 3), sleep=(6, 3),
                  drink=(2, 3), wave=(1.2, 3), yay=(0.8, 6), stretch=(3.2, 3), cat=(1.2, 3))
def furniture(id, kind, anchor, occludes, rect, model, position, node, rotation=None):
    three = dict(file=f'models/{model}.glb', position=position, node=node)
    if rotation:
        three['rotation'] = rotation
    return dict(id=id, kind=kind, anchor=anchor, occludes=occludes, renderers={'2d': dict(rect=rect), '3d': three})

FURNITURE = [
    furniture('official.desk', 'desk', [.16,.734], True, [.048,.637,.245,.03], 'desk', [-0.63,0,-0.46], 'desk', [0,0.46,0]),
    furniture('official.sofa', 'sofa', [.82,.8], True, [.706,.715,.27,.07], 'sofa', [2.5,0,0.4], 'sofa'),
    furniture('official.cup', 'cup', [.16,.7], False, [0,0,0,0], 'cup', [1.57,1.48,0.63], 'cup'),
    furniture('official.cat', 'cat', [.72,.83], False, [0,0,0,0], 'cat', [2.59,0,1.05], 'cat'),
    furniture('official.flower', 'plant', [.71,.53], False, [0,0,0,0], 'plant', [-2.45,0.6,2.12], 'flower', [0,0.74,0]),
    furniture('official.souvenir', 'souvenir', [.375,.61], False, [0,0,0,0], 'souvenir', [-0.06,1.42,1.49], 'souvenir'),
]
ANCHORS = dict(idle=[.49,.85], walk=[.49,.85], sit=[.16,.734], work=[.16,.734], rest=[.82,.8], sleep=[.82,.8])

def file_entry(name):
    path = OUT / name
    return dict(path=name, sha256=hashlib.sha256(path.read_bytes()).hexdigest(), bytes=path.stat().st_size,
                mime='model/gltf-binary' if name.endswith('.glb') else 'image/png')

def write_model(name, doc):
    (MODELS / f'{name}.glb').write_bytes(doc.write())
    return f'models/{name}.glb'

people = {}
sprites=[]
for alternate in (False,True):
    who = 'river' if alternate else 'sunny'
    people[who] = write_model(f'person-{who}', models3d.build_person(who))
for style in ('a1','a2'):
    for alternate in (False,True):
        who = 'river' if alternate else 'sunny'
        file,frame=person(style,alternate)
        sprites.append(dict(
            person=f'official.{who}',
            style=f'official.{style}',
            body='human.standard',
            renderers={
                '2d': dict(file=file, frame=frame, columns=4, rows=11, transparent=True,
                           directions=['right'], mirrorLeft=True, anchor=[.5,.97], seat=[.5,.72],
                           clips={a: dict(row=i, frames=4, fps=6 if a=='walk' else 3) for i,a in enumerate(CLIPS)}),
                '3d': dict(file=people[who],
                           clips=[dict(name=a, start=0.0, end=CLIP_TIMES[a][0], fps=CLIP_TIMES[a][1]) for a in CLIPS],
                           nodes={'root':[.5,1], 'head':[.5,.92]}),
            }))
rooms=[]
for moon in (False,True):
    theme = 'moon' if moon else 'sunset'
    room_model = write_model(f'room-{theme}', models3d.build_room(moon))
    variants=[]
    for style in ('a1','a2'):
        file,size,front=room(style,moon)
        two = dict(file=file, size=size)
        if front:
            two['layers'] = [dict(id=f'official.a2.{theme}.front', file=front, size=size, order='front')]
        variants.append(dict(style=f'official.{style}', body='human.standard', renderers={
            '2d': two,
            '3d': dict(file=room_model, nodes={'root':[.5,.5], 'door':[.92,.78], 'desk':[.16,.73]}),
        }))
    rooms.append(dict(id=f'official.{theme}', name='月光公寓' if moon else '夕阳公寓',
        anchors=ANCHORS, furniture=FURNITURE, variants=variants))
for item in FURNITURE:
    write_model(item['renderers']['3d']['file'].split('/')[-1][:-4], getattr(models3d, 'build_' + item['kind'].replace('plant', 'plant'))())

files = sorted({s['renderers']['2d']['file'] for s in sprites}
               | {v['renderers']['2d']['file'] for r in rooms for v in r['variants']}
               | {l['file'] for r in rooms for v in r['variants'] for l in v['renderers']['2d'].get('layers', [])}
               | {s['renderers']['3d']['file'] for s in sprites}
               | {v['renderers']['3d']['file'] for r in rooms for v in r['variants']}
               | {f['renderers']['3d']['file'] for r in rooms for f in r['furniture']})
manifest = dict(
    schemaVersion=2,
    id='official.home',
    version='1.0.0',
    name='另一个自己 · 官方小屋',
    license='Original Poke Life artwork; repository license',
    styles=[dict(id='official.a1', name='A1 经典粗像素', scale='coarse'), dict(id='official.a2', name='A2 精致像素', scale='fine')],
    people=[dict(id='official.sunny', name='晴 · 棕发黄卫衣', body='human.standard', identity='official.human'),
            dict(id='official.river', name='川 · 深发蓝外套', body='human.standard', identity='official.human')],
    interactions=[
        dict(id='official.drink', kind='drink', label='喝水', slot='official.cup', anchor=[.16,.7]),
        dict(id='official.cat', kind='cat', label='摸摸小橘', slot='official.cat', anchor=[.72,.83]),
        dict(id='official.exit', kind='exit', label='出门', slot='official.office', anchor=[.93,.9], node='door'),
        dict(id='official.souvenir', kind='souvenir', label='查看水滴摆件', slot='official.souvenir', anchor=[.375,.61]),
        dict(id='official.flower', kind='flower', label='今日小花', slot='official.flower', anchor=[.71,.53]),
        dict(id='official.person', kind='person', label='小满', anchor=[.49,.85]),
    ],
    slots=dict(scene=[dict(id='official.office', kind='room'), dict(id='official.planet', kind='planet')],
               furniture=[dict(id=f['id'], kind=f['kind']) for f in FURNITURE]),
    sprites=sprites, rooms=rooms,
    files=[file_entry(name) for name in files],
)
text=json.dumps(manifest,ensure_ascii=False,indent=2,sort_keys=False)+'\n'
(OUT/'manifest.json').write_text(text,encoding='utf8',newline='\n')
(ROOT/'packages/game-renderer/src/officialManifest.ts').write_text('// Generated by apps/desktop/tools/make-appearance.py; do not edit.\nexport const officialManifest = '+text,encoding='utf8',newline='\n')
print('Generated two A1 and two A2 spritesheets, four room backgrounds, two foreground layers, ten GLB models and one versioned manifest.')
