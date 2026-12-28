"""Cuts punches out of the recordings and describes them as changes on top of a guard."""
from bvh import *
from scipy.signal import find_peaks
from scipy.ndimage import gaussian_filter1d as gf
def ang(a,b): return np.degrees(np.arccos(np.clip((a*b).sum(-1)/np.linalg.norm(a,axis=-1)/np.linalg.norm(b,axis=-1),-1,1)))
def yawof(b): # facing from hips and shoulders
    h=b.p('LeftUpLeg')-b.p('RightUpLeg'); s=b.p('LeftArm')-b.p('RightArm'); v=h/np.linalg.norm(h,axis=1,keepdims=True)+s/np.linalg.norm(s,axis=1,keepdims=True); return np.arctan2(-v[:,2],v[:,0]) # left is +x when facing +z
SRC=sys.argv[1] if len(sys.argv)>1 else 'bvh'
D=180/np.pi
def ry(a): c,s=np.cos(a),np.sin(a); return np.array([[c,0,s],[0,1,0],[-s,0,c]])
MIR=np.diag([-1.,1,1])
def params(b,F,face,mir):
    """Everything in the frame of an orthodox boxer who looks along +z, his lead side at +x. Lengths in leg lengths of the actor ×.9 m."""
    leg=np.linalg.norm(b.off[b.ix['LeftLeg']])+np.linalg.norm(b.off[b.ix['LeftFoot']]); k=.86/leg; A=ry(-face); S={'L':'Right','R':'Left'} if mir else {'L':'Left','R':'Right'}; F=np.asarray(F)
    def rot(n): r=A@b.R[F,b.ix[n]]; return MIR@r@MIR if mir else r
    def pos(n): p=(b.P[F,b.ix[n]]@A.T); p=p*[-1,1,1] if mir else p; return p*k
    def eul(R): return np.stack([np.arctan2(R[:,0,2],R[:,2,2]),np.arcsin(np.clip(-R[:,1,2],-1,1)),np.arctan2(R[:,1,0],R[:,1,1])],1)*D
    o={}; pe,ch,hd=eul(rot('Hips')),eul(rot('Spine1')),eul(rot('Head')); hip=(pos('LeftUpLeg')+pos('RightUpLeg'))/2; fl,fr=pos(S['L']+'ToeBase'),pos(S['R']+'ToeBase'); al,ar=pos(S['L']+'Foot'),pos(S['R']+'Foot'); mid=(fl+fr)/2
    o['py'],o['pp'],o['pr']=pe.T; o['cy'],o['cp'],o['cr']=ch.T; o['hy'],o['hp'],o['hr']=hd.T; o['x']=(hip-mid)[:,0]; o['z']=(hip-mid)[:,2]; o['y']=hip[:,1]-np.percentile(np.minimum(b.p('LeftToeBase')[:,1],b.p('RightToeBase')[:,1]),2)*k
    for q,t,a in(('L',fl,al),('R',fr,ar)): d=t-a; o['yw'+q]=np.arctan2(d[:,0],d[:,2])*D; o['lf'+q]=np.arcsin(np.clip((a[:,1]-t[:,1])/np.linalg.norm(d,axis=1),-1,1))*D; o['fx'+q]=(t-mid)[:,0]; o['fz'+q]=(t-mid)[:,2]; o['ty'+q]=t[:,1]
    H=pos('Head'); 
    for q in 'LR': o['sh'+q]=pos(S[q]+'Arm'); o['el'+q]=pos(S[q]+'ForeArm'); o['wr'+q]=pos(S[q]+'Hand')
    o['head']=(H+pos('Head_End'))/2; return o
import json
def glove(o,q): d=o['wr'+q]-o['el'+q]; return o['wr'+q]+.095*d/np.linalg.norm(d,axis=1,keepdims=True)
CH=['py','pp','pr','cy','cp','cr','hy','hp','hr','x','y','z','lfL','lfR','ywL','ywR']; NA,NB=16,22; cache={}
def load(n):
    if n not in cache: cache[n]=Bvh(f'{SRC}/{n}.bvh')
    return cache[n]
