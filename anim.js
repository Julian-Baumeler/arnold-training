// arnold · Training — skinned BodyParts3D rig + floor-only exercise animations
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

const V3=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const X=V3(1,0,0),Y=V3(0,1,0),Z=V3(0,0,1);
// weighted sum of vectors, normalized: nrm(v1,w1,v2,w2,...)
function nrm(...a){const r=V3();for(let i=0;i<a.length;i+=2)r.addScaledVector(a[i],a[i+1]);return r.normalize();}
const lerp=(a,b,t)=>a+(b-a)*t;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const ease=t=>0.5-0.5*Math.cos(Math.PI*clamp(t,0,1));

// ---------------- skeleton definition ----------------
const DEF=[['pelvis',null,'root','L3',.11],['spineLow','pelvis','L3','T12',.11],['spineMid','spineLow','T12','T6',.11],['chest','spineMid','T6','C7',.11],['neck','chest','C7','C1',.05],['head','neck','C1','headTop',.085]];
for(const S of ['L','R'])DEF.push(['clav'+S,'chest','clav'+S,'shoulder'+S,.04],['upperArm'+S,'clav'+S,'shoulder'+S,'elbow'+S,.045],['forearm'+S,'upperArm'+S,'elbow'+S,'wrist'+S,.04],['hand'+S,'forearm'+S,'wrist'+S,'handEnd'+S,.03],['thigh'+S,'pelvis','hip'+S,'knee'+S,.07],['shin'+S,'thigh'+S,'knee'+S,'ankle'+S,.05],['foot'+S,'shin'+S,'ankle'+S,'toe'+S,.035]);
const IDX={};DEF.forEach((d,i)=>IDX[d[0]]=i);

function basis(d,r){const x=d.clone().normalize();let y=r.clone().addScaledVector(x,-r.dot(x));if(y.lengthSq()<1e-8){y=Math.abs(x.y)<.9?Y.clone():Z.clone();y.addScaledVector(x,-y.dot(x));}y.normalize();const z=V3().crossVectors(x,y);return new THREE.Matrix4().makeBasis(x,y,z);}

class Rig{
  constructor(J){
    this.j={};for(const k in J)this.j[k]=V3(...J[k]);
    this.b={};
    for(const [n,p,h,t,r] of DEF){const head=this.j[h],tail=this.j[t];const rd=tail.clone().sub(head);
      const ref=n.startsWith('foot')?Y:Z;
      this.b[n]={n,p,head,tail,r,len:rd.length(),restDir:rd.clone().normalize(),restInv:basis(rd,ref).invert()};}
    this.Q={};this.J={};for(const n in this.b)this.Q[n]=new THREE.Quaternion();
    this.probes={};
  }
  aim(n,dir,ref){const b=this.b[n];const m=basis(dir,ref).multiply(b.restInv);this.Q[n].setFromRotationMatrix(m);}
  bodyQ(U,F){const L=V3().crossVectors(U,F);return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(L,U.clone().normalize(),F.clone().normalize()));}
  frame(){const q=this.Q.pelvis;return {U:Y.clone().applyQuaternion(q),F:Z.clone().applyQuaternion(q),L:X.clone().applyQuaternion(q)};}
  torso(q,bd={}){const ch=['pelvis','spineLow','spineMid','chest','neck','head'];const ang=[0,bd.low||0,bd.mid||0,bd.chest||0,bd.neck||0,bd.head||0];let a=0;
    ch.forEach((n,i)=>{a+=ang[i];this.Q[n].copy(q).multiply(new THREE.Quaternion().setFromAxisAngle(X,a));});
    this.clav('L',bd.clavL||0.03);this.clav('R',bd.clavR||0.03);}
  clav(S,e){this.Q['clav'+S].copy(this.Q.chest).multiply(new THREE.Quaternion().setFromAxisAngle(Z,S==='L'?e:-e));}
  arm(S,up,fo,palm,hand){up=up.clone().normalize();fo=fo.clone().normalize();hand=(hand||fo).clone().normalize();
    const fp=fo.clone().addScaledVector(up,-fo.dot(up));const k=clamp(fp.length()/0.3,0,1);
    const pp=palm.clone().addScaledVector(up,-palm.dot(up));
    const antU=(fp.lengthSq()>1e-6?fp.normalize():pp.clone()).multiplyScalar(k).add(pp.normalize().multiplyScalar(1-k));
    this.aim('upperArm'+S,up,antU);
    const a2=antU.clone().addScaledVector(fo,-antU.dot(fo)).normalize(),p2=palm.clone().addScaledVector(fo,-palm.dot(fo)).normalize();
    this.aim('forearm'+S,fo,a2.add(p2));this.aim('hand'+S,hand,palm);}
  leg(S,th,sh,foot,dors){th=th.clone().normalize();sh=sh.clone().normalize();
    const sp=sh.clone().addScaledVector(th,-sh.dot(th));let ant;
    const F=this.frame().F;const fp=F.clone().addScaledVector(th,-F.dot(th)).normalize();
    if(sp.length()>0.05){ant=sp.normalize().negate();const k=clamp(sp.length()/0.3,0,1);ant.multiplyScalar(1).lerp(fp,0).normalize();}else ant=fp;
    this.aim('thigh'+S,th,ant);const a2=ant.clone().addScaledVector(sh,-ant.dot(sh));this.aim('shin'+S,sh,a2);
    if(!foot){const a=0.0,b=1;foot=nrm(sh,a,a2.clone().normalize(),b);dors=nrm(sh,-b,a2.clone().normalize(),a);}
    this.aim('foot'+S,foot,dors);}
  legDirs(S,legDir,point=0.5){// straight leg + foot pointed by 'point' (0 neutral .. 1 fully pointed)
    const F=this.frame().F;const ant=F.clone().addScaledVector(legDir,-F.dot(legDir)).normalize();
    const a=Math.sin(point*1.25),b=Math.cos(point*1.25);this.leg(S,legDir,legDir,nrm(legDir,a,ant,b),nrm(legDir,-b,ant,a));}
  fk(root){this.J.pelvis=root.clone();for(const [n,p] of DEF){if(!p)continue;const b=this.b[n],pb=this.b[p];this.J[n]=b.head.clone().sub(pb.head).applyQuaternion(this.Q[p]).add(this.J[p]);}}
  tail(n){const b=this.b[n];return b.tail.clone().sub(b.head).applyQuaternion(this.Q[n]).add(this.J[n]);}
  pt(n,p){const b=this.b[n];return p.clone().sub(b.head).applyQuaternion(this.Q[n]).add(this.J[n]);}
  minY(bones){let m=1e9;for(const n of bones)for(const p of this.probes[n]||[]){const w=this.pt(n,p);if(w.y<m)m=w.y;}return m;}
  ik(S,T,pole,palm,hand){const s=this.J['upperArm'+S],a=this.b['upperArm'+S].len,b=this.b['forearm'+S].len;const d=T.clone().sub(s);
    const dist=clamp(d.length(),0.02,(a+b)*0.999);const dir=d.normalize();const ca=clamp((a*a+dist*dist-b*b)/(2*a*dist),-1,1),sa=Math.sqrt(1-ca*ca);
    const pp=pole.clone().addScaledVector(dir,-pole.dot(dir)).normalize();const el=s.clone().addScaledVector(dir,a*ca).addScaledVector(pp,a*sa);
    const wr=s.clone().addScaledVector(dir,dist);this.arm(S,el.clone().sub(s),wr.sub(el),palm,hand);}
  apply(bones){for(const [n,p] of DEF){const bone=bones[IDX[n]];if(!p){bone.position.copy(this.J.pelvis);bone.quaternion.copy(this.Q[n]);}else bone.quaternion.copy(this.Q[p]).invert().multiply(this.Q[n]);}}
}

