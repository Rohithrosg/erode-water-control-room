import numpy as np,pyarrow.parquet as pq,shapely,json,math,zlib,base64,heapq,sys
from shapely import affinity
from scipy import ndimage as nd
from rasterio import features
from affine import Affine
LON0,LAT0,KX,KZ=78.5,11.15,1092.4,1106.
X0,X1,Z0,Z1,U=-1912.5,1912.5,-1050.,1162.5,2.5
NX,NZ=int((X1-X0)/U)+1,int((Z1-Z0)/U)+1;print(NX,NZ)
P=lambda lo,la:((lo-LON0)*KX,(LAT0-la)*KZ)
def proj(g):return shapely.transform(g,lambda a:np.c_[(a[:,0]-LON0)*KX,(LAT0-a[:,1])*KZ])
gx=X0+np.arange(NX)*U;gz=Z0+np.arange(NZ)*U;GX,GZ=np.meshgrid(gx,gz)
AF=Affine(U,0,X0-U/2,0,U,Z0-U/2)
ras=lambda gs,**k:features.rasterize([(g,1) for g in gs],out_shape=(NZ,NX),transform=AF,fill=0,dtype='uint8',**k).astype(np.float32) if len(gs) else np.zeros((NZ,NX),np.float32)
ss=lambda x,a,b:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
lerp=lambda a,b,t:a+(b-a)*t
# ---- height
d=np.load('dem.npz');D=d['D'];Z=int(d['Z']);lon=LON0+GX/KX;lat=LAT0-GZ/KZ
px=((lon+180)/360*2**Z-int(d['x0']))*256-.5;py=((1-np.arcsinh(np.tan(np.radians(lat)))/math.pi)/2*2**Z-int(d['y0']))*256-.5
m=nd.map_coordinates(nd.gaussian_filter(D,.8),[py,px],order=1,mode='nearest');H=np.maximum(m,.0)*.04
# ---- water data
t=pq.read_table('water.parquet').to_pandas();g=shapely.from_wkb(t['geometry'].values);nm=np.array([(v or {}).get('primary') if isinstance(v,dict) else None for v in t['names']],object);cl=t['class'].values
line=np.array([a.geom_type.endswith('LineString') for a in g]);poly=np.array([a.geom_type.endswith('Polygon') for a in g])
sea=ras([proj(a) for a in g[poly&(cl=='ocean')]]);sea[:,GX[0]>P(80.0,11)[0]]=1
sd=nd.distance_transform_edt(sea)*U;ld=nd.distance_transform_edt(1-sea)*U
H=np.where(sea>0,-np.minimum(1.0+sd*.05,26),H*ss(ld,0,60)+np.minimum(.55+ld*.02,1.6)*(1-ss(ld,0,60)) if True else H)
H=np.where(sea>0,H,np.maximum(H,np.minimum(.4+ld*.03,1.2)))
# ---- river paths by shortest route on the mapped river lines
rl=[a for a,c in zip(g,cl) if a.geom_type=='LineString' and c in('river','canal','stream')]
rl+= [b for a,c in zip(g,cl) if a.geom_type=='MultiLineString' and c in('river','canal') for b in a.geoms]
cs=[c for a,c in zip(g,cl) if a.geom_type=='LineString' and c in('river','canal','stream')]+['river']*(len(rl)-sum(1 for a,c in zip(g,cl) if a.geom_type=='LineString' and c in('river','canal','stream')))
E={};K=lambda p:(round(p[0],4),round(p[1],4))
for a,c in zip(rl,cs):
    q=a.coords;w={'river':1,'canal':4,'stream':3}[c]
    for u,v in zip(q[:-1],q[1:]):
        A,B=K(u),K(v);l=math.hypot(u[0]-v[0],u[1]-v[1])*w;E.setdefault(A,[]).append((B,l));E.setdefault(B,[]).append((A,l))
