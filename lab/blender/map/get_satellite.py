import os,sys;os.environ.update(GDAL_CURL_CA_BUNDLE="/root/.ccr/ca-bundle.crt",SSL_CERT_FILE="/root/.ccr/ca-bundle.crt",CURL_CA_BUNDLE=os.path.expanduser('~/.ccr/ca-bundle.crt'),GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR',GDAL_HTTP_MULTIPLEX="NO",GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES',VSI_CACHE='TRUE')
import rasterio,time,numpy as np
from concurrent.futures import ThreadPoolExecutor
B="/vsicurl/https://esa-worldcover-s2.s3.eu-central-1.amazonaws.com/rgbnir/2021/N%02d/ESA_WorldCover_10m_2021_v200_N%02dE%03d_S2RGBNIR.tif"
N=2000 # pixels per degree for the whole map
def one(k):
    la,lo=k;t=time.time()
    try:
        with rasterio.open(B%(la,la,lo)) as d:
            if la==11 and lo==77:print(d.profile,d.overviews(1),flush=True)
            a=d.read([1,2,3,4],out_shape=(4,N,N))
        np.save(f's2_{la}_{lo}.npy',a);print(k,a.dtype,a.shape,[int(np.percentile(a[i],50)) for i in range(4)],round(time.time()-t),flush=True)
    except Exception as e:print(k,e,flush=True)
with ThreadPoolExecutor(6) as ex:list(ex.map(one,[(la,lo) for la in(10,11,12) for lo in(76,77,78,79,80)]))