// ---------------- weights ----------------
function cands(name,side){const n=name.replace(/\b(left|right) /g,'');const S=side==='C'?null:side;
  const arm=S?['clav'+S,'upperArm'+S,'forearm'+S,'hand'+S]:[];
  if(/\bfoot$/.test(name))return {c:['shin'+S,'foot'+S]};
  if(/\bhand$/.test(name))return {c:['forearm'+S,'hand'+S]};
  if(/metacarp|phalanx of .*(finger|thumb)|scaphoid|lunate|triquetr|pisiform|trapezium|trapezoid|capitate|hamate|lumbricals of hand|interossei of hand|pollicis brevis|opponens pollicis|adductor pollicis|minimi brevis of .*hand|minimi of hand|retinaculum of .*wrist/.test(name))return {c:['forearm'+S,'hand'+S]};
  if(/humerus|radius|ulna|biceps brachii|triceps|brachialis|brachioradialis|anconeus|flexor carpi|extensor carpi|palmaris|flexor digitorum superficialis|extensor digit(orum$|i minimi)|extensor digitorum$|pronator|supinator|abductor pollicis longus|extensor pollicis|extensor indicis|interosseous membrane of .*forearm/.test(n)&&!/femoris/.test(n))return {c:arm};
  if(/deltoid/.test(n))return {c:['chest','clav'+S,'upperArm'+S]};
  if(/scapula|clavicle|supraspinatus|subscapularis/.test(n))return {c:['chest','clav'+S]};
  if(/infraspinatus|teres|pectoralis major|latissimus/.test(n))return {c:['spineLow','spineMid','chest','clav'+S,'upperArm'+S],lim:'upperArm'+S};
  if(/phalanx of .*toe|talus|calcaneus|cuboid|cuneiform|navicular|metatars|hallucis brevis|digitorum brevis|of foot|plantar|accessorius|minimi brevis of .*foot|calcaneal tendon/.test(name))return {c:['shin'+S,'foot'+S]};
  if(/femur|tibia|fibula|patella|vastus|rectus femoris|sartorius|gracilis|adductor (longus|brevis|magnus|minimus)|biceps femoris|semitendinosus|semimembranosus|pectineus|tensor fasciae|gastrocnemius|soleus|tibialis|fibularis|extensor digitorum longus|extensor hallucis longus|plantaris|popliteus|membrane of .*leg/.test(n))return {c:['pelvis','thigh'+S,'shin'+S,'foot'+S]};
  if(/gluteus|piriformis|iliacus|psoas|hip bone|sacrum|coccyx/.test(n))return {c:S?['spineLow','pelvis','thigh'+S]:['spineLow','pelvis','thighL','thighR']};
  if(/trapezius|levator scapulae|sternocleidomastoid/.test(n))return {c:['spineMid','chest','neck','head',...(S?['clav'+S]:['clavL','clavR'])]};
  if(/bone|frontal|parietal|occipital|temporal|sphenoid|ethmoid|maxilla|mandible|vomer|zygomatic|nasal|lacrimal|palatine|eyeball|ear$|epicranius|temporalis|masseter|frontalis|occipitalis|orbicularis|buccinator|zygomaticus|levator labii|levator anguli|depressor|mentalis|risorius|procerus|corrugator|nasalis|temporoparietalis|pterygoid|eyebrow|nasal cartilages/.test(n)&&!/hip bone|hyoid/.test(n))return {c:['neck','head']};
  if(/cervical|atlas|axis|splenius|scalen|hyoid|omohyoid|sternohyoid|thyrohyoid|sternothyroid|platysma|digastric|stylohyoid|longus|capitis/.test(n))return {c:['chest','neck','head']};
  return {c:['pelvis','spineLow','spineMid','chest','neck']};
}
function segDist(p,a,b,out){const ab=b.clone().sub(a);const t=clamp(p.clone().sub(a).dot(ab)/ab.lengthSq(),0,1);out.t=t;return p.distanceTo(a.clone().addScaledVector(ab,t));}