N=np.array(list(E));
def near(p):return tuple(N[np.argmin(np.hypot(*(N-p).T))])
def route(*pts):
    out=[]
    for a,b in zip(pts[:-1],pts[1:]):
        s,e=near(a),near(b);dist={s:0};pr={};h=[(0,s)]
        while h:
            c,u=heapq.heappop(h)
            if u==e:break
            if c>dist[u]:continue
            for v,l in E[u]:
                if c+l<dist.get(v,1e9):dist[v]=c+l;pr[v]=u;heapq.heappush(h,(c+l,v))
        if e not in pr:print('NO ROUTE',a,b,s,e);out+=[s,e];continue
        q=[e]
        while q[-1]!=s:q.append(pr[q[-1]])
        out+=q[::-1]
    return np.array(out)
def smooth(ll,step=8,sig=2.2):
    p=np.array([P(*a) for a in ll]);k=np.r_[True,np.hypot(*np.diff(p,axis=0).T)>1e-6];p=p[k];s=np.r_[0,np.cumsum(np.hypot(*np.diff(p,axis=0).T))];n=max(6,int(s[-1]/step));q=np.c_[np.interp(np.linspace(0,s[-1],n),s,p[:,0]),np.interp(np.linspace(0,s[-1],n),s,p[:,1])]
    r=nd.gaussian_filter1d(q,sig,axis=0,mode='nearest');r[0],r[-1]=q[0],q[-1]
    s=np.r_[0,np.cumsum(np.hypot(*np.diff(r,axis=0).T))];n=max(6,int(s[-1]/step));return np.c_[np.interp(np.linspace(0,s[-1],n),s,r[:,0]),np.interp(np.linspace(0,s[-1],n),s,r[:,1])]
DAMS={'M':dict(ll=(77.8085,11.8010),s=.95,yaw=None),'B':dict(ll=(77.1139,11.4706),s=.8),'A':dict(ll=(77.2625,10.4175),s=.66)}
R={}
R['CAU']=smooth(np.r_[[DAMS['M']['ll']],route((77.80,11.785),(77.74,11.60),(77.69,11.43),(78.19,10.97),(78.58,10.89),(78.82,10.835),(79.86,11.14))])
R['BHA']=smooth(np.r_[[DAMS['B']['ll']],route((77.13,11.474),(77.4,11.47),(77.69,11.43))])
R['NOY']=smooth(route((76.78,10.93),(77.35,11.11),(77.93,11.07)))
R['AMA']=smooth(np.r_[[DAMS['A']['ll']],route((77.262,10.43),(77.51,10.68),(78.19,10.97))])
R['KOL']=smooth(route((78.58,10.89),(78.84,10.84),(79.83,11.36)))
R['LBP']=smooth(np.r_[[(77.12,11.462)],route((77.125,11.462),(77.86,11.07))])
gg=shapely.line_merge(shapely.union_all([x for x,n in zip(g,nm) if n=='Grand Anaicut Canal']));gg=max(gg.geoms,key=lambda x:x.length);gc=np.array(gg.coords);gc=gc if gc[0][1]>gc[-1][1] else gc[::-1];R['GAC']=smooth(np.r_[route((78.822,10.83),(79.04,10.757)),gc])
R['VEN']=smooth(route((78.83,10.83),(79.18,10.81),(79.52,10.7),(79.75,10.42),(79.86,10.40)))
R['CUP']=smooth(route((77.22,12.28),(77.77,11.90)))      # Cauvery above Mettur
R['MOY']=smooth(route((76.76,11.60),(77.04,11.49)))
R['BUP']=smooth(route((76.80,11.27),(77.03,11.40)))
for k,v in R.items():print(k,len(v),'len u',round(np.hypot(*np.diff(v,axis=0).T).sum()),v[0].round(),v[-1].round())
# ---- the river filter, the small rivers, the village lakes, the fields and the waste site
FZ_,FX0,FX1,YU,YC,G0=38.,-998.,-806.,9.6,7.2,8.3   # filter axis (z), its ends (x), water level before and after, village land level
q=R['NOY'];k=np.where(q[:,0]<FX1-6)[0];tail=q[q[:,0]>-752];w=ss(q[:,0],-1075,-1025);q[:,1]=lerp(q[:,1],FZ_,w);join=np.array([[-800,FZ_],[-788,41],[-775,53],[-766,72],[-757,88]]);from scipy.interpolate import CubicSpline as CS0
t_=np.r_[0,np.cumsum(np.hypot(*np.diff(np.r_[join,tail[:1]],axis=0).T))];jj=CS0(t_,np.r_[join,tail[:1]])(np.arange(0,t_[-1],7));R['NOY']=np.r_[q[k],jj,tail]
def spl(p,step=5):
    p=np.array(p,float);t=np.r_[0,np.cumsum(np.hypot(*np.diff(p,axis=0).T))];return CS0(t,p)(np.linspace(0,t[-1],int(t[-1]/step)))
