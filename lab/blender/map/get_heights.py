import math,requests,io,numpy as np,concurrent.futures as cf
from PIL import Image
Z=10;W,S,E,N=76.7,9.9,80.4,12.3
tx=lambda lo:(lo+180)/360*2**Z
ty=lambda la:(1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*2**Z
x0,x1,y0,y1=int(tx(W)),int(tx(E)),int(ty(N)),int(ty(S));print(x0,x1,y0,y1)
s=requests.Session()
def g(a):
    r=s.get(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{a[0]}/{a[1]}.png',timeout=60);r.raise_for_status()
    p=np.asarray(Image.open(io.BytesIO(r.content)).convert('RGB')).astype(np.float32);return a,p[...,0]*256+p[...,1]+p[...,2]/256-32768
D=np.zeros(((y1-y0+1)*256,(x1-x0+1)*256),np.float32)
with cf.ThreadPoolExecutor(12) as ex:
    for (x,y),h in ex.map(g,[(x,y) for x in range(x0,x1+1) for y in range(y0,y1+1)]):D[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]=h
np.savez('dem.npz',D=D,x0=x0,y0=y0,Z=Z);print(D.shape,D.min(),D.max())
