# Makes banner.png: the KNOT wordmark drawn as Knot arrows, Omarchy green.
import math, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops
S=2; W,H=1600,800
BG=(19,20,28); GREEN=(158,206,106); MUT=(86,95,137); FG=(192,202,245); DIM=(30,32,44)
img=Image.new('RGB',(W*S,H*S),BG); d=ImageDraw.Draw(img)
# faint dot grid
for y in range(20,H,40):
    for x in range(20,W,40):
        r=1.3*S; d.ellipse([x*S-r,y*S-r,x*S+r,y*S+r],fill=DIM)
FONT='/usr/share/fonts/truetype/jetbrains-mono/'
def font(n,sz): return ImageFont.truetype(FONT+n,int(sz*S))
u=41; ox,oy=100,200; gap=1.45
letters=[
 [[(0,6),(0,0)], [(0,3),(1,3),(1,2),(2,2),(2,1),(3,1),(3,0)], [(1,3),(1,4),(2,4),(2,5),(3,5),(3,6)]],
 [[(0,6),(0,0),(1,0),(1,2),(2,2),(2,4),(3,4),(3,6)], [(3,2.8),(3,0)]],
 [[(1,0),(0,0),(0,6),(3,6),(3,0),(2.05,0)]],
 [[(0,0),(3,0)], [(1.5,1.1),(1.5,6)]],
]
def layer(col,width):
    L=Image.new('L',(W*S,H*S),0); g=ImageDraw.Draw(L)
    x0=ox
    for paths in letters:
        for p in paths:
            pts=[((x0+x*u)*S,(oy+y*u)*S) for x,y in p]
            g.line(pts,fill=255,width=int(width*S),joint='curve')
            for q in pts: r=width*S/2; g.ellipse([q[0]-r,q[1]-r,q[0]+r,q[1]+r],fill=255)
            (ax,ay),(bx,by)=pts[-2],pts[-1]
            a=math.atan2(by-ay,bx-ax); hl=0.42*u*S
            for s in (1,-1):
                cx=bx-hl*math.cos(a+s*0.72); cy=by-hl*math.sin(a+s*0.72)
                g.line([(cx,cy),(bx,by)],fill=255,width=int(width*S))
                r=width*S/2; g.ellipse([cx-r,cy-r,cx+r,cy+r],fill=255)
        x0+=(3+gap)*u
    return L
m=layer(GREEN,12)
glow=m.filter(ImageFilter.GaussianBlur(22*S)).point(lambda v:int(v*0.28))
img=Image.composite(Image.new('RGB',img.size,GREEN),img,glow)
img=Image.composite(Image.new('RGB',img.size,GREEN),img,m)
d=ImageDraw.Draw(img)
d.text((ox*S,(oy-62)*S),"OMARCHY PLUGIN",font=font('JetBrainsMono-Medium.ttf',19),fill=MUT)
d.text((ox*S,(oy+6*u+58)*S),"An arrow puzzle in your bar.",font=font('JetBrainsMono-Medium.ttf',30),fill=FG)
d.text((ox*S,(oy+6*u+104)*S),"Pull every arrow out. Undo the knot.",font=font('JetBrainsMono-Regular.ttf',21),fill=MUT)
d.text((ox*S,(H-70)*S),"omarchy plugin install io.github.itscallssh.knot",font=font('JetBrainsMono-Regular.ttf',17),fill=(70,78,110))
# panel shot on the right
p=Image.open(sys.argv[1]).convert('RGB'); ps=int(600*S); p=p.resize((ps,ps),Image.LANCZOS)
px,py=int(918*S),int(100*S)
sh=Image.new('L',img.size,0); ImageDraw.Draw(sh).rounded_rectangle([px,py+14*S,px+ps,py+ps+14*S],radius=18*S,fill=200)
sh=sh.filter(ImageFilter.GaussianBlur(30*S))
img=Image.composite(Image.new('RGB',img.size,(5,6,10)),img,sh)
mask=Image.new('L',(ps,ps),0); ImageDraw.Draw(mask).rounded_rectangle([0,0,ps-1,ps-1],radius=14*S,fill=255)
img.paste(p,(px,py),mask)
ImageDraw.Draw(img).rounded_rectangle([px,py,px+ps-1,py+ps-1],radius=14*S,outline=(60,66,92),width=2*S)
img.resize((W,H),Image.LANCZOS).save(sys.argv[2])
