"""Reads the BVH files of the CMU motion capture database."""
import numpy as np,sys
S=.056444
def rot(ax,a):
    c,s=np.cos(a),np.sin(a); o,z=np.ones_like(a),np.zeros_like(a)
    m={'X':[[o,z,z],[z,c,-s],[z,s,c]],'Y':[[c,z,s],[z,o,z],[-s,z,c]],'Z':[[c,-s,z],[s,c,z],[z,z,o]]}[ax]; return np.stack([np.stack(r,-1) for r in m],-2)
class Bvh:
    def __init__(s,p,step=2):
        t=open(p).read(); h,d=t.split('MOTION'); s.names=[];s.par=[];s.off=[];s.ch=[]; st=[];end=False
        for l in h.splitlines():
            w=l.split()
            if not w: continue
            if w[0] in('ROOT','JOINT'): s.names.append(w[1]); s.par.append(st[-1] if st else -1); s.off.append([0,0,0]); s.ch.append([]); cur=len(s.names)-1; end=False
            elif w[0]=='End': end=True; s.names.append(s.names[cur]+'_End'); s.par.append(cur); s.off.append([0,0,0]); s.ch.append([]); cur=len(s.names)-1
            elif w[0]=='{': st.append(cur)
            elif w[0]=='}': st.pop()
            elif w[0]=='OFFSET': s.off[cur]=[float(x) for x in w[1:4]]
            elif w[0]=='CHANNELS': s.ch[cur]=w[2:]
        L=d.strip().splitlines(); s.dt=float(L[1].split()[-1])*step; M=np.array([[float(x) for x in l.split()] for l in L[2:] if l.strip()])[::step]; s.off=np.array(s.off)*S; n=len(M); s.R=np.zeros((n,len(s.names),3,3)); s.P=np.zeros((n,len(s.names),3)); k=0
        for i,c in enumerate(s.ch):
            r=np.broadcast_to(np.eye(3),(n,3,3)); t=np.broadcast_to(s.off[i],(n,3)).copy()
            for q in c:
                v=M[:,k]; k+=1
                if q.endswith('position'): t[:,'XYZ'.index(q[0])]=v*S
                else: r=r@rot(q[0],np.radians(v))
            p=s.par[i]
            if p<0: s.R[:,i]=r; s.P[:,i]=t
            else: s.R[:,i]=s.R[:,p]@r; s.P[:,i]=s.P[:,p]+(s.R[:,p]@t[...,None])[...,0]
        s.ix={n:i for i,n in enumerate(s.names)}; s.n=n
    def p(s,n): return s.P[:,s.ix[n]]
