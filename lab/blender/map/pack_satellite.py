"""Satellite ground pictures for the map: whole map (4096 wide) and the river filter area (4096 wide). ESA WorldCover 2021 Sentinel-2 yearly mosaic."""
import os;os.environ.update(GDAL_CURL_CA_BUNDLE="/root/.ccr/ca-bundle.crt",SSL_CERT_FILE="/root/.ccr/ca-bundle.crt",CURL_CA_BUNDLE="/root/.ccr/ca-bundle.crt",GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_MULTIPLEX="NO")
import numpy as np,rasterio,sys
from rasterio.windows import from_bounds
from scipy import ndimage as nd
from PIL import Image
KX,KZ=1092.4,1106.
B="/vsicurl/https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N%02d/ESA_WorldCover_10m_2021_v200_N%02dE%03d_S2RGBNIR.tif"
def look(a):  # reflectance to a natural, slightly rich picture
    r,g,b,n=[np.clip(x.astype(np.float32)/10000,0,1) for x in a];v=np.clip(((n-r)/(n+r+1e-4)-.2)/.5,0,1)
    r=r*(1-.16*v);b=b*(1-.22*v);g=g*(1+.04*v);c=np.stack([(r-.012)*3.5,(g-.018)*3.35,(b-.012)*3.6],-1);c=np.clip(c,0,None)
    f=c.mean(-1);bl=nd.gaussian_filter(f,14);k=np.clip((f+.02)/(bl+.02),.4,2.2)**.45;c=c*k[...,None];L=c.mean(-1,keepdims=True);c=L+(c-L)*1.3
    c=np.clip(c,0,None);c=c/(1+.35*c)*1.1;return (np.clip(c,0,1)**(1/2.2)*255).astype(np.uint8)
def grid(x0,x1,z0,z1,w,src):
    h=round(w*(z1-z0)/(x1-x0));x=x0+(np.arange(w)+.5)*(x1-x0)/w;z=z0+(np.arange(h)+.5)*(z1-z0)/h;lon=78.5+x/KX;lat=11.15-z/KZ;out=np.zeros((4,h,w),np.float32)
    for (la,lo),(A,res) in src.items():
        ci=np.where((lon>=lo)&(lon<lo+1))[0];ri=np.where((lat>la)&(lat<=la+1))[0]
        if not len(ci) or not len(ri):continue
        yy,xx=np.meshgrid((la+1-lat[ri])*res-.5,(lon[ci]-lo)*res-.5,indexing='ij')
        for k in range(4):out[k][np.ix_(ri,ci)]=nd.map_coordinates(A[k],[yy,xx],order=1,mode='nearest')
    return out
X0,X1,Z0,Z1=-1913.75,-1913.75+1531*2.5,-1051.25,-1051.25+886*2.5
def save(a,n,q):
    im=Image.fromarray(look(a));im.save(f'{n}.webp',quality=q,method=6);print(n,im.size,os.path.getsize(f'{n}.webp')/1e6);return im
if 'base' in sys.argv:
    src={(la,lo):(np.load(f's2_{la}_{lo}.npy'),2000) for la in(10,11,12) for lo in range(76,81) if os.path.exists(f's2_{la}_{lo}.npy')};save(grid(X0,X1,Z0,Z1,4096,src),'sat',72).resize((1400,810)).save('sat.jpg')
if 'near' in sys.argv:
    F=(-1420,-560,-280,300);src={}
    for la in(10,11):
        with rasterio.open(B%(la,la,77)) as d:a=d.read(out_shape=(4,6000,6000));src[(la,77)]=(a,6000);print(a.shape,flush=True)
    np.save('near.npy',grid(*F,4096,src));save(np.load('near.npy'),'sat2',72).resize((1400,944)).save('sat2.jpg')
