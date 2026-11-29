import * as T from 'three';

const group = () => new T.Group();
const mat = (color, extra={}) => new T.MeshStandardMaterial({color,roughness:.72,...extra});
const ochre=mat(0xc49b4b,{metalness:.49,roughness:.32}), keyMetal=mat(0xedc86e,{metalness:.38,roughness:.34});
function mesh(parent,geo,material,x=0,y=0,z=0){
  const object=new T.Mesh(geo,material);object.position.set(x,y,z);parent.add(object);return object;
}
function box(p,m,w,h,d,x,y,z){return mesh(p,new T.BoxGeometry(w,h,d),m,x,y,z);}
function sphere(p,m,r,x,y,z){return mesh(p,new T.SphereGeometry(r,16,10),m,x,y,z);}
function turn(p,m,points,x=0,y=0,z=0){
  return mesh(p,new T.LatheGeometry(points.map(([r,h])=>new T.Vector2(r,h)),40),m,x,y,z);
}
function branch(p,m,points,radius){
  const curve=new T.CatmullRomCurve3(points.map(a=>new T.Vector3(...a)));
  return mesh(p,new T.TubeGeometry(curve,9,radius,7,false),m);
}
export function key(){
  const g=group();
  const ring=(r,t,x)=>{const v=mesh(g,new T.TorusGeometry(r,t,8,30),keyMetal,x,.0065,0);v.rotation.x=Math.PI/2;return v;};
  ring(.028,.0055,-.055).scale.y=.76;
  ring(.010,.0035,-.061);box(g,keyMetal,.113,.009,.013,.024,.007,0);
  box(g,keyMetal,.012,.011,.032,.073,.007,.011);box(g,keyMetal,.008,.009,.023,.050,.007,.008);
  for(const x of [-.028,-.017])box(g,ochre,.005,.013,.018,x,.007,0);
  g.rotation.y=-.37;return g;
}
function timber(){
  const canvas=document.createElement('canvas');canvas.width=256;canvas.height=128;
  const ctx=canvas.getContext('2d');ctx.fillStyle='#aa7850';ctx.fillRect(0,0,256,128);
  let seed=37;const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  for(let i=0;i<350;i++){
    const y=random()*128;ctx.strokeStyle=i%4?'rgba(82,49,31,.17)':'rgba(241,185,111,.30)';
    ctx.lineWidth=.25+random()*1.1;ctx.beginPath();ctx.moveTo(-1,y);
    ctx.bezierCurveTo(80,y+7*random()-3,165,y-4*random(),258,y+random()*4-2);ctx.stroke();
  }
  const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;return tex;
}
export function cabinet(){
  const root=group(),drawer=group();root.add(drawer);
  const wood=mat(0xcfab86,{map:timber()}),dark=mat(0x66422e),trim=mat(0x805136),lining=mat(0x576851);
  for(const x of [-.32,.32])for(const z of [-.145,.145])
    turn(root,trim,[[.024,0],[.034,.022],[.028,.056],[.031,.19]],x,0,z);
  box(root,wood,.75,.06,.43,0,.19,0);
  box(root,wood,.038,.56,.40,-.348,.50,0);box(root,wood,.038,.56,.40,.348,.50,0);
  box(root,dark,.66,.54,.02,0,.50,-.19);
  box(root,wood,.68,.272,.038,0,.36,.18);box(root,trim,.59,.20,.012,0,.36,.206);
  box(root,wood,.55,.167,.016,0,.36,.216);box(root,dark,.69,.025,.40,0,.521,0);
  box(root,wood,.79,.045,.46,0,.802,0);box(root,trim,.76,.018,.43,0,.773,0);
  box(drawer,wood,.65,.02,.366,0,.545,.003);box(drawer,lining,.62,.006,.332,0,.559,.008);
  for(const x of [-.315,.315])box(drawer,wood,.015,.124,.354,x,.612,0);
  box(drawer,wood,.64,.12,.014,0,.610,-.174);
  box(drawer,wood,.687,.226,.033,0,.653,.195);box(drawer,trim,.60,.157,.014,0,.653,.217);
  box(drawer,wood,.568,.129,.012,0,.653,.226);
  sphere(drawer,ochre,.028,0,.675,.249).scale.z=.74;
  box(drawer,dark,.008,.016,.006,0,.612,.237);sphere(drawer,dark,.006,0,.622,.236);
  return {root,drawer};
}
export function vase(){
  const g=group(),glaze=mat(0x327b8b,{roughness:.29,side:T.DoubleSide}), ivory=mat(0xddd29f);
  turn(g,glaze,[[.001,0],[.053,0],[.059,.014],[.078,.065],[.074,.11],[.047,.159],[.031,.184],[.031,.22],[.038,.229],[.031,.234],[.026,.229],[.025,.201]]);
  for(const [h,r] of [[.022,.063],[.156,.050],[.223,.035]])turn(g,ivory,[[r,h],[r+.001,h+.003]]);
  return g;
}
function blade(p,material,length,width,bend){
  const vertices=[],idx=[];
  for(let j=0;j<=7;j++){
    const t=j/7,w=width*(.025+Math.sin(Math.PI*t)**.76);
    vertices.push(-w,t*length,bend*t*t,w,t*length,bend*t*t,0,t*length,bend*t*t+w*.35);
    if(j<7){const k=j*3;idx.push(k,k+3,k+2,k+2,k+3,k+5,k+2,k+5,k+1,k+1,k+5,k+4);}
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geo.setIndex(idx);geo.computeVertexNormals();return mesh(p,geo,material);
}
export function bouquet(){
  const g=group(),green=mat(0x4d693b),leaf=mat(0x637e45,{side:T.DoubleSide});
  const petals=[0xe6a031,0xf4c343,0xf2ad24,0xf6cf62].map(c=>mat(c,{side:T.DoubleSide}));
  const heart=mat(0x71441f),seed=mat(0x96602b);
  const heads=[[-.073,.34,.018,.74,.45],[.04,.378,-.015,.91,-.20],[.082,.279,.04,.74,.71],[-.003,.294,.055,.70,-.22],[-.039,.257,-.045,.65,2.8]];
  heads.forEach(([x,h,z,size,yaw],i)=>{
    branch(g,green,[[x*.06,0,z*.06],[x*.22,h*.40,z*.24],[x*.8,h*.8,z*.8],[x,h,z]],.003);
    const l=blade(g,leaf,.09,.018,-.025);l.position.set(x*.45,h*.53,z*.5);l.rotation.set(.28,i*.84,(i%2?1:-1)*.83);
    const flower=group();g.add(flower);flower.position.set(x,h,z);flower.scale.setScalar(size);flower.rotation.set(-.43,yaw,i*.21);
    for(let k=0;k<23;k++){const ang=k*2.39996;const petal=blade(flower,petals[(i+k)%4],k<12?.056:.048,.009,k<12?-.011:.004);
      petal.position.set(-.015*Math.sin(ang),.015*Math.cos(ang),k<12?0:.003);petal.rotation.z=ang;}
    sphere(flower,heart,.021,0,0,.005).scale.z=.54;
    for(let j=0;j<18;j++){const ang=j*2.4,r=.017*Math.sqrt(j/18);sphere(flower,seed,.0018,r*Math.cos(ang),r*Math.sin(ang),.0145);}
  });
  const tie=mesh(g,new T.TorusGeometry(.012,.0025,6,14),ochre,0,.109,0);tie.rotation.x=Math.PI/2;
  return g;
}
