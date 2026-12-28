"""python3 bake.py <folder with the .bvh files>: writes assets/f/motion.bin."""
from clips import *; from scipy.spatial.transform import Rotation as Ro
import os; OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../../assets/f/motion.bin')
def pack(ch,meta,path):
    head={'_':meta}; buf=bytearray()
    for n,(a,m) in ch.items():
        while len(buf)%4: buf.append(0)
        head[n]=dict(o=len(buf),n=int(a.size),t={'int16':'h','float32':'f'}[str(a.dtype)],**m); buf+=a.tobytes()
    s=json.dumps(head,separators=(',',':')).encode(); s+=b' '*(-(len(s)+4)%4); open(path,'wb').write(np.uint32(len(s)).tobytes()+s+bytes(buf)); return len(buf)+len(s)+4
ch={}
# punches: angles in 1/50 degree, lengths in 1/8000 m, the way along the punch in 1/8000
KEY=CH+['ox','oy','oz','a','rx','ry','rz','ex','ey','ez']; dur={}
for k,(n,h,t,a,b,m) in C.items():
    o,i=clip(n,h,t,a,b,m); print(k,i['pre'],i['post'],'a min',i['amin'],'dist',i['dist']); M=np.stack([o[c]*(50 if c in CH and c not in 'xyz' else 8000) for c in KEY]); ch['p:'+k]=(np.clip(np.round(M),-32767,32767).astype(np.int16),dict(pre=i['pre'],post=i['post'],h=o['hand']))
# guard loops: difference from the mean, 20 per second, end faded into the beginning
IK=['py','pp','pr','cy','cp','cr','hy','hp','hr','x','y','z']
for k,(n,t0,t1) in dict(calm=('15_13',10.43,12.87),busy=('13_18',3.63,6.35)).items():
    b=load(n); F=np.arange(int(t0/b.dt),int(t1/b.dt)); Y=gf(np.unwrap(yawof(b)),30); a=(b.p('LeftToeBase')-b.p('RightToeBase'))[F].mean(0); yy=Y[F].mean(); mir=(a@[np.sin(yy),0,np.cos(yy)])<0; o=params(b,F,yy+np.radians(-32 if mir else 32),mir); V=[gf(o[c],1.5) for c in IK]+[gf(glove(o,q)[:,j]-o['head'][:,j],1.5) for q in 'LR' for j in range(3)]; V=np.stack(V); V-=V.mean(1,keepdims=True); w=int(.7/b.dt); r=np.linspace(0,1,w); r=r*r*(3-2*r); L=V.shape[1]-w; X=V[:,:L].copy(); X[:,:w]=V[:,:w]*r+V[:,L:]*(1-r); N=int(round(L*b.dt*20)); X=np.stack([np.interp(np.linspace(0,L,N,endpoint=False),np.arange(L+1),np.append(v,v[0])) for v in X]); X[:9]*=50; X[9:]*=8000; ch['i:'+k]=(np.round(X).astype(np.int16),dict(d=N/20,n2=N)); print(k,mir,N/20,'s bob',(X[10]/8000).std().round(3),'yaw',(X[3]/50).std().round(1),'hands',(X[12:]/8000).std(1).round(3))
# whole body: global rotation of every bone, root in the frame of the standing man (feet at 0, looking along +z)
B=['Hips','LowerBack','Spine','Spine1','Neck1','Head','LeftShoulder','LeftArm','LeftForeArm','LeftHand','RightShoulder','RightArm','RightForeArm','RightHand','LeftUpLeg','LeftLeg','LeftFoot','LeftToeBase','RightUpLeg','RightLeg','RightFoot','RightToeBase']; NEXT={'LeftArm':'LeftForeArm','LeftForeArm':'LeftHand','RightArm':'RightForeArm','RightForeArm':'RightHand','LeftUpLeg':'LeftLeg','LeftLeg':'LeftFoot','RightUpLeg':'RightLeg','RightLeg':'RightFoot','LeftFoot':'LeftToeBase','RightFoot':'RightToeBase'}
rest={}
for k,(n,t0,t1,stand,fps) in dict(back=('90_18',.52,1.80,0,40),front=('140_01',.62,5.30,1,24),side=('140_03',.70,6.45,1,24),rise=('140_08',.62,5.80,1,24)).items():
    b=load(n); T=np.arange(t0,t1+1e-6,1/fps); F=T/b.dt; f0=np.floor(F).astype(int); fr=F-f0; leg=np.linalg.norm(b.off[b.ix['LeftLeg']])+np.linalg.norm(b.off[b.ix['LeftFoot']]); s=.86/leg; fs=int((t1 if stand else t0)/b.dt); A=ry(-yawof(b)[fs]); O=(b.p('LeftFoot')[fs]+b.p('RightFoot')[fs])/2; fl=np.percentile(np.minimum(b.p('LeftToeBase')[int(t0/b.dt):int(t1/b.dt),1],b.p('RightToeBase')[int(t0/b.dt):int(t1/b.dt),1]),5)
    R=A@b.R[:,[b.ix[q] for q in B]]; Q=Ro.from_matrix(R.reshape(-1,3,3)).as_quat().reshape(R.shape[0],-1,4)
    for i in range(1,len(Q)): d=(Q[i]*Q[i-1]).sum(-1)<0; Q[i][d]*=-1
    q=Q[f0]*(1-fr)[:,None,None]+Q[f0+1]*fr[:,None,None]; q/=np.linalg.norm(q,axis=-1,keepdims=True); P=b.p('Hips'); p=P[f0]*(1-fr)[:,None]+P[f0+1]*fr[:,None]; p=((p-[O[0],fl,O[2]])@A.T)*s; ch['b:'+k]=(np.round(q*32000).astype(np.int16),dict(fps=fps,f=len(T),stand=stand)); ch['r:'+k]=(np.round(p*8000).astype(np.int16),{}); rest={x:(b.off[b.ix[y]]/np.linalg.norm(b.off[b.ix[y]])).round(4).tolist() for x,y in NEXT.items()}
    hd=((b.p('Head')-b.p('Hips'))[[int(t0/b.dt),int(t1/b.dt)]]@A.T); print(k,len(T),'frames root from',p[0].round(2),'to',p[-1].round(2),'head dir start',np.degrees(np.arctan2(hd[0,0],hd[0,2])).round(),'end',np.degrees(np.arctan2(hd[1,0],hd[1,2])).round())
    ch['b:'+k][1]['rest']=[rest.get(x) for x in B]
print(pack(ch,dict(keys=KEY,na=NA,nb=NB,ikeys=IK,bones=B),OUT)//1024,'KB')