def clip(n,h,ti,pre,post,mir,facefrom=None):
    # contact is the first moment the hand is as good as there
    for _ in range(3):
        b=load(n); i=int(round(ti/b.dt)); a=i-int(round(pre/b.dt)); H={'L':'Left','R':'Right'}[h]; w=b.p(H+'Hand')-b.p('Spine1'); d=w[i]-w[a]; x=(w[a:i+1]-w[a])@d/(d@d); j=np.argmax(x>=.975); dt=(i-a-j)*b.dt; ti-=dt; pre=max(.12,pre-dt); post=post+dt*.5
    b=load(n); fi=int(round(ti/b.dt)); fa,fb=fi-int(round(pre/b.dt)),fi+int(round(post/b.dt)); F=np.arange(fa,fb+1); w=b.p({'L':'Left','R':'Right'}[h]+'Hand')[fi]-(b.p('LeftArm')[fi]+b.p('RightArm')[fi])/2; Y=gf(np.unwrap(yawof(b)),6)
    face=np.arctan2(w[0],w[2]) if facefrom is None else Y[fa]+np.radians(facefrom*(-1 if mir else 1)); o=params(b,F,face,mir); q=('R' if h=='L' else 'L') if mir else h; oq='LR'[q=='L']; i=fi-fa; n_=len(F); G,O=glove(o,q),glove(o,oq)-o['head']; o['yaw0']=o['cy'][0]
    A={}
    for c in CH: v=gf(np.unwrap(np.radians(o[c]))*D if c not in 'xyz' else o[c],1.0); base=np.interp(np.arange(n_),[0,n_-1],[v[0],v[-1]]); A[c]=v-base
    v=gf(O,1.0,axis=0); A['o']=v-np.stack([np.interp(np.arange(n_),[0,n_-1],[v[0,j],v[-1,j]]) for j in range(3)],1)
    T=G[i]; a=np.zeros(n_); r=np.zeros((n_,3))
    for s,e,W in((0,i,G[0]),(i,n_-1,G[-1])): d=T-W; x=G[s:e+1]-W; k=(x@d)/(d@d); a[s:e+1]=k; r[s:e+1]=x-k[:,None]*d
    sh=o['sh'+q]; w=G-sh; u=w/np.linalg.norm(w,axis=1,keepdims=True); p=o['el'+q]-sh; p=p-(p*u).sum(1,keepdims=True)*u; p/=np.maximum(np.linalg.norm(p,axis=1,keepdims=True),1e-6); A['a']=a; A['r']=r; A['e']=gf(p,1.,axis=0); sg=1 if q=='L' else -1
    idx=np.concatenate([np.linspace(0,i,NA),np.linspace(i,n_-1,NB)[1:]]); R=lambda v: np.interp(idx,np.arange(n_),v)
    out={c:R(A[c]) for c in CH}; 
    for c in 'ore': 
        for j,x in enumerate('xyz'): out[c+x]=R(A[c][:,j])*(sg if x=='x' and c!='o' else -sg if x=='x' else 1)
    out['a']=R(a); out['hand']=q; info=dict(ext=np.linalg.norm(T-sh[i]).round(2),dist=(T-G[0]).round(2),cy=[round(float(o['cy'][j]),0) for j in(0,i,n_-1)],py=[round(float(o['py'][j]),0) for j in(0,i,n_-1)]); info['pre']=round(pre,3); info['post']=round(post,3); info['amin']=round(float(a.min()),2); return out,info
C=dict(j=('14_02','R',39.13,.13,.27,1),c=('13_17','R',1.98,.24,.36,0),c2=('14_03','R',36.45,.19,.30,0),lh=('14_02','R',41.32,.30,.32,1),lh1=('15_13','R',24.84,.32,.34,1),rh=('13_17','R',29.67,.36,.36,0),ru=('14_03','R',20.76,.40,.36,0),ov=('14_01','R',35.40,.38,.36,0),hm=('14_03','R',34.02,.40,.36,0),ck=('17_10','R',18.12,.42,.40,0))
