import numpy as np,base64,io,json
from PIL import Image
from scipy import ndimage as nd
P={}
def web(im,q,**k):
    b=io.BytesIO();im.save(b,'WEBP',quality=q,method=6,**k);return b.getvalue()
def put(n,b):P[n]='data:image/webp;base64,'+base64.b64encode(b).decode();print(n,round(len(b)/1e6,2))
gain={'T':[2.1,1.9,1.15,1.15],'P':[1.15]*10+[2.1,1.5]}
for k,cell in(('T',512),('P',256)):
    a=np.asarray(Image.open(k+'_a.png')).astype(np.float32);n=np.asarray(Image.open(k+'_n.png'));al=a[...,3]/255;c=np.where(al[...,None]>.02,a[...,:3]/np.maximum(al[...,None],.02)*1.0,0) if False else a[...,:3]
    cols=a.shape[1]//cell
    for i,g in enumerate(gain[k]):
        for j in range(4):
            q=i*4+j;y,x=q//cols*cell,q%cols*cell;c[y:y+cell,x:x+cell]=255*np.clip(c[y:y+cell,x:x+cell]/255,0,1)**1.0*(g**(1/2.2)*1.0)
    _,(iy,ix)=nd.distance_transform_edt(al<.6,return_indices=True);c=np.clip(c[iy,ix],0,255).astype(np.uint8);nn=n[iy,ix][...,:3]
    put(k+'a',web(Image.fromarray(np.dstack([c,(al*255).astype(np.uint8)])),86,exact=True));put(k+'n',web(Image.fromarray(nn).resize((nn.shape[1]//2,nn.shape[0]//2),Image.LANCZOS),80))
for n,f in(('grass','grass.jpg'),('dirt','dirt_color.jpg'),('dirtn','dirt_normal.jpg')):put(n,web(Image.open('ez/src/app/public/'+f).convert('RGB').resize((512,512),Image.LANCZOS),78))
put('sat',open('sat.webp','rb').read());put('sat2',open('sat2.webp','rb').read())
info={'T':json.load(open('T.json')),'P':json.load(open('P.json')),'near':[-1420,-560,-280,300]}
open('../../js/pics.js','w').write('/* Pictures. sat, sat2: ESA WorldCover 2021 Sentinel-2 mosaic (CC BY 4.0, contains modified Copernicus Sentinel data). Trees: ez-tree (MIT). Crops, palms: made for this lab. */\nwindow.PICS='+json.dumps(P)+';\nwindow.PLANTS='+json.dumps(info)+';\n')