// ---------------- exercises ----------------
// u = motion amount; each exercise: phases per variant, pose(rig,u,ctx), init(rig,variant)->ctx, cam dir
const side=(S,L)=>S==='L'?L.clone():L.clone().negate();
function proneQ(rig,a){return rig.bodyQ(V3(0,Math.sin(a),Math.cos(a)),V3(0,-Math.cos(a),Math.sin(a)));}
function bisect(f,lo,hi,n=32){let flo=f(lo);for(let i=0;i<n;i++){const m=(lo+hi)/2,fm=f(m);if((fm>0)===(flo>0)){lo=m;flo=fm;}else hi=m;}return (lo+hi)/2;}
const TORSO=['pelvis','spineLow','spineMid','chest'];
const BODY=['pelvis','spineLow','spineMid','chest','neck','head','thighL','thighR','shinL','shinR','footL','footR'];

// plank-type (push-up family): body pivots on toes (or knees), hands planted via IK
function plankBody(rig,a,o){const q=proneQ(rig,a);rig.torso(q,{neck:-0.04});const {U,F}=rig.frame();
  for(const S of ['L','R']){if(o.knees){const th=U.clone().negate();const sh=nrm(Z,-1,Y,-0.08);rig.leg(S,th,sh,nrm(Z,-1,Y,-0.25),nrm(Y,-1,Z,-0.2));}
    else rig.leg(S,U.clone().negate(),U.clone().negate(),nrm(F,1,U,0.12),nrm(U,1,F,-0.12));}
  rig.fk(V3());let anc;
  if(o.knees){anc=rig.J.shinL.clone().add(rig.J.shinR).multiplyScalar(.5);anc.y-=0.07;}else{anc=rig.tail('footL').add(rig.tail('footR')).multiplyScalar(.5);anc.y-=0.012;}
  rig.fk(V3(0,0,-0.75).sub(anc));}
function plankInit(rig,o){const L=rig.b.upperArmL.len+rig.b.forearmL.len;const ctx={};
  const shoulder=a=>{plankBody(rig,a,o);return rig.J.upperArmL.clone();};
  if(o.sphinx){ctx.aBot=bisect(a=>shoulder(a).y-(rig.b.upperArmL.len+0.04),0,0.9);const s0=shoulder(ctx.aBot);
    ctx.T={};for(const S of ['L','R']){const s=rig.J['upperArm'+S];ctx.T[S]=V3(s.x+(S==='L'?.02:-.02),0.032,s.z+rig.b.forearmL.len+0.01);}
    ctx.aTop=bisect(a=>{shoulder(a);return rig.J.upperArmL.distanceTo(ctx.T.L)-0.975*L;},ctx.aBot,1.2);}
  else{const off=o.off;
    ctx.aTop=bisect(a=>{const s=shoulder(a);const hx=o.abs?Math.abs(s.x)-off.x:off.x;return s.y-0.035-Math.sqrt(Math.max(0.01,(0.975*L)**2-hx*hx-off.z*off.z));},0,1.2);plankBody(rig,ctx.aTop,o);
    ctx.T={};for(const S of ['L','R']){const s=rig.J['upperArm'+S];const sx=S==='L'?1:-1;ctx.T[S]=o.abs?V3(sx*off.x,0.035,s.z+off.z):V3(s.x+sx*off.x,0.035,s.z+off.z);}
    ctx.aBot=bisect(a=>{plankBody(rig,a,o);return Math.min(rig.J.upperArmL.y-(o.shY||0.15),rig.minY(['chest','spineMid','spineLow','pelvis','head'])-0.025);},-0.35,ctx.aTop);}
  return ctx;}
function plankPose(rig,u,ctx,o){const a=o.sphinx?lerp(ctx.aBot,ctx.aTop,u):lerp(ctx.aTop,ctx.aBot,u);plankBody(rig,a,o);const {U}=rig.frame();
  for(const S of ['L','R']){const out=S==='L'?X:X.clone().negate();rig.ik(S,ctx.T[S],o.pole(out,U),V3(0,-1,0),o.hand(out));}rig.fk(rig.J.pelvis);}

// pike family: toes anchored, legs fixed in world, torso rotates around hips
function pikeBody(rig,b,legW){const U=V3(0,-Math.sin(b),Math.cos(b)),F=V3(0,-Math.cos(b),-Math.sin(b));rig.torso(rig.bodyQ(U,F),{neck:0.05});
  const leg=legW||nrm(U,-Math.cos(2.05),F,Math.sin(2.05));for(const S of ['L','R'])rig.leg(S,leg,leg,nrm(Y,-0.62,Z,0.78),nrm(Y,0.78,Z,0.62));
  rig.fk(V3());const anc=rig.tail('footL').add(rig.tail('footR')).multiplyScalar(.5);anc.y-=0.012;rig.fk(V3(0,0,-0.55).sub(anc));return leg;}
function pikeAt(rig,b,phi,ank){const U=V3(0,-Math.sin(b),Math.cos(b)),F=V3(0,-Math.cos(b),-Math.sin(b));rig.torso(rig.bodyQ(U,F),{neck:0.05});
  const leg=V3(0,-Math.sin(phi),-Math.cos(phi));for(const S of ['L','R'])rig.leg(S,leg,leg,nrm(Y,-0.62,Z,0.78),nrm(Y,0.78,Z,0.62));
  rig.fk(V3());const a=rig.J.footL.clone().add(rig.J.footR).multiplyScalar(.5);rig.fk(ank.clone().sub(a));}
