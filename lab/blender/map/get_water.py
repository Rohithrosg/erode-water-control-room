# reads only the row groups that touch the map box, by HTTP range
import requests,io,sys,re,pyarrow.parquet as pq,pyarrow as pa,concurrent.futures as cf,time
W,S,E,N=76.5,9.9,80.3,12.4
B='https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
class H(io.RawIOBase):
    def __init__(s,k,size): s.k=k;s.size=size;s.p=0;s.r=requests.Session()
    def readable(s):return True
    def seekable(s):return True
    def tell(s):return s.p
    def seek(s,o,w=0): s.p=o if w==0 else s.p+o if w==1 else s.size+o;return s.p
    def read(s,n=-1):
        if n<0:n=s.size-s.p
        if n==0:return b''
        for i in range(4):
            try:
                q=s.r.get(B+s.k,headers={'Range':f'bytes={s.p}-{s.p+n-1}'},timeout=90);q.raise_for_status();break
            except Exception as e:
                if i==3:raise
                time.sleep(1)
        s.p+=len(q.content);return q.content
def keys(t):
    x=requests.get(B,params={'list-type':'2','prefix':'release/2026-12-16.0/'+t}).text
    return list(zip(re.findall('<Key>([^<]*)',x),map(int,re.findall('<Size>([^<]*)',x))))
def one(a,cols):
    k,sz=a;f=pq.ParquetFile(pa.PythonFile(H(k,sz),mode='r'),pre_buffer=False);md=f.metadata;ix={md.schema.column(i).path:i for i in range(md.num_columns)};g=[]
    for r in range(md.num_row_groups):
        R=md.row_group(r);st=lambda c:R.column(ix['bbox.'+c]).statistics
        if st('xmin').min<=E and st('xmax').max>=W and st('ymin').min<=N and st('ymax').max>=S:g.append(r)
    out=[]
    for r in g:
        t=f.read_row_group(r,columns=cols);b=t.column('bbox').combine_chunks()
        import pyarrow.compute as pc
        m=pc.and_(pc.and_(pc.less_equal(b.field('xmin'),E),pc.greater_equal(b.field('xmax'),W)),pc.and_(pc.less_equal(b.field('ymin'),N),pc.greater_equal(b.field('ymax'),S)))
        out.append(t.filter(m))
    return k,len(g),pa.concat_tables(out) if out else None
def run(t,cols,out):
    L=[]
    with cf.ThreadPoolExecutor(6) as ex:
        for k,n,tb in ex.map(lambda a:one(a,cols),keys(t)):
            print(k[-60:-40],n,tb.num_rows if tb else 0,flush=True)
            if tb:L.append(tb)
    pq.write_table(pa.concat_tables(L,promote_options='default'),out)
run('theme=base/type=water/',['geometry','bbox','names.primary','subtype','class'],'water.parquet')
