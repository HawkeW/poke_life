"""Deterministic original pixel assets; no concept image is embedded or sampled.
Run: python apps/desktop/tools/make-appearance.py (Pillow 12).
"""
from pathlib import Path
import json
import math
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT / 'apps/desktop/public/packs/official'
OUT.mkdir(parents=True, exist_ok=True)

def person(style, alternate):
    scale = 1 if style == 'a1' else 2
    w, h = 48 * scale, 64 * scale
    sheet = Image.new('RGBA', (w * 4, h * 11))
    for row in range(11):
        for frame in range(4):
            im = Image.new('RGBA', (48, 64))
            d = ImageDraw.Draw(im)
            hair = '#342b39' if alternate else '#57382d'
            shirt = '#8badb7' if alternate else '#efbc50'
            shade = '#5b798c' if alternate else '#c68932'
            skin = '#c59172' if alternate else '#efb28c'
            edge = '#352f39'
            seated = row in (2, 3)
            sleeping = row == 5
            bob = (frame % 2) if row in (0, 1) else 0
            def box(rect, fill, outline=None):
                x1, y1, x2, y2 = rect
                d.rectangle((x1, y1+bob, x2, y2+bob), fill, outline)
            # Human proportions: hair, face and neck distinct from hoodie and hands.
            if alternate:
                box((14, 6, 30, 29), hair)
                box((12, 13, 16, 31), hair)
            box((15, 8, 29, 23), skin, edge)
            box((13, 6, 28, 13), hair)
            box((12, 10, 17, 18), hair)
            box((17, 5, 24, 7), hair)
            box((18, 12, 20, 16), hair)
            box((27, 14, 30, 18), skin)
            box((26, 14, 27, 15), edge)
            if row in (4, 5):
                box((25, 15, 28, 15), edge)
            box((27, 20, 29, 20), '#a6534c')
            box((20, 23, 24, 26), skin, edge)
            box((13, 27, 29, 43), shirt, edge)
            box((14, 25, 26, 28), shade, edge)
            box((16, 29, 18, 33), '#f9e7ad')
            box((23, 29, 24, 33), '#f9e7ad')
            box((20, 36, 27, 40), shade)
            box((14, 40, 29, 43), shade)
            if seated:
                box((15, 44, 32, 49), '#344a52', edge)
                box((28, 48, 33, 57), '#344a52', edge)
                box((27, 57, 37, 60), '#a9524f', edge)
                box((27, 60, 38, 61), '#f6e7c7')
                box((26, 32, 30, 38), shirt, edge)
                box((29, 36 + frame % 2, 39, 39 + frame % 2), skin, edge)
            else:
                stride = [0, 3, 0, -3][frame] if row == 1 else 0
                box((14+stride, 44, 20+stride, 56), '#344a52', edge)
                box((24-stride, 44, 29-stride, 56), '#344a52', edge)
                box((14+stride, 54, 20+stride, 56), '#7e9b9b')
                box((24-stride, 54, 29-stride, 56), '#7e9b9b')
                for x in (12+stride, 23-stride):
                    box((x, 57, x+10, 60), '#ad4e49', edge)
                    box((x, 60, x+11, 61), '#fff0d2')
                    box((x+5, 57, x+7, 58), '#fff0d2')
                swing = [0, 2, 0, -2][frame] if row == 1 else 0
                box((10-swing, 29, 14-swing, 42), shade, edge)
                box((10-swing, 42, 14-swing, 46), skin, edge)
                box((29+swing, 29, 33+swing, 42), shirt, edge)
                box((29+swing, 42, 33+swing, 46), skin, edge)
            if row >= 6:
                # Distinct legacy reactions: lifted cup, waving hand, two raised
                # arms, stretching arms, and a lowered hand toward the cat.
                im.paste((0,0,0,0),(8,27,15,48))
                im.paste((0,0,0,0),(30,27,37,48))
                if row == 6:
                    box((10,29,14,42),shade,edge)
                    box((29,23,33,34),shirt,edge)
                    box((27,20,32,25),skin,edge)
                    box((29,17,34,22),'#9ac7ce',edge)
                elif row in (7,8,9):
                    raised = 12+(frame%2)*3
                    box((29,raised,34,31),shirt,edge)
                    box((29,raised-4,34,raised),skin,edge)
                    if row in (8,9):
                        box((8,raised,14,31),shade,edge)
                        box((8,raised-4,14,raised),skin,edge)
                    else: box((9,29,14,44),shade,edge)
                else:
                    box((10,29,14,43),shade,edge)
                    box((29,32,34,46),shirt,edge)
                    box((32,44,38,48),skin,edge)
            if sleeping:
                im = im.rotate(90, expand=False).transpose(Image.Transpose.FLIP_LEFT_RIGHT)
            im = im.resize((w, h), Image.Resampling.NEAREST)
            # A2 has extra fine-grid hair, fabric highlights and visible stitching.
            if scale == 2:
                d2 = ImageDraw.Draw(im)
                if not sleeping:
                    for x, y in ((29, 17), (33, 14), (39, 13), (46, 14), (51, 20)):
                        d2.line((x, y+2*bob, x+5, y+2*bob-1), fill='#9a6a4c' if not alternate else '#726071')
                    d2.line((31, 58+2*bob, 31, 78+2*bob), fill='#ffe1a0' if not alternate else '#c6d9d3')
                    d2.line((34, 84+2*bob, 55, 84+2*bob), fill='#b27c36' if not alternate else '#526e83')
                    d2.point((52, 30+2*bob), fill='#fff4dc')
            sheet.paste(im, (frame*w, row*h))
    file = f'{style}-{"river" if alternate else "sunny"}.png'
    sheet.save(OUT/file)
    return file, [w, h]

