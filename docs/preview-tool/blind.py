# A blind sheet of 4 real frames and 4 renders in random order; prints the key: python blind.py <folder> <real.jpg> <renders.jpg> <sheet.jpg> <seed>
import sys,json,random,numpy as np
from PIL import Image,ImageFilter
o,real,ours,out,seed=sys.argv[1:6]; random.seed(int(seed)); rng=np.random.default_rng(int(seed))
R=Image.open(real).convert('RGB').crop((0,0,1920,270)); S=Image.open(ours).convert('RGB').crop((0,0,1920,270))
boxes=[(0,10),(110,30),(60,20),(90,40)]; items=[]
for tag,im in(('real',R),('sim',S)):
    for i in range(4):
        x,y=boxes[i] if tag=='real' else (random.randint(10,110),random.randint(5,60)); items.append((tag,im.crop((i*480+x,y,i*480+x+360,y+202))))
random.shuffle(items); s=Image.new('RGB',(4*480,2*270))
for k,(t,c) in enumerate(items):
    a=np.asarray(c.filter(ImageFilter.GaussianBlur(.9)),float)+rng.normal(0,2.2,(202,360,1)); s.paste(Image.fromarray(a.clip(0,255).astype('uint8')).resize((480,270),Image.LANCZOS),((k%4)*480,(k//4)*270))
s.save(out,quality=92); print(''.join('R' if t=='real' else 's' for t,_ in items))