R['CHA']=spl([(-816,57),(-818,72),(-838,94),(-880,103),(-930,104),(-980,106),(-1022,112)])
R['CHB']=spl([(-804,57),(-803,85),(-797,125),(-791,165),(-782,205),(-755,230),(-700,235),(-630,232)])
R['CHC']=spl([(-816,19),(-815,4),(-820,-20),(-838,-46),(-868,-62),(-910,-66),(-965,-70)])
LK=[(-872,142,21),(-985,146,21),(-742,190,20),(-652,192,20),(-874,-30,19),(-958,-34,19)]  # village lakes: x, z, radius
FL=[(-928,136),(-1000,196),(-948,196),(-896,196),(-697,190),(-752,262),(-702,262),(-652,262),(-916,-32),(-782,-22),(-862,-94),(-914,-98)]  # fields: middle
dump=np.array([-1330.,-78.])
R['LBP']=R['LBP'][R['LBP'][:,0]<-1075]
json.dump({k:v.tolist() for k,v in R.items()},open('rivers_raw.json','w'))
W=dict(CAU=[(0,20),(.12,20),(.3,26),(.5,36),(.6,34),(.66,20),(1,20)],BHA=[(0,14),(1,16)],NOY=[(0,7),(1,11)],AMA=[(0,11),(1,16)],KOL=[(0,26),(1,30)],LBP=[(0,6),(1,5)],GAC=[(0,8),(1,6)],CHA=[(0,7),(1,6)],CHB=[(0,7),(1,6)],CHC=[(0,7),(1,6)],VEN=[(0,9),(1,9)],CUP=[(0,14),(1,18)],MOY=[(0,8),(1,10)],BUP=[(0,9),(1,10)])
def bil(A,x,z):return nd.map_coordinates(A,[(np.asarray(z)-Z0)/U,(np.asarray(x)-X0)/U],order=1,mode='nearest')
low=nd.minimum_filter(H,5);RV={}
def prof(k,start=None,end=None,drop=.8):
    p=R[k];y=bil(low,p[:,0],p[:,1])-drop;y=nd.gaussian_filter1d(y,3);y=np.maximum(np.minimum.accumulate(y),0.06)
    if start is not None:y=np.minimum(y,start);y[0]=start
    if end is not None:y=np.maximum(y,end);n=min(25,len(y)//3);w=ss(np.arange(len(y)),len(y)-n,len(y)-1);y=lerp(y,np.maximum(end,0),w);y=np.minimum.accumulate(y)
    f=np.linspace(0,1,len(p));w=np.interp(f,*zip(*W[k]));RV[k]=dict(p=p,y=y,w=w);return y
prof('CAU');at=lambda k,q:RV[k]['y'][np.argmin(np.hypot(*(RV[k]['p']-q).T))]
for k in('BHA','NOY','AMA'):prof(k,end=at('CAU',R[k][-1]))
n_=RV['NOY'];x_=n_['p'][:,0];up=x_<=FX0;n_['y']=np.where(up,np.maximum(n_['y'],YU),np.where(x_<=FX1,lerp(YU,YC,ss(x_,FX0,FX1)*0+np.clip((x_-FX0)/(FX1-FX0),0,1)),np.minimum(n_['y'],YC-.5)));n_['y']=np.minimum.accumulate(n_['y']);n_['w']=lerp(n_['w'],44.,ss(x_,-1040,-1002)*(1-ss(x_,-804,-782)))
prof('KOL',start=at('CAU',R['KOL'][0]));
for k in('GAC','VEN'):prof(k,start=at('CAU',R[k][0]))
# ---- dams
sip=np.array([-1112.,-62.]);farm=np.array([-820.,120.]);FLAT=[(sip,96,56),(dump,70,50)]
for k,n in (('M','CAU'),('B','BHA'),('A','AMA')):
    dm=DAMS[k];c=np.array(P(*dm['ll']));q=RV[n]['p'];i=np.argmin(np.abs(np.hypot(*(q-c).T)-60*dm['s']));dr=q[i]-c
    dr/=np.hypot(*dr);dm['c']=c;dm['d']=dr;dm['yaw']=math.atan2(dr[0],dr[1]);dm['B']=float(RV[n]['y'][:8].mean());print(k,c.round(),dr.round(2),'base',round(dm['B'],2))
    # straight channel below the dam
    s=dm['s'];pp=RV[n]['p'];dist=np.hypot(*(pp-c).T);w=1-ss(dist,55*s,110*s);tgt=c+np.outer((pp-c)@dr,dr);RV[n]['p']=lerp(pp,tgt,w[:,None]);RV[n]['p'][0]=c
    RV[n]['w']=np.maximum(RV[n]['w'],lerp(RV[n]['w'],34*s,1-ss(dist,30*s,90*s)));RV[n]['y'][:]=np.minimum(RV[n]['y'],dm['B']+.3*s)
rp={'M':[a for a,b in zip(g,nm) if b in('Stanley Reservoir','Drought reservoir') and a.geom_type.endswith('Polygon')],'B':[a for a,b in zip(g,nm) if b=='Bhavani Sagar' and a.geom_type.endswith('Polygon')],'A':[a for a,c in zip(g,cl) if c=='reservoir' and a.geom_type.endswith('Polygon') and abs(a.bounds[0]-77.235)<.002 and abs(a.bounds[1]-10.375)<.002]}
resmask=np.zeros((NZ,NX),np.float32)
H=np.where(sea>0,H,H)
for j,k in enumerate('MBA'):
    dm=DAMS[k];s,c,dr=dm['s'],dm['c'],dm['d'];B=dm['B'];Y=B+23.2*s;dm['Y']=Y
    pg=shapely.union_all([proj(a) for a in rp[k]])
    if k=='A':pg=affinity.scale(pg,2.6,2.6,origin=tuple(c))
    pg=pg.buffer(6).buffer(-3);lz=(GX-c[0])*dr[0]+(GZ-c[1])*dr[1];lx=(GX-c[0])*dr[1]-(GZ-c[1])*dr[0]
    M=ras([pg]);M[(np.abs(lx)<(30+np.clip(-lz,0,60)*.7)*s)&(lz<0)&(lz>-75*s)]=1;M[lz>-1.5*s]=0
    lb,_=nd.label(M);M=(lb==lb[np.unravel_index(np.argmin(np.hypot(GX-(c-dr*20*s)[0],GZ-(c-dr*20*s)[1])),lb.shape)]).astype(np.float32)
    di=nd.distance_transform_edt(M)*U;do=nd.distance_transform_edt(1-M)*U
    la_=np.abs(lx)-27*s
    up=(1-ss(do,14,85))*np.where(lz>-4*s,ss(la_,0,30*s)*(1-ss(lz,2*s,42*s)),1)
    H=np.maximum(H,lerp(H,Y+2.2+nd.gaussian_filter(np.random.default_rng(j).normal(size=H.shape),3)*9*ss(do,4,20),up))
    wide=np.clip(di*.55,0,22*s);bed=Y-1-wide;near=(np.abs(lx)<27*s)&(lz>-60*s);bed=np.where(near,np.minimum(bed,lerp(bed,B-1.5*s,ss(lz,-60*s,-25*s))),bed)
    H=np.where(M>0,np.minimum(bed,Y+1),H)
    # valley floor below the dam
    v=(lz>=-1.5*s)&(lz<70*s)&(do<200);H=np.where(v,lerp(np.minimum(H,B+2*s) if False else B+2*s,H,np.maximum(ss(la_,-2*s,30*s),ss(lz,45*s,70*s))),H)
    dm['area']=float(M.sum()*U*U/100);resmask=np.where(do<12,np.where(lz<1*s,j+1,resmask),resmask);dm['box']=[float(v) for v in(GX[M>0].min(),GX[M>0].max(),GZ[M>0].min(),GZ[M>0].max())];print(k,'res area km2',dm['area'],'full',round(Y,1),dm['box'])
RV['CUP']=None;prof('CUP');prof('MOY');prof('BUP')
for k,e in(('CUP','M'),('MOY','B'),('BUP','B')):RV[k]['y']=np.maximum(RV[k]['y'],DAMS[e]['Y']-.3)
prof('LBP',start=DAMS['B']['B']+6);
# ---- flat building land
HF=[]
for c,w,dd in FLAT:
    h=float(np.median(H[(np.abs(GX-c[0])<w)&(np.abs(GZ-c[1])<dd)]));q=np.maximum(np.abs(GX-c[0])-w,np.abs(GZ-c[1])-dd);H=lerp(h,H,ss(q,0,60));HF.append(h);print('sip',c.round(),h)
# village land is made level, so that water can run to every lake and field
vil=shapely.union_all([shapely.box(-1040,66,-618,292),shapely.box(-990,-122,-752,16),shapely.box(-1010,0,-790,80)]);vm=ras([vil]);do=nd.distance_transform_edt(1-vm)*U;cl_=np.hypot(GX-np.clip(GX,-770,-600),GZ-90)
rough=(H-nd.gaussian_filter(H,9))*.35;H=np.where(sea>0,H,lerp(G0+rough*0+.12*nd.gaussian_filter(np.random.default_rng(5).normal(size=H.shape),4)*8*.12,H,ss(do,0,75)))
# drain from SIPCOT to the Noyyal
i=np.argmin(np.abs(RV['NOY']['p'][:,0]+1012));jn=RV['NOY']['p'][i];a=sip+[64,52];
mid=np.array([a,lerp(a,jn,.3)+[-3,0],lerp(a,jn,.65)+[4,0],jn]);tt=np.linspace(0,1,4);q=np.linspace(0,1,40);from scipy.interpolate import CubicSpline
R['DRN']=CubicSpline(tt,mid)(q);W['DRN']=[(0,7),(1,8)];prof('DRN',start=HF[0]-1.4,end=RV['NOY']['y'][i])
for k in('CHA','CHB','CHC'):p=R[k];RV[k]=dict(p=p,y=np.linspace(YC-.1,YC-.45,len(p)),w=np.interp(np.linspace(0,1,len(p)),*zip(*W[k])))
print('drain',a.round(),jn.round(),RV['DRN']['y'][[0,-1]])
# ---- cut the river beds
bank=np.zeros_like(H);order=['CHA','CHB','CHC','CUP','MOY','BUP','LBP','GAC','VEN','DRN','NOY','AMA','BHA','KOL','CAU']
for k in order:
    r=RV[k];p,y,w=r['p'],r['y'],r['w'];n=6;f=np.linspace(0,len(p)-1,(len(p)-1)*n+1);px_,pz,py_,pw=[np.interp(f,np.arange(len(p)),v) for v in(p[:,0],p[:,1],y,w)]
    I=np.zeros(H.shape,np.uint8);ii=np.clip(((pz-Z0)/U).round().astype(int),0,NZ-1),np.clip(((px_-X0)/U).round().astype(int),0,NX-1);idx=np.full(H.shape,-1,np.int32);idx[ii]=np.arange(len(f));_,(a,b)=nd.distance_transform_edt(idx<0,return_indices=True);near=idx[a,b]
    # exact distance to nearby samples
    best=np.full(H.shape,1e9);bi=near.copy()
    for o in range(-4,5):
        c=np.clip(near+o,0,len(f)-1);dd=np.hypot(GX-px_[c],GZ-pz[c]);q=dd<best;best[q]=dd[q];bi[q]=c[q]
    hw=pw[bi]/2;lev=py_[bi];rr=best/hw;dep=np.clip(hw*.16,.7,2.4)
    inn=rr<1.25;bedh=lev-dep*(1-np.clip(rr,0,1.25)**2.2);nm_=(resmask==0)|(bi>len(f)*.5)
    if k in('CUP','MOY','BUP'):ok=resmask==0
    else:ok=(resmask==0)
    out=ss(best,hw*1.2,hw*1.2+(16 if k not in('LBP','GAC','DRN','CHA','CHB','CHC') else 5));land=np.maximum(H,lev+.5)
    H=np.where(ok&(best<hw*1.2+20)&(sea==0),np.where(inn,bedh,lerp(lev+.45,land,out)),H)
    bank=np.maximum(bank,(1-ss(best,hw*1.05,hw*1.05+9))*(1 if k not in('LBP','GAC') else .5)*(1 if k[:2]!='CH' else .7))
# flat floor of the filter with a raised bank on both sides, and the lakes
a_=np.abs(GZ-FZ_);inx=(GX>FX0-1)&(GX<FX1+1);H=np.where(inx&(a_<22.6),4.9,H);bk=(GX>FX0-14)&(GX<FX1+3)&(a_>=22.6)&(a_<44);H=np.where(bk,lerp(9.9,np.minimum(H,9.9),ss(a_,29,44)),H)
bank[inx&(a_<44)]=0
for n_,(lx_,lz_,r_) in enumerate(LK):
    th=np.arctan2(GZ-lz_,GX-lx_);rr=np.hypot(GX-lx_,GZ-lz_)/(r_*(1+.13*np.sin(2*th+n_*1.7)+.08*np.sin(3*th+n_)+.04*np.sin(5*th+2*n_)));H=np.where(rr<1,np.minimum(H,G0-.5-3.4*(1-rr**2.6)),H);H=np.where((rr>=1)&(rr<1.35),np.maximum(H,G0+.75*np.exp(-((rr-1.12)/.1)**2)),H);bank=np.maximum(bank,np.where((rr>.7)&(rr<1.05),.4,0))
for x_,z_ in FL:
    q=np.maximum(np.abs(GX-x_)-24,np.abs(GZ-z_)-19);H=np.where(q<0,G0-.1,H)
# river mouths meet the sea
H=np.where(np.isfinite(H),H,0).astype(np.float32);print('height',H.min(),H.max())
# ---- land cover
wc=np.load('wc.npy');WW,WN,WR=76.7,12.3,1/3000
def frac(codes):
    a=nd.uniform_filter(np.isin(wc,codes).astype(np.float32),7);return nd.map_coordinates(a,[(WN-lat)/WR-.5,(lon-WW)/WR-.5],order=1,mode='nearest')
tree,crop,built,wat=frac([10,20,95]),frac([40,30]),frac([50]),frac([80,90])
shr=frac([20]);tree=tree-shr*.55
ponds=ras([proj(a) for a in g[poly&~np.isin(cl,['ocean','sea','bay','strait'])]],all_touched=False);wat=np.maximum(wat*.9,nd.gaussian_filter(ponds,.6))
st=ras([proj(a) for a,c in zip(g,cl) if a.geom_type.endswith('LineString') and c=='river'],all_touched=False);wat=np.maximum(wat,nd.gaussian_filter(st,.6)*1.2)
wat[(resmask>0)]*=.0;wat[(bank>.2)]*=.15;wat[sea>0]=0
for c,w,dd in FLAT:
    q=np.maximum(np.abs(GX-c[0])-w,np.abs(GZ-c[1])-dd);f=ss(q,-4,20);tree*=f;built*=f;wat*=f;crop=crop*f
f=ss(np.where(vm>0,0,do),0,18);wat*=f;built*=f*.8+.2*(f>.5);cover=np.clip(np.stack([tree,crop,built,wat],-1),0,1)
# ---- farm areas (soft masks), half size
def zone(gm,s=14):return np.clip(nd.gaussian_filter(ras([gm]),s/U),0,1)[::2,::2]
LS=lambda k,a=0,b=1:shapely.LineString(RV[k]['p'][int(a*len(RV[k]['p'])):max(2,int(b*len(RV[k]['p'])))])
pol=lambda *q:shapely.Polygon([P(*a) for a in q])
off_=vil.buffer(20);zM=LS('CAU',.02,.24).buffer(95);zL=LS('LBP',.05,1).buffer(75).difference(zM);zA=LS('AMA',.12,.95).buffer(75);zD=pol((78.86,10.92),(79.3,11.22),(79.83,11.38),(79.87,10.95),(79.86,10.45),(79.4,10.32),(79.1,10.35),(78.93,10.7))
zM,zL,zA=[a.difference(off_) for a in(zM,zL,zA)];zones=np.stack([zone(zM),zone(zL),zone(zA),zone(zD,20)],-1)
# ---- write
q8=lambda a,l=255:np.round(np.clip(a,0,1)*l).astype(np.uint8)
h16=np.round((H+40)*256).astype(np.int32);assert h16.min()>=0 and h16.max()<65536
dl=np.diff(h16,axis=1,prepend=0);dl[1:,0]=np.diff(h16[:,0]);dl=(dl.astype(np.int32)&0xffff).astype(np.uint16)
def pack(b):return base64.b64encode(zlib.compress(b,9)).decode()
c4=(q8(cover,15)).astype(np.uint8);out=dict(nx=NX,nz=NZ,x0=X0,z0=Z0,u=U,
 h=pack((dl&255).astype(np.uint8).tobytes()+(dl>>8).astype(np.uint8).tobytes()),
 c=pack((c4[...,0]|c4[...,1]<<4).tobytes()+(c4[...,2]|c4[...,3]<<4).tobytes()),
 z=pack((lambda a:(a[...,0]|a[...,1]<<4).tobytes()+(a[...,2]|a[...,3]<<4).tobytes())(q8(zones,15))),
 b=pack((q8(bank[::2,::2],15)|resmask[::2,::2].astype(np.uint8)<<4).tobytes()),
 rivers={k:[[round(float(v),1) for v in RV[k]['p'][:,0]],[round(float(v),1) for v in RV[k]['p'][:,1]],[round(float(v),2) for v in RV[k]['y']],[round(float(v),1) for v in RV[k]['w']]] for k in order},
 dams={k:dict(x=round(float(d['c'][0]),1),z=round(float(d['c'][1]),1),yaw=round(d['yaw'],4),s=d['s'],b=round(d['B'],2),y=round(d['Y'],2),box=[round(v) for v in d['box']]) for k,d in DAMS.items()},
 flt=dict(z=FZ_,x0=FX0,x1=FX1,yu=YU,yc=YC,g=G0),lakes=LK,fields=FL,dump=[float(dump[0]),round(HF[1],2),float(dump[1])],
 sip=[round(float(sip[0]),1),round(HF[0],2),round(float(sip[1]),1)],farm=[float(farm[0]),G0,float(farm[1])])
js='/* Real map of the Cauvery basin. Height: AWS Terrain Tiles (SRTM). Rivers, lakes, coast: OpenStreetMap through Overture Maps, ODbL. Land cover: ESA WorldCover 2021, CC BY 4.0. Built by blender/map.py. */\nwindow.GEO='+json.dumps(out,separators=(',',':'))+';\n'
open('geo.js','w').write(js);print('MB',len(js)/1e6,{k:round(len(out[k])/1e6,2) for k in 'hczb'})
np.savez_compressed('final.npz',H=H,cover=cover,bank=bank,zones=zones,res=resmask,sea=sea)
# preview
from PIL import Image
L=np.clip(.75+(np.gradient(H,axis=1)*-.5+np.gradient(H,axis=0)*-.5),.3,1.3)[...,None];col=np.array([196,176,132])*(1-cover[...,:3].sum(-1,keepdims=True).clip(0,1))+cover[...,:1]*[70,110,60]+cover[...,1:2]*[150,165,80]+cover[...,2:3]*[170,150,140];col=col*(1-cover[...,3:])+cover[...,3:]*[70,140,170]
z=np.kron(zones,np.ones((2,2,1)))[:NZ,:NX];col=col*(1-.25*z.sum(-1,keepdims=True).clip(0,1))+.25*(z@np.array([[255,80,0],[255,0,200],[0,200,255],[0,255,60]]));img=(col*L).clip(0,255)
img[resmask>0]=img[resmask>0]*.4+np.array([20,80,160])*.6;img[sea>0]=[40,110,150];img[bank>.95]=[20,90,190];Image.fromarray(img.astype(np.uint8)).save('prev.png')
