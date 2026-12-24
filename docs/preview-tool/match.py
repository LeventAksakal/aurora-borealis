# Compares renders with real frames, each a 1920 x 270 strip of four: python match.py <folder> <real.jpg> <name> ...
import sys,numpy as np
from PIL import Image,ImageFilter
o,real,names=sys.argv[1],sys.argv[2],sys.argv[3:]
R=Image.open(real).convert('RGB').crop((0,0,1920,270))
ims=[('real',R)]+[(n,Image.open(f'{o}/{n}.jpg').convert('RGB').crop((0,0,1920,270))) for n in names]
for n,im in ims:
    out=[]
    for i in range(4):
        g=np.asarray(im.crop((i*480,0,(i+1)*480,270)).convert('L').filter(ImageFilter.MedianFilter(3)),float)
        b=lambda s:np.asarray(Image.fromarray(g.astype('uint8')).filter(ImageFilter.GaussianBlur(s)),float)
        L=[g,b(2),b(4),b(8),b(16)]; m=L[4]+4; lit=L[4]>np.percentile(L[4],60)
        # texture at 2-4, 4-8, 8-16, 16-32 px as % of the light there; how much harder edges are below than above
        tx=[100*np.sqrt((((L[k]-L[k+1])/m)[lit]**2).mean()) for k in range(1,4)]
        gy=np.gradient(L[1],axis=0)/m; out.append(tx+[np.percentile(-gy,99)/np.percentile(gy,99),g.max()])
    print(n,'texture 2-4 4-8 8-16 px:',np.round(np.mean(out,0)[:3],1),'foot/top edge %.2f'%np.mean([x[3] for x in out]),'peak %d'%np.mean([x[4] for x in out]))
s=Image.new('RGB',(1920,270*len(ims)))
for j,(n,im) in enumerate(ims): s.paste(im,(0,270*j))
s.save(o+'/cmp.jpg',quality=90)

# How far hue strays at one brightness (CIELAB a and b, mean~spread)
def lab(a):
    a=a/255.; l=np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)
    M=np.array([[.4124,.3576,.1805],[.2126,.7152,.0722],[.0193,.1192,.9505]]); x=l@M.T/np.array([.9505,1,1.089])
    f=np.where(x>.008856,np.cbrt(x),7.787*x+16/116); return np.stack([116*f[...,1]-16,500*(f[...,0]-f[...,1]),200*(f[...,1]-f[...,2])],-1)
for n,p in [('real',real)]+[(n,f'{o}/{n}.jpg') for n in names]:
    im=Image.open(p).convert('RGB').crop((0,0,1920,270)).filter(ImageFilter.GaussianBlur(1.5)); a=lab(np.asarray(im,float)); L=a[...,0].ravel(); A=a[...,1].ravel(); B=a[...,2].ravel()
    row=[]
    for lo,hi in((8,15),(15,25),(25,35),(35,45),(45,55),(55,70)):
        k=(L>=lo)&(L<hi); row.append('%d-%d: %4.1f%% a %3d~%2d b %3d~%2d'%(lo,hi,100*k.mean(),A[k].mean(),A[k].std(),B[k].mean(),B[k].std()) if k.sum()>50 else '-')
    print(n,'magenta %.1f%%'%(100*((A>4)&(L>25)).mean()),'dark<8 %.0f%%'%(100*(L<8).mean()),' | '.join(row))