function pikeInit(rig,o){const L=rig.b.upperArmL.len+rig.b.forearmL.len;const ctx={};
  const handY=b=>{pikeBody(rig,b);const U=V3(0,-Math.sin(b),Math.cos(b));return rig.J.upperArmL.y+U.y*0.97*L-0.035;};
  ctx.bTop=bisect(handY,0.5,1.45);ctx.leg=pikeBody(rig,ctx.bTop);const U=V3(0,-Math.sin(ctx.bTop),Math.cos(ctx.bTop));
  ctx.ank=rig.J.footL.clone().add(rig.J.footR).multiplyScalar(.5);ctx.phiTop=Math.atan2(-ctx.leg.y,-ctx.leg.z);
  ctx.T={};for(const S of ['L','R']){const s=rig.J['upperArm'+S].clone().addScaledVector(U,0.97*L);s.y=0.035;s.x+=(S==='L'?1:-1)*(o.wide||0.03);ctx.T[S]=s;}
  const bFor=phi=>bisect(b=>{pikeAt(rig,b,phi,ctx.ank);return rig.minY(['head'])-0.035;},0.3,1.6,22);
  const tz=ctx.T.L.z+(o.headFwd??0.03);
  ctx.phiBot=bisect(phi=>{const b=bFor(phi);pikeAt(rig,b,phi,ctx.ank);return rig.tail('head').z-tz;},ctx.phiTop-0.7,ctx.phiTop,22);ctx.bBot=bFor(ctx.phiBot);return ctx;}
function pikePose(rig,u,ctx){pikeAt(rig,lerp(ctx.bTop,ctx.bBot,u),lerp(ctx.phiTop,ctx.phiBot,u),ctx.ank);for(const S of ['L','R']){const out=S==='L'?X:X.clone().negate();rig.ik(S,ctx.T[S],nrm(out,0.45,Z,-0.9),V3(0,-1,0),nrm(Z,1,out,0.15));}rig.fk(rig.J.pelvis);}

// lying (prone / supine / side) poses grounded by probes
function ground(rig,bones,gap=0.0){rig.fk(V3());const m=rig.minY(bones);rig.fk(V3(0,-m+gap,0));}
function proneBase(rig,lift,legLift){rig.torso(proneQ(rig,0),{low:-0.05*lift,mid:-0.16*lift,chest:-0.14*lift,neck:-0.06*lift,head:0.08*lift});const {U,F}=rig.frame();
  for(const S of ['L','R']){const sx=S==='L'?1:-1;rig.legDirs(S,nrm(U,-1,F,-Math.sin(legLift),X,sx*0.03),0.85);}}
function armKeys(rig,keys,u){const i=clamp(Math.floor(u),0,keys.length-2),t=ease(u-i);const a=keys[i],b=keys[i+1];
  for(const S of ['L','R']){const f=k=>k(rig,S);const A=f(a),B=f(b);const up=A[0].clone().lerp(B[0],t),fo=A[1].clone().lerp(B[1],t),pa=A[2].clone().lerp(B[2],t);rig.arm(S,up,fo,pa);}}
function P(fn){return (rig,S)=>{const {U,F,L}=rig.frame();return fn(U,F,side(S,L));};}
const K={
  Y:P((U,F,s)=>{const d=nrm(U,0.86,s,0.5,F,-0.2);return [d,d,nrm(F,1,s,-0.3)];}),
  W:P((U,F,s)=>[nrm(s,0.8,U,-0.48,F,-0.3),nrm(U,0.86,s,0.3,F,-0.25),nrm(F,1)]),
  I:P((U,F,s)=>{const d=nrm(U,1,s,0.14,F,-0.02);return [d,d,nrm(F,1)];}),
  Wrow:P((U,F,s)=>[nrm(s,0.55,U,-0.38,F,-0.75),nrm(U,0.78,F,0.5,s,0.12),nrm(s,-1,F,0.4)]),
  T:P((U,F,s)=>{const d=nrm(s,1,F,-0.28,U,0.05);return [d,d,nrm(U,1,F,0.3)];}),
  Tdown:P((U,F,s)=>{const d=nrm(s,1,F,0.1,U,0.05);return [d,d,nrm(U,1,F,0.3)];}),
  Tup:P((U,F,s)=>{const d=nrm(s,1,F,-0.5,U,0.05);return [d,d,nrm(U,1,F,0.3)];}),
  Over:P((U,F,s)=>{const d=nrm(U,1,s,0.2,F,-0.28);return [d,d,nrm(F,1)];}),
  Hips:P((U,F,s)=>{const d=nrm(U,-1,s,0.3,F,-0.35);return [d,d,nrm(s,-1,F,0.5)];}),
};
function proneEx(keys,lift,legLift){return {init:()=>({}),pose:(rig,u)=>{proneBase(rig,lift,legLift);armKeys(rig,keys,u);ground(rig,BODY,0.0);}};}

function sidePlankBody(rig,inc,lying){const th=Math.PI/2-inc;const U=V3(-Math.sin(th),Math.cos(th),0),F=Z.clone();rig.torso(rig.bodyQ(U,F),{neck:lying?-0.15:0});
  for(const S of ['L','R'])rig.leg(S,U.clone().negate(),U.clone().negate(),nrm(F,1,U,-0.25),nrm(U,1,F,0.25));
  rig.fk(V3());const anc=rig.J.footR.clone();anc.y-=0.076;rig.fk(V3(0.8,0,0).sub(anc));}
function topArm(rig,a){const {U,L}=rig.frame();const d=nrm(U,-Math.cos(a),L,Math.sin(a));rig.arm('L',d,d,nrm(U,-Math.sin(a),L,-Math.cos(a)));}