def room(style, moon):
    s = 1 if style == 'a1' else 2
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
    if s==2:
        # Fine pixel texturing is authored on the finer grid, never blurred.
        for y in range(188*s,H,4):
            for x in range(0,W,17):
                if (x*13+y*7)%5==0: d.line((x,y,x+8,y),fill='#bc895b' if not moon else '#8b6e78')
        for y in range(147*s,205*s,4):
            for x in range(346*s,460*s,7):
                if (x+y)%3==0:d.point((x,y),fill='#749177')
        for x in range(130*s,350*s,9): d.line((x,163*s,x+27,185*s),fill='#d3a17e' if not moon else '#b5b7b2')
    file=f'{style}-{"moon" if moon else "sunset"}.png'
    im.save(OUT/file)
    return file,[W,H]

def person(style, alternate):
    """Articulated original silhouettes, with extra half-grid details for A2."""
    s = 1 if style == 'a1' else 2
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
          if s==2:rect((27,16,27.5,16.5),'#fff2da')
          line([(28,21),(30,20)],'#a45c4c')
          line([(19,18),(21,17),(21,20)],'#b87960')
        if s==2:
          # Fine-grid fabric seams and directional highlights, not a blur filter.
          if not curled:
            line([(17,31),(16.5,35),(17,38)],'#ffe6a9' if not alternate else '#d1e4e2',.5)
            line([(28,31),(28.5,35),(27.5,38)],shade,.5)
            for x in (20,22,24):line([(x,36),(x+1,36.5)],'#efcf82' if not alternate else '#a6c9ce',.5)
            for x,y in legs:line([(x-1,y-1),(x+2,y-1)],'#90a5a0',.5)
          else:line([(23,39),(25,40),(27,40)],'#ffdda0' if not alternate else '#c0dcdf',.5)
        sheet.paste(im,(f*W,row*H))
    file=f'{style}-{"river" if alternate else "sunny"}.png'
    sheet.save(OUT/file)
    return file,[W,H]

sprites=[]
for style in ('a1','a2'):
    for alternate in (False,True):
        file,frame=person(style,alternate)
        sprites.append(dict(person='official.river' if alternate else 'official.sunny',style=f'official.{style}',body='human.standard',file=file,frame=frame,columns=4,rows=11,transparent=True,directions=['right'],mirrorLeft=True,anchor=[.5,.97],seat=[.5,.72],clips={a:dict(row=i,frames=4,fps=6 if a=='walk' else 3) for i,a in enumerate(('idle','walk','sit','work','rest','sleep','drink','wave','yay','stretch','cat'))}))
rooms=[]
for moon in (False,True):
    variants=[]
    for style in ('a1','a2'):
        file,size=room(style,moon)
        variants.append(dict(style=f'official.{style}',body='human.standard',file=file,size=size,anchors=dict(idle=[.49,.85],walk=[.49,.85],sit=[.16,.734],work=[.16,.734],rest=[.82,.8],sleep=[.82,.8]),furniture=[dict(id='official.desk',anchor=[.16,.734],occludes=True,rect=[.048,.637,.245,.03]),dict(id='official.sofa',anchor=[.82,.8],occludes=True,rect=[.706,.715,.27,.07])]))
    rooms.append(dict(id='official.moon' if moon else 'official.sunset',name='月光公寓' if moon else '夕阳公寓',variants=variants))
manifest=dict(schemaVersion=1,id='official.home',version='1.0.0',name='另一个自己 · 官方像素小屋',license='Original Poke Life artwork; repository license',styles=[dict(id='official.a1',name='A1 经典粗像素',scale='coarse'),dict(id='official.a2',name='A2 精致像素',scale='fine')],people=[dict(id='official.sunny',name='晴 · 棕发黄卫衣',body='human.standard'),dict(id='official.river',name='川 · 深发蓝外套',body='human.standard')],sprites=sprites,rooms=rooms)
text=json.dumps(manifest,ensure_ascii=False,indent=2)+'\n'
(OUT/'manifest.json').write_text(text,encoding='utf8')
(ROOT/'packages/game-renderer/src/officialManifest.ts').write_text('// Generated by apps/desktop/tools/make-appearance.py; do not edit.\nexport const officialManifest = '+text,encoding='utf8')
print('Generated four transparent spritesheets and four independent room backgrounds.')
