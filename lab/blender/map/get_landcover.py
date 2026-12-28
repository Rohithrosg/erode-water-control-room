# ESA WorldCover 2021 (CC BY 4.0), every fourth pixel, saved as wc.npy
import rasterio,numpy as np,os
from rasterio.merge import merge
from rasterio.enums import Resampling
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_MULTIPLEX='NO')
W,S,E,N=76.7,9.9,80.4,12.3;R=1/12000*4 # 1/3000 deg = 37 m
H=round((N-S)/R);X=round((E-W)/R);A=np.zeros((H,X),np.uint8)
for la in ('N09','N12'):
  for lo in ('E075','E078'):
    u=f'/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{la}{lo}_Map.tif'
    with rasterio.open(u) as d:
        b=d.bounds;w,s,e,n=max(W,b.left),max(S,b.bottom),min(E,b.right),min(N,b.top)
        if w>=e or s>=n:continue
        ow,oh=round((e-w)/R),round((n-s)/R)
        a=d.read(1,window=rasterio.windows.from_bounds(w,s,e,n,d.transform),out_shape=(oh,ow),resampling=Resampling.nearest)
        r=round((N-n)/R);c=round((w-W)/R);A[r:r+oh,c:c+ow]=a[:H-r,:X-c];print(la,lo,a.shape,flush=True)
np.save('wc.npy',A);print(A.shape,np.unique(A,return_counts=True))