const EXA={
 pushup:{cam:[0.9,0.42,0.7],variants:{
   easy:{o:{knees:true,off:V3(0.07,0,-0.03),pole:(o,U)=>nrm(o,0.62,U,-0.8,Y,0.12),hand:o=>nrm(Z,1,o,0.12)},ph:[[1,2,'Lower for 2 · elbows about 45°'],[1,0.6,'Chest just off the floor'],[0,1,'Press the floor away'],[0,0.7,'Knees down, hips in line with the shoulders']],anim:true},
   medium:{o:{off:V3(0.07,0,-0.03),pole:(o,U)=>nrm(o,0.62,U,-0.8,Y,0.12),hand:o=>nrm(Z,1,o,0.12)},ph:[[1,2,'Lower for 2 · elbows about 45°'],[1,2,'Pause 2 s · chest just off the floor'],[0,1,'Press the floor away'],[0,0.8,'Brace · body in one straight line']],anim:true},
   hard:{o:{off:V3(0.07,0,-0.03),pole:(o,U)=>nrm(o,0.62,U,-0.8,Y,0.12),hand:o=>nrm(Z,1,o,0.12)},ph:[[1,3,'Lower for 3 · elbows about 45°'],[1,1,'Pause at the bottom'],[0,1,'Press the floor away'],[0,0.8,'Brace · body in one straight line']],anim:false,note:'Animation shows a slow standard push-up; for the archer version keep one arm straight out to the side.'}},
   init:(rig,v)=>plankInit(rig,v.o),pose:(rig,u,c,v)=>plankPose(rig,u,c,v.o)},
 diamond:{cam:[0.9,0.42,0.7],variants:{
   easy:{o:{knees:true,abs:true,off:V3(0.05,0,-0.13),pole:(o,U)=>nrm(o,0.35,U,-0.92,Y,0.1),hand:o=>nrm(Z,0.6,o,-0.8)},ph:[[1,2,'Elbows brush the ribs'],[1,0.4,'Chest to the hands'],[0,1.2,'Press · squeeze the triceps'],[0,0.7,'Knees down, hips in line']],anim:true},
   medium:{o:{abs:true,off:V3(0.05,0,-0.13),pole:(o,U)=>nrm(o,0.35,U,-0.92,Y,0.1),hand:o=>nrm(Z,0.6,o,-0.8)},ph:[[1,2,'Elbows brush the ribs'],[1,0.4,'Chest to the hands'],[0,1.2,'Press · squeeze the triceps'],[0,0.7,'Hips level, no sagging']],anim:true},
   hard:{o:{off:V3(0.0,0,-0.19),chestGap:0.07,pole:(o,U)=>nrm(U,-1,o,0.2,Y,0.15),hand:o=>nrm(o,1,Z,-0.45)},ph:[[1,2,'Lean forward over the hands'],[1,0.4,'Elbows tight to the ribs'],[0,1.2,'Press, keep the lean'],[0,0.7,'Hands by the lower ribs']],anim:true}},
   init:(rig,v)=>plankInit(rig,v.o),pose:(rig,u,c,v)=>plankPose(rig,u,c,v.o)},
 sphinx:{cam:[0.9,0.38,0.6],variants:{
   easy:{o:{sphinx:true,knees:true,pole:(o,U)=>nrm(Z,-1,Y,-0.5,o,0.12),hand:o=>nrm(Z,1,o,0.05)},ph:[[1,1.4,'Press from forearms to hands'],[1,0.6,'Elbows straight · triceps tight'],[0,2,'Lower to the forearms with control'],[0,0.7,'Knees down · ribs tucked']],anim:true},
   medium:{o:{sphinx:true,pole:(o,U)=>nrm(Z,-1,Y,-0.5,o,0.12),hand:o=>nrm(Z,1,o,0.05)},ph:[[1,1.4,'Press from forearms to hands'],[1,0.6,'Elbows straight · triceps tight'],[0,2,'Lower to the forearms with control'],[0,0.7,'Forearm plank · ribs down']],anim:true},
   hard:{o:{sphinx:true,pole:(o,U)=>nrm(Z,-1,Y,-0.5,o,0.12),hand:o=>nrm(Z,1,o,0.05)},ph:[[1,2,'Press mostly with one arm'],[1,0.6,'Other hand only for balance'],[0,3,'Lower for 3'],[0,0.7,'Swap sides each set']],anim:false,note:'Animation shows the two-arm press-up; on the hard rung one hand only touches the floor.'}},
   init:(rig,v)=>plankInit(rig,v.o),pose:(rig,u,c,v)=>plankPose(rig,u,c,v.o)},
 pike:{cam:[1,0.25,0.45],variants:{
   easy:{o:{},ph:[[1,2,'Lower the head toward the floor'],[1,0.5,'Head between the hands'],[0,1.2,'Press back up through the shoulders'],[0,0.8,'Hips stay high']],anim:false,note:'Animation shows the standard pike; on the easy rung keep your knees on the floor.'},
   medium:{o:{},ph:[[1,2,'Lower the head toward the floor'],[1,0.5,'Head between the hands, hips high'],[0,1.2,'Press back up through the shoulders'],[0,0.8,'Elbows about 45°, not flared']],anim:true},
   hard:{o:{},ph:[[1,4,'Lower for 4'],[1,1,'Pause 1 s at the floor'],[0,1.2,'Press back up'],[0,0.8,'Hips stay stacked high']],anim:true}},
   init:(rig,v)=>pikeInit(rig,v.o),pose:(rig,u,c)=>pikePose(rig,u,c)},
 lateral:{cam:[0.12,0.3,1],variants:{
   easy:{ph:[[1,3,'Lead with the elbow · 3 s up'],[1,0.4,'Stop at vertical'],[0,3,'3 s down'],[0,0.5,'Head rests on the bottom arm']],anim:true,
     init:()=>({}),pose:(rig,u)=>{sidePlankBody(rig,0,true);const {U,L}=rig.frame();const d=nrm(U,1,L,-0.12);rig.arm('R',d,d,nrm(L,-1));topArm(rig,lerp(0.12,Math.PI/2,u));ground(rig,[...BODY,'upperArmR','forearmR']);}},
   medium:{ph:[[1,3,'Lead with the elbow · 3 s up'],[1,0.4,'Stop at vertical · no shrug'],[0,3,'3 s down, under control'],[0,0.5,'Hips up · body in a straight line']],anim:true,
     init:rig=>{const ctx={};ctx.inc=bisect(i=>{sidePlankBody(rig,i);return rig.J.upperArmR.y-(rig.b.upperArmR.len+0.06);},0.05,0.8);sidePlankBody(rig,ctx.inc);const s=rig.J.upperArmR;ctx.T=V3(s.x,0.05,s.z+rig.b.forearmR.len);return ctx;},
     pose:(rig,u,c)=>{sidePlankBody(rig,c.inc);rig.ik('R',c.T,nrm(Y,-1,Z,-0.3),V3(0,-1,0),nrm(Z,1,X,0.1));topArm(rig,lerp(0.18,Math.PI/2+c.inc*0.6,u));rig.fk(rig.J.pelvis);}},
   hard:{ph:[[1,2,'Wide hands · lower the head'],[1,0.5,'Hips high'],[0,1.2,'Press up'],[0,0.8,'Hands 1.5× shoulder width']],anim:true,
     init:rig=>pikeInit(rig,{wide:0.13}),pose:(rig,u,c)=>pikePose(rig,u,c),cam:[1,0.3,0.6]}},
   init:(rig,v)=>v.init(rig),pose:(rig,u,c,v)=>v.pose(rig,u,c)},
 pulldown:{cam:[0.8,1.05,0.75],variants:{
   easy:{ex:proneEx([K.Y,K.W],1,0),ph:[[1,1.4,'Drive the elbows to your ribs'],[1,3,'Hold the W · squeeze 3 s'],[0,1.4,'Reach long to the Y'],[0,0.6,'Chest lifted · legs down']],anim:true},
   medium:{ex:proneEx([K.Y,K.W],1,0.16),ph:[[1,1.4,'Drive the elbows to your ribs'],[1,3,'Hold the W · squeeze 3 s'],[0,1.4,'Reach long to the Y'],[0,0.6,'Chest and legs lifted · neck long']],anim:true},
   hard:{ex:proneEx([K.Y,K.W],1,0.16),ph:[[1,1.2,'Pull hard through the elbows'],[1,1,'Squeeze the lats'],[0,1.2,'Reach long'],[0,0.6,'Keep the chest up']],anim:false,note:'Animation shows the Superman pulldown; commando-crawl pulls drag the body forward along the floor instead.'}},
   init:()=>({}),pose:(rig,u,c,v)=>v.ex.pose(rig,u)},
 row:{cam:[0.85,1.0,0.6],variants:{
   easy:{ex:proneEx([K.I,K.Wrow],0.8,0),ph:[[1,1.2,'Pull the elbows back and up'],[1,2,'Squeeze the shoulder blades'],[0,1.4,'Reach forward with control'],[0,0.5,'Chest lifted · legs relaxed']],anim:true},
   medium:{ex:proneEx([K.I,K.Wrow],1,0.16),ph:[[1,1.2,'Pull the elbows back and up'],[1,3,'Hold 3 s · squeeze the shoulder blades'],[0,1.4,'Reach forward with control'],[0,0.5,'Chest and legs lifted']],anim:true},
   hard:{ex:proneEx([K.I,K.Y,K.T,K.W],1,0.16),ph:[[1,1.2,'Y · thumbs up, arms long'],[1,1,'Hold the Y'],[2,1.2,'T · sweep wide'],[2,1,'Hold the T'],[3,1.2,'W · elbows to the ribs'],[3,1,'Hold the W'],[0,1.6,'Reach long, reset']],anim:true}},
   init:()=>({}),pose:(rig,u,c,v)=>v.ex.pose(rig,u)},
 rearfly:{cam:[0.85,1.0,0.6],variants:{
   easy:{ex:proneEx([K.Tdown,K.Tup],0.7,0),ph:[[1,1.2,'Sweep the arms wide · thumbs up'],[1,1,'Squeeze at the top'],[0,1.6,'Lower slowly'],[0,0.5,'Neck long, eyes down']],anim:true},
   medium:{ex:proneEx([K.Tdown,K.Tup],0.7,0),ph:[[1,1.5,'Sweep the arms wide · thumbs up'],[1,3,'Hold 3 s · squeeze'],[0,4,'Lower for 4'],[0,0.5,'Neck long, eyes down']],anim:true},
   hard:{ex:proneEx([K.Over,K.T,K.Hips,K.T,K.Over],0.8,0),ph:[[2,4,'Sweep overhead to the hips · 4 s'],[2,0.4,'Hands hover by the hips'],[4,4,'Sweep back overhead · 4 s'],[4,0.4,'Arms never touch the floor']],anim:true}},
   init:()=>({}),pose:(rig,u,c,v)=>{if(v.ex&&u>=4)u=0;v.ex.pose(rig,u);} },
 curl:{cam:[-0.5,0.22,1],variants:{
   easy:{ph:[[1,3,'Curl against your own hand · 3 s'],[1,0.4,'Squeeze the biceps'],[0,3,'Lower for 3 · keep pressing'],[0,0.4,'Moderate resistance']],anim:true},
   medium:{ph:[[1,3,'Curl against your own hand · 3 s'],[1,0.4,'Squeeze the biceps'],[0,4,'Lower for 4 · keep pressing'],[0,0.4,'Elbow pinned to your side']],anim:true},
   hard:{ph:[[1,3,'Max resistance · curl slowly'],[1,0.4,'Squeeze'],[0,5,'Lower for 5 · resist hard'],[0,0.4,'Swap arms each set']],anim:true}},
   init:()=>({}),pose:(rig,u)=>{rig.torso(new THREE.Quaternion(),{});for(const S of ['L','R'])rig.leg(S,rig.b['thigh'+S].restDir,rig.b['shin'+S].restDir,rig.b['foot'+S].restDir,Y);
     const c=lerp(0.12,2.3,u);const fo=nrm(Y,-Math.cos(c),Z,Math.sin(c),X,0.06);const palm=nrm(Z,Math.cos(c),Y,Math.sin(c));rig.arm('R',nrm(Y,-1,Z,0.1,X,-0.08),fo,palm);
     ground(rig,['footL','footR','shinL','shinR']);const w=rig.tail('forearmR');rig.ik('L',w.clone().addScaledVector(palm,0.045).addScaledVector(X,0.075),nrm(X,0.8,Y,-0.5,Z,-0.3),palm.clone().negate(),nrm(X,-1,palm,-0.15));rig.fk(rig.J.pelvis);}},
 legraise:{cam:[1,0.38,-0.2],variants:{
   easy:{ph:[[1,1.5,'Curl the hips off the floor'],[1,0.5,'Knees toward the chest'],[0,2,'Lower with control'],[0,0.4,'Low back stays down']],anim:true},
   medium:{ph:[[1,1.5,'Raise the legs to vertical'],[1,0.4,'Low back pressed down'],[0,3,'Lower for 3 · stop above the floor'],[0,0.4,'Brace the abs']],anim:true},
   hard:{ph:[[1,1.4,'Reach hands to feet · V-up'],[1,0.4,'Balance on the hips'],[0,3,'Lower for 3'],[0,0.4,'Hover, do not relax']],anim:true}},
   init:()=>({}),pose:(rig,u,c,v)=>{const supU=V3(0,0,-1),supF=V3(0,1,0);const key=v.key;
     if(key==='easy'){const t=0.45*ease(u);const q=rig.bodyQ(nrm(supU,Math.cos(t),supF,-Math.sin(t)),nrm(supF,Math.cos(t),supU,Math.sin(t)));rig.torso(q,{low:t*0.5,mid:t*0.4,chest:t*0.1});}
     else if(key==='hard'){const t=0.95*u;rig.torso(rig.bodyQ(supU,supF),{low:0.25*t,mid:0.45*t,chest:0.3*t});}
     else rig.torso(rig.bodyQ(supU,supF),{low:0.04});
     const {U,F,L}=rig.frame();
     for(const S of ['L','R']){const s=side(S,L);
       if(key==='hard'){const leg=nrm(supU,-Math.cos(0.08+1.05*u),supF,Math.sin(0.08+1.05*u),s,0.03);rig.legDirs(S,leg,0.7);}
       else if(key==='easy'){const h=lerp(1.0,1.95,u);const th=nrm(U,-Math.cos(h),F,Math.sin(h),s,0.04);const ant=nrm(F,Math.cos(h),U,Math.sin(h));const sh=nrm(th,Math.cos(1.6),ant,-Math.sin(1.6));rig.leg(S,th,sh,nrm(sh,0.6,ant,0.8),nrm(sh,-0.8,ant,0.6));}
       else{const h=lerp(0.1,1.52,u);rig.legDirs(S,nrm(U,-Math.cos(h),F,Math.sin(h),s,0.03),0.7);}}
     rig.fk(V3());
     for(const S of ['L','R']){const s=side(S,L);if(key==='hard'){const sh=rig.J['upperArm'+S];const ank=rig.J['foot'+S];const toFeet=ank.clone().sub(sh).normalize();const over=nrm(U,1,s,0.12,F,-0.12);const d=over.clone().lerp(toFeet,ease(u)).normalize();rig.arm(S,d,d,nrm(F,-1));}
       else{const d=nrm(U,-1,s,0.12,F,-0.2);rig.arm(S,d,d,nrm(F,-1));}}
     ground(rig,['pelvis','spineLow','spineMid','chest','head','upperArmL','upperArmR','forearmL','forearmR']);}},
};
for(const id in EXA)for(const k in EXA[id].variants)EXA[id].variants[k].key=k;

// ---------------- loader / runtime ----------------
export async function createAnimator({url,jointsUrl,materials,onProgress}){
  const J=await (await fetch(jointsUrl)).json();const rig=new Rig(J);
  const loader=new GLTFLoader();loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf=await new Promise((res,rej)=>loader.load(url,res,e=>onProgress&&e.total&&onProgress(e.loaded/e.total),rej));
  gltf.scene.updateMatrixWorld(true);
  const groups={};const probeAcc={};for(const n in rig.b)probeAcc[n]=[];
  const tmp=V3(),o={};
  gltf.scene.traverse(m=>{if(!m.isMesh)return;let n=m,name='';while(n){if(n.name&&n.name.includes('|')){name=n.name;break;}n=n.parent;}
    const [kind,g,sd,fid,label0]=name.split('|');const label=(label0||'').replace(/_/g,' ');let geo=m.geometry.clone();geo.applyMatrix4(m.matrixWorld);
    for(const k of Object.keys(geo.attributes))if(k!=='position'&&k!=='normal')geo.deleteAttribute(k);
    if(!geo.attributes.normal)geo.computeVertexNormals();
    {const na=geo.attributes.normal;let bad=0;for(let i=0;i<na.count;i++){if(Math.hypot(na.getX(i),na.getY(i),na.getZ(i))<1e-4)bad++;}
     if(bad){const c=geo.clone();c.computeVertexNormals();const cn=c.attributes.normal;for(let i=0;i<na.count;i++){if(Math.hypot(na.getX(i),na.getY(i),na.getZ(i))<1e-4){let x=cn.getX(i),y=cn.getY(i),z=cn.getZ(i);if(!(Math.hypot(x,y,z)>1e-4)){x=0;y=1;z=0;}na.setXYZ(i,x,y,z);}}}}
    const pos=geo.attributes.position,N=pos.count;const si=new Uint16Array(N*4),sw=new Float32Array(N*4);
    const {c,lim}=cands(label,sd);const cb=c.filter(x=>rig.b[x]);
    for(let i=0;i<N;i++){tmp.fromBufferAttribute(pos,i);const ws=[];
      for(const bn of cb){const b=rig.b[bn];const d=segDist(tmp,b.head,b.tail,o);let w=1/Math.max(1e-6,Math.pow(d/b.r,4));
        if(bn===lim){const t=o.t;w*=t<0.12?1:t>0.38?0:1-(t-0.12)/0.26;}ws.push([w,IDX[bn],bn]);}
      ws.sort((a,b)=>b[0]-a[0]);const top=ws.slice(0,4);const s=top.reduce((a,b)=>a+b[0],0)||1;
      top.forEach((w,k)=>{si[i*4+k]=w[1];sw[i*4+k]=w[0]/s;});
      if(top[0][0]/s>0.92&&(i%7===0))probeAcc[top[0][2]].push(tmp.clone());}
    geo.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(si,4));geo.setAttribute('skinWeight',new THREE.Float32BufferAttribute(sw,4));
    const key=g||(kind==='bone'?'_bone':kind==='tendon'?'_tendon':'_muscle');(groups[key]=groups[key]||[]).push(geo);});
  for(const n in probeAcc){const a=probeAcc[n];const step=Math.max(1,Math.floor(a.length/90));rig.probes[n]=a.filter((_,i)=>i%step===0);}
  // bones
  const bones=DEF.map(([n])=>{const b=new THREE.Bone();b.name=n;return b;});
  DEF.forEach(([n,p],i)=>{if(p){bones[IDX[p]].add(bones[i]);bones[i].position.copy(rig.b[n].head).sub(rig.b[p].head);}else bones[i].position.copy(rig.b[n].head);});
  const root=new THREE.Group();root.add(bones[0]);root.updateMatrixWorld(true);
  const skeleton=new THREE.Skeleton(bones);
  for(const key in groups){const geo=mergeGeometries(groups[key],false);const mat=key==='_bone'?materials.bone:key==='_tendon'?materials.tendon:key==='_muscle'?materials.muscle:materials.groups[key];
    const sm=new THREE.SkinnedMesh(geo,mat);sm.frustumCulled=false;sm.castShadow=true;sm.receiveShadow=true;root.add(sm);sm.bind(skeleton);}
  // ----- runtime -----
  const A={root,rig,ex:null,variant:'medium',t:0,speed:1,playing:true,ctx:null,u:0,phase:0,freeze:null};
  A.list=Object.keys(EXA);
  A.set=(id,variant)=>{A.ex=id;A.variant=EXA[id].variants[variant]?variant:'medium';const e=EXA[id],v=e.variants[A.variant];A.ctx=e.init(rig,v);A.t=0;A.phases=v.ph;A.dur=v.ph.reduce((s,p)=>s+p[1],0);A.anim=v.anim;A.note=v.note||'';A.cam=v.cam||e.cam;A.lift=0;if(['pulldown','row','rearfly','legraise'].includes(id)||(id==='lateral'&&A.variant==='easy')){const us=v.ph.map(p=>p[0]);const mx=Math.max(...us);let m=1e9;for(let k=0;k<=6;k++){A.pose(mx*k/6);m=Math.min(m,A.trueMinY());}A.lift=Math.max(0,-m)+0.002;}A.pose(0);};
  A.trueMinY=()=>{let m=1e9;const w=V3();for(const sm of root.children){if(!sm.isSkinnedMesh)continue;sm.skeleton.update();const n=sm.geometry.attributes.position.count;for(let i=0;i<n;i+=11){sm.getVertexPosition(i,w);if(w.y<m)m=w.y;}}return m;};
  A.pose=u=>{const e=EXA[A.ex],v=e.variants[A.variant];e.pose(rig,u,A.ctx,v);if(A.lift)rig.J.pelvis.y+=A.lift;rig.apply(bones);root.updateMatrixWorld(true);A.u=u;};
  A.uAt=t=>{let acc=0,prev=A.phases[A.phases.length-1][0];for(let i=0;i<A.phases.length;i++){const [u,d]=A.phases[i];if(t<acc+d){return {u:lerp(prev,u,ease((t-acc)/d)),i,p:(t-acc)/d};}acc+=d;prev=u;}return {u:A.phases[A.phases.length-1][0],i:A.phases.length-1,p:1};};
  A.update=dt=>{if(!A.ex)return null;if(A.freeze!=null){A.pose(A.freeze);return {i:0,p:0};}if(A.playing)A.t=(A.t+dt*A.speed)%A.dur;const r=A.uAt(A.t);A.pose(r.u);A.phase=r.i;return r;};
  A.bounds=()=>{const box=new THREE.Box3();const save=A.u;const us=[];A.phases.forEach(p=>us.push(p[0]));const mx=Math.max(...us),mn=Math.min(...us);
    for(let k=0;k<=8;k++){A.pose(lerp(mn,mx,k/8));for(const n in rig.J){box.expandByPoint(rig.J[n]);box.expandByPoint(rig.tail(n));}}A.pose(save);box.expandByScalar(0.1);return box;};
  A.points=()=>{const pts=[];const save=A.u;const us=A.phases.map(p=>p[0]);const mx=Math.max(...us),mn=Math.min(...us);for(let k=0;k<=8;k++){A.pose(lerp(mn,mx,k/8));for(const n in rig.J){pts.push(rig.J[n].clone(),rig.tail(n).clone());}}A.pose(save);return pts;};
  A.hits=id=>EXA[id]?true:false;
  return A;
}
