const {dados:gameData,texturaLocal}=window.campoDeBatalha;
const $=id=>document.getElementById(id);
const isCampaignPage=document.body.dataset.modo==='campanha';
const mapSelect=$('map'),gameTypeSelect=$('gameType');
const campaignChoice=$('campaignChoice');
const finalTestButton=$('testFinal'),endVictoryButton=$('endVictory');
const selectedMap=()=>isCampaignPage?'campaign':mapSelect.value;
const cv=$('c'),fx=$('fx'),g=fx.getContext('2d');
const gl=cv.getContext('webgl',{antialias:false,alpha:false,powerPreference:'high-performance'});
let W=1,H=1,s=null,clock=0,redraw=true,renderScale=1,slowFrames=0,fastFrames=0,graphicsLost=false;
const cam={yaw:0,pitch:0},EYE=[0,1.65,0],keys={};
const touchState={move:null,look:null,x:0,y:0},touchLayer=$('touch'),joystick=$('joystick');
let locked=false,hadLock=false,releasingLock=false;
const gun={fire:false,h:1.65,jy:0,fy:0,vy:0,rec:0,rescope:false,kick:0,flash:0,cool:0,scope:false,zoom:4,z:1,bob:0,moving:0,gcd:0},sparks=[],grens=[],booms=[];
const ARMS={...gameData.armas.familias};
const weaponCategories=gameData.armas.categorias;
const quickSniper='rem700';
const SEC=new Set(),bs=()=>ARMS[s.arm].base||s.arm;

for(const category of weaponCategories){
  for(const {id,nome,base,estatisticas} of category.armas){
    ARMS[id]={...ARMS[base],name:nome,base,...estatisticas};
    if(category.secundaria)SEC.add(id);
  }
}
const setSlot=k=>{if(SEC.has(k))s.sec=k;else s.prim=k;};

const DIFF=gameData.partidas.dificuldades;
const fmtT=v=>{v=Math.ceil(v);return Math.floor(v/60)+':'+String(v%60).padStart(2,'0');};
const TEAM_MODES=gameData.partidas.modosEmEquipe;

/* ---------- matemática ---------- */
const mul=(a,b)=>{const o=new Float32Array(16);for(let c=0;c<4;c++)for(let r=0;r<4;r++)for(let k=0;k<4;k++)o[c*4+r]+=a[k*4+r]*b[c*4+k];return o;};
const I=()=>new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]);
const Ry=a=>{const m=I(),c=Math.cos(a),n=Math.sin(a);m[0]=c;m[2]=-n;m[8]=n;m[10]=c;return m;};
const T=(x,y,z)=>{const m=I();m[12]=x;m[13]=y;m[14]=z;return m;};
const S=(x,y,z)=>{const m=I();m[0]=x;m[5]=y;m[10]=z;return m;};
const Rx=a=>{const m=I(),c=Math.cos(a),n=Math.sin(a);m[5]=c;m[6]=n;m[9]=-n;m[10]=c;return m;};
const chain=(...m)=>m.reduce(mul);
const persp=(fy,asp,n,f)=>{const t=1/Math.tan(fy/2);return new Float32Array([t/asp,0,0,0,0,t,0,0,0,0,(f+n)/(n-f),-1,0,0,2*f*n/(n-f),0]);};
const basis=()=>{const cy=Math.cos(cam.yaw),sy=Math.sin(cam.yaw),cp=Math.cos(cam.pitch),sp=Math.sin(cam.pitch);
  return {r:[cy,0,sy],u:[-sy*sp,cp,cy*sp],f:[sy*cp,sp,-cy*cp]};};
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const view=()=>{const {r,u,f}=basis();return new Float32Array([r[0],u[0],-f[0],0,r[1],u[1],-f[1],0,r[2],u[2],-f[2],0,-dot(r,EYE),-dot(u,EYE),dot(f,EYE),1]);};
const baseFov=()=>{const h=+$('fov').value*Math.PI/180;const v=2*Math.atan(Math.tan(h/2)*9/16);
  return W<H?Math.min(1.5,2*Math.atan(Math.tan(v/2)*1.5)):v;};
const fovY=()=>2*Math.atan(Math.tan(baseFov()/2)/gun.z);
const rand=(a,b)=>a+Math.random()*(b-a);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
function vegetationRandom(seed){
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

/* ---------- WebGL ---------- */
let U={},aP,aN,aC,cube,ball,foliage,cyl,cone,treeWood,treeCrowns,firBough,fernMesh,grassMesh,boundMesh=null,worldBatches=null;
const IDENTITY=I(),defaultAtmosphere=[.74,.83,.91];
// Each material stores the tile index, repetitions per meter, strength, and source color.
const surfaceMaterials=gameData.materiais.padroes;
let surfaceImage=null,surfaceTextures=[],boundSurface=null,activeSurfacePattern=-1,activeSoilBias=-1;
let bunkerLightMap=null,bunkerLightOwner=null,bunkerLightRevision=-1;
let bunkerLightDataOwner=null,bunkerLightDataRevision=-1;
function uploadSurfaceTextures(){
  if(graphicsLost||!surfaceImage?.naturalWidth)return;
  const {colunas,linhas,piso}=gameData.materiais.atlas;
  const width=surfaceImage.width/colunas,height=surfaceImage.height/linhas;
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');
  gl.activeTexture(gl.TEXTURE0);
  for(let i=0;i<colunas*linhas;i++){
    ctx.drawImage(surfaceImage,i%colunas*width,Math.floor(i/colunas)*height,width,height,0,0,width,height);
    const texture=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,canvas);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    surfaceTextures[i]=texture;
  }
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D,surfaceTextures[piso]);
  gl.activeTexture(gl.TEXTURE0);
  boundSurface=null;activeSurfacePattern=-1;redraw=true;
}
function initSurfaceTextures(){
  surfaceTextures=[];activeSurfacePattern=activeSoilBias=-1;
  const pixel=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D,pixel);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([255,255,255,255]));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,pixel);gl.activeTexture(gl.TEXTURE0);
  boundSurface=pixel;
  gl.uniform1i(U.uAlbedo,0);gl.uniform1i(U.uSoil,1);
  if(surfaceImage?.complete)uploadSurfaceTextures();
  else if(!surfaceImage){
    surfaceImage=new Image();
    surfaceImage.onload=uploadSurfaceTextures;
    surfaceImage.src=texturaLocal??gameData.materiais.atlas.arquivo;
  }
}
function canopyVertices(variant,rows,sides,leafCount){
  const rng=vegetationRandom(316+variant*907),vertices=[];
  const surface=(a,b)=>{
    const sin=Math.sin(a),normal=[sin*Math.cos(b),Math.cos(a),sin*Math.sin(b)];
    const lobes=.94+.14*sin*Math.sin(b*3+a*4+variant)+.10*sin*Math.cos(b*5-a*3)+.07*Math.cos(a*7);
    return {p:[normal[0]*lobes,normal[1]*lobes+.06*sin*Math.sin(b*2),normal[2]*lobes],normal};
  };
  const vertex=v=>vertices.push(...v.p,...v.normal);
  for(let i=0;i<rows;i++)for(let j=0;j<sides;j++){
    const a=Math.PI*i/rows,b=Math.PI*(i+1)/rows,c=2*Math.PI*j/sides,d=2*Math.PI*(j+1)/sides;
    const p=surface(a,c),q=surface(b,c),r=surface(b,d),s=surface(a,d);
    if(i<rows-1){vertex(p);vertex(q);vertex(r);}
    if(i>0){vertex(p);vertex(r);vertex(s);}
  }
  for(let i=0;i<leafCount;i++){
    const a=.38+rng()*2.42,b=i*2.399+rng()*.48,{p,normal}=surface(a,b);
    const cross=[-Math.sin(b),0,Math.cos(b)],length=.10+rng()*.15,width=.065+rng()*.065;
    const tip=p.map((v,j)=>v+normal[j]*length+(j===1?.055:0));
    const root=p.map((v,j)=>v-normal[j]*.24);
    const side=sgn=>p.map((v,j)=>v+cross[j]*width*sgn-normal[j]*.08);
    for(const point of [root,side(1),tip,root,tip,side(-1)])vertices.push(...point,...normal);
  }
  return vertices;
}
function firBoughVertices(){
  const sections=[[.12,-.08,.09],[.36,-.25,.57],[.59,-.38,.72],[.32,-.15,.53],[.19,-.13,.38],[.035,.04,.045]];
  const vertices=[],edges=6;
  const point=(i,j)=>{
    const [width,center,height]=sections[i],angle=j*Math.PI*2/edges,dx=Math.cos(angle),dy=Math.sin(angle);
    const skew=1+.13*Math.sin(i*4.8+j*1.9);
    return [width*dx*skew,center+height*dy,-1+2*i/(sections.length-1),dx,dy,.24*(i/(sections.length-1)-.5)];
  };
  for(let i=0;i<sections.length-1;i++)for(let j=0;j<edges;j++){
    const a=point(i,j),b=point(i+1,j),c=point(i+1,(j+1)%edges),d=point(i,(j+1)%edges);
    vertices.push(...a,...b,...c,...a,...c,...d);
  }
  for(const side of [-1,1])for(let i=1;i<4;i++){
    const [width,center]=sections[i],z=-1+.4*i;
    vertices.push(side*width*.72,center,z-.22,side,.22,0,side*(width+.23),center-.12,z+.24,side,.22,0,side*width*.7,center+.11,z+.13,side,.22,0);
  }
  return vertices;
}
function fernVertices(){
  const vertices=[],normal=[0,.88,.38];
  const stem=t=>[0,Math.sin(t*2.35)*.66,t];
  const v=p=>vertices.push(...p,...normal);
  for(let i=0;i<8;i++){
    const t=i/8,after=(i+1)/8,[,y,z]=stem(t),[,yy,zz]=stem(after);
    for(const p of [[-.025,y,z],[.025,y,z],[.012,yy,zz],[-.025,y,z],[.012,yy,zz],[-.012,yy,zz]])v(p);
    if(i===0)continue;
    const length=.49*Math.sin((t+.04)*Math.PI)**.73;
    for(const sign of [-1,1]){
      const leaf=(u,edge)=>{
        const taper=Math.sin(Math.PI*u);
        const width=taper*(.062-i*.003),arch=.058*taper-.071*u*u;
        return [sign*length*u,y+arch-Math.abs(edge)*width*.62,z+.18*u+edge*width];
      };
      for(const [from,to] of [[0,.26],[.26,.63],[.63,.84],[.84,1]]){
        for(const edge of [-1,1]){
          const a=leaf(from,0),b=leaf(from,edge),c=leaf(to,0),d=leaf(to,edge);
          if(from>0){v(a);v(b);v(c);}
          if(to<1){v(b);v(d);v(c);}
        }
      }
    }
  }
  return vertices;
}
function grassVertices(){
  const rng=vegetationRandom(522),vertices=[];
  for(let i=0;i<8;i++){
    const angle=i*2.399+rng()*.35,dx=Math.sin(angle),dz=Math.cos(angle),h=.59+rng()*.41,bend=.22+rng()*.35;
    const center=(t,side)=>{
      const sideWidth=(1-t)*(.037+rng()*.014)*side;
      return [dx*(.08+bend*t*t)+dz*sideWidth,h*t,dz*(.08+bend*t*t)-dx*sideWidth];
    };
    const normal=[dx,.31,dz],a=center(0,-1),b=center(0,1),c=center(.62,-1),d=center(.62,1),tip=center(1,0);
    for(const p of [a,b,c,b,d,c,c,d,tip])vertices.push(...p,...normal);
  }
  return vertices;
}
const modelMeshes={};
function loftVertices(rows,outline,smooth=true){
  const vertices=[],count=outline.length;
  const rings=rows.map(([y,w,d,offset=0])=>outline.map(([x,z])=>[x*w,y,z*d+offset]));
  const at=(row,col)=>rings[row][(col+count)%count];
  const normal=(row,col)=>vn(vx(vs(at(row,col+1),at(row,col-1)),vs(at(Math.min(row+1,rings.length-1),col),at(Math.max(row-1,0),col))));
  const emit=(point,n)=>vertices.push(...point,...n);
  for(let row=0;row<rings.length-1;row++)for(let col=0;col<count;col++){
    const a=at(row,col),b=at(row,col+1),c=at(row+1,col),d=at(row+1,col+1);
    const flat=vn(vx(vs(b,a),vs(c,a)));
    const points=[[a,row,col],[b,row,col+1],[c,row+1,col],[b,row,col+1],[d,row+1,col+1],[c,row+1,col]];
    for(const [p,r,i] of points)emit(p,smooth?normal(r,i):flat);
  }
  for(const row of [0,rings.length-1]){
    const n=[0,row===0?-1:1,0],center=[0,rows[row][0],rows[row][3]||0];
    for(let col=0;col<count;col++){emit(center,n);emit(at(row,col),n);emit(at(row,col+1),n);}
  }
  return vertices;
}
function tubeVertices(sides=14){
  const vertices=[];
  for(let i=0;i<sides;i++){
    const a=i*2*Math.PI/sides,b=(i+1)*2*Math.PI/sides;
    const point=(r,y,t)=>[Math.sin(t)*r,y,Math.cos(t)*r];
    const emit=(r,y,t,n)=>vertices.push(...point(r,y,t),...n);
    for(const r of [.5,.29]){
      const sign=r>.4?1:-1,n=t=>[Math.sin(t)*sign,0,Math.cos(t)*sign];
      for(const [y,t] of [[-.5,a],[-.5,b],[.5,a],[-.5,b],[.5,b],[.5,a]])emit(r,y,t,n(t));
    }
    for(const y of [-.5,.5])for(const [r,t] of [[.29,a],[.5,a],[.5,b],[.29,a],[.5,b],[.29,b]])emit(r,y,t,[0,2*y,0]);
  }
  return vertices;
}
function initPropModels(){
  const {contornos,malhas}=gameData.modelos;
  const {lados,raio}=contornos.elipse;
  const ellipse=Array.from({length:lados},(_,i)=>{
    const angle=i*(2/lados)*Math.PI;
    return [raio*Math.sin(angle),raio*Math.cos(angle)];
  });
  const outlines={...contornos,elipse:ellipse};
  for(const [id,{perfil,contorno='elipse',suave=true}] of Object.entries(malhas)){
    modelMeshes[id]=makeMesh(loftVertices(perfil,outlines[contorno],suave));
  }
  modelMeshes.tube=makeMesh(tubeVertices());
}
function initGL(){
  const sh=(t,src)=>{const o=gl.createShader(t);gl.shaderSource(o,src);gl.compileShader(o);
    if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw new Error(gl.getShaderInfoLog(o));return o;};
  const p=gl.createProgram();
  gl.attachShader(p,sh(gl.VERTEX_SHADER,`
    attribute vec3 aP,aN,aC;uniform mat4 uVP,uM;varying vec3 vW,vN,vC;varying mediump vec2 vLocalUV;
    void main(){
      vec4 w=uM*vec4(aP,1.);
      vLocalUV=abs(aN.y)>.5?aP.xz:(abs(aN.x)>.5?aP.zy:aP.xy);
      vec3 x=uM[0].xyz,y=uM[1].xyz,z=uM[2].xyz;
      vW=w.xyz;
      vN=x*aN.x/max(dot(x,x),.00000001)+y*aN.y/max(dot(y,y),.00000001)+z*aN.z/max(dot(z,z),.00000001);
      vC=aC;gl_Position=uVP*w;
    }`));
  gl.attachShader(p,sh(gl.FRAGMENT_SHADER,`
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    varying vec3 vW,vN,vC;uniform vec3 uEye,uAtmosphere;uniform float uPat,uFog,uGlow,uA,uTime,uUnderground,uSoilBias,uBiome;
    varying mediump vec2 vLocalUV;
    uniform sampler2D uAlbedo,uSoil,uBunkerLight;uniform vec4 uSurface,uBunkerLightBounds;
    float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
    float nz(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x),f.y);}
    float fbm(vec2 p){return .5*nz(p)+.25*nz(p*2.03)+.125*nz(p*4.1)+.0625*nz(p*8.3);}
    void main(){
      vec3 n=normalize(vN),c=vC,fc=uAtmosphere,L=normalize(vec3(.65,.62,.35));
      if(abs(uPat-3.)<.5){
        vec3 d=normalize(vW-uEye);float e=d.y;
        vec3 s=mix(fc,fc*vec3(.67,.82,1.),smoothstep(0.,.3,e));s=mix(s,fc*vec3(.42,.61,.91),smoothstep(.25,.95,e));
        float sd=max(dot(d,L),0.);s+=vec3(1.,.9,.6)*(pow(sd,600.)*2.+pow(sd,12.)*.25);
        s=mix(s,vec3(1.),smoothstep(.45,.8,fbm(d.xz/(e+.25)*1.3))*.8*smoothstep(.02,.25,e));
        vec2 q=normalize(d.xz+.0001);
        float m1=.09+.1*nz(q*2.3+2.)+.04*nz(q*7.+5.),m2=.04+.05*nz(q*4.1+9.)+.025*nz(q*13.);
        s=mix(s,vec3(.6,.71,.83),step(e,m1)*.9);s=mix(s,vec3(.38,.52,.5),step(e,m2));
        if(uBiome>1.5){
          s=mix(fc,vec3(.35,.48,.65),smoothstep(0.,.67,e));
          s=mix(s,vec3(.9,.94,1.),fbm(d.xz/(e+.35)*1.5)*.23);
        }else if(uBiome>.5){
          s=mix(fc,vec3(.47,.62,.73),smoothstep(.0,.66,e));
          s+=vec3(1.,.65,.28)*(pow(sd,510.)*1.7+pow(sd,20.)*.18);
          s=mix(s,fc*vec3(.96,.88,.74),step(e,m1*.58)*.35);
        }
        gl_FragColor=vec4(s,1.);return;
      }
      vec2 q=abs(n.y)>.5?vW.xz:(abs(n.x)>.5?vW.zy:vW.xy);
      float P=uPat;
      if(uSurface.z>0.){
        vec2 uv=(P>=19.?vLocalUV+.5:vec2(q.x,-q.y))*uSurface.xy;
        if(abs(P-5.)<.5){
          vec2 terrain=vW.xz;
          float variation=nz(terrain*.23);
          vec2 drift=vec2(variation,nz(terrain.yx*.19+5.));
          uv=terrain*uSurface.xy+drift*.19;
          vec3 grass=texture2D(uAlbedo,uv).rgb*vec3(.97,1.09,.96);
          vec3 soil=texture2D(uSoil,uv*1.23+.31).rgb;
          float green=clamp(.49+(vC.g-vC.r)*7.+variation*.47-uSoilBias,0.,1.);
          vec3 ground=mix(soil,grass,green)*mix(.85,1.14,variation);
          c=mix(c,ground*1.11,uSurface.z);
          if(uBiome>1.5){
            float ice=texture2D(uSoil,terrain*.73+.26).r;
            c=vC*mix(.81,1.055,variation)*mix(.88,1.08,ice);
          }else if(uBiome>.5){
            float ripple=sin(terrain.x*1.8+terrain.y*2.9+variation*5.);
            c=vC*(.83+.38*dot(soil,vec3(.3,.55,.15))+.047*ripple);
          }
        }else{
          vec3 texel=texture2D(uAlbedo,uv).rgb;
          float light=dot(texel,vec3(.2126,.7152,.0722));
          vec3 color=mix(c*(.62+light*.94),texel,uSurface.w);
          c=mix(c,color,uSurface.z);
          if(P<2.5){
            vec2 t=fract(q/(P>1.5?1.:2.)),edge=min(t,1.-t);
            c*=mix(.66,1.,smoothstep(0.,.033,min(edge.x,edge.y)));
          }else if(abs(P-4.)<.5){
            float ridge=sin((abs(n.y)>.5?q.y:q.x)*12.);
            c*=.97+.09*ridge;
          }else if(abs(P-9.)<.5){
            float seam=abs(fract(q.x*.42+.02)-.5);
            c*=mix(.78,1.,1.-smoothstep(.477,.5,seam));
          }else if(abs(P-14.)<.5){
            c*=mix(1.,.45,smoothstep(.66,.83,nz(q*vec2(2.9,16.))));
          }
        }
      }
      else if(P>.5&&P<2.5){vec2 t=q/(P>1.5?1.:2.);vec2 e=min(fract(t),1.-fract(t));
        c*=(.88+.14*hash(floor(t))+.08*fbm(q*.8))*mix(.7,1.,smoothstep(0.,.025,min(e.x,e.y)));}
      else if(abs(P-4.)<.5){float r=abs(n.y)>.5?sin(q.y*11.):sin(q.x*11.);c*=(.82+.1*r)*(.85+.3*fbm(q*2.));}
      else if(abs(P-5.)<.5){c*=.78+.5*fbm(vW.xz*.6)+.12*nz(vW.xz*9.);}
      else if(abs(P-6.)<.5){float e=fract(q.y*3.);c*=(.82+.3*nz(q*vec2(14.,2.)))*mix(.7,1.,smoothstep(0.,.04,min(e,1.-e)));}
      else if(abs(P-7.)<.5){vec2 t=q*vec2(2.,4.5);t.x+=floor(t.y)*.5;vec2 e=min(fract(t),1.-fract(t));c*=(.85+.2*hash(floor(t)))*mix(.6,1.,smoothstep(0.,.18,min(e.x,e.y)));}
      else if(abs(P-8.)<.5){c*=.79+.33*nz(q*3.)+.14*nz(q*12.);}
      else if(abs(P-9.)<.5){
        float panel=fract(q.x*.42+.02),seam=min(panel,1.-panel);
        c*=(.91+.19*fbm(q*1.8))*mix(.58,1.,smoothstep(0.,.018,seam));
      }
      else if(abs(P-10.)<.5)c*=.79+.28*fbm(q*3.)+.14*nz(q*19.);
      else if(abs(P-11.)<.5){
        vec2 p=vW.xz-vec2(-52.,-64.),shore=abs(p)-vec2(18.,13.);
        if(length(max(shore+4.,0.))>4.)discard;
        float ripples=sin(p.x*1.2+p.y*2.3+uTime*1.7)*sin(p.y*1.7-uTime*.8);
        c+=.10*ripples+vec3(.09,.13,.15)*pow(1.-abs(n.y*normalize(vW-uEye).y),2.);
      }
      else if(abs(P-12.)<.5){
        float grain=nz(q*vec2(17.,1.3));
        c*=.65+.58*smoothstep(.08,.78,grain)+.16*nz(q*4.);
      }
      else if(abs(P-13.)<.5){
        float mottled=nz(q*5.2)+nz(q*20.)*.5;
        c*=.60+.62*mottled;
        c+=vec3(.040,.035,.005)*max(0.,n.y);
      }
      else if(abs(P-14.)<.5){
        float marks=smoothstep(.66,.83,nz(q*vec2(2.9,16.)));
        c*=mix(.88+.15*nz(q*8.),.34,marks);
      }
      else if(abs(P-15.)<.5){
        vec2 flow=vec2(q.x-uTime*.83,q.y);
        float ripple=.5+.5*sin(dot(flow,vec2(1.15,4.1))+nz(flow*.66)*8.);
        float glint=smoothstep(.66,.94,ripple*nz(flow*vec2(.75,2.6)));
        float reflection=pow(1.-abs(normalize(vW-uEye).y),3.);
        c=c*(.92+.15*ripple)+glint*vec3(.19,.25,.22)+reflection*vec3(.075,.11,.13);
      }
      else if(abs(P-16.)<.5){
        vec2 grain=abs(n.y)>.5?q.yx:q;
        c*=.89+.22*nz(grain*vec2(16.,1.2))+.11*nz(grain*vec2(33.,.6));
      }
      if(abs(n.y)<.5&&P>.5)c*=mix(.7,1.,smoothstep(0.,1.3,vW.y));
      float sun=max(dot(n,L),0.);
      vec3 amb=mix(vec3(.46,.42,.37),vec3(.55,.63,.74),n.y*.5+.5);
      vec3 lit=mix(c*(amb*.8+sun*vec3(1.,.93,.8)*.78),vC,uGlow);
      if(uUnderground>.5){
        vec2 site=uFog<.01?uEye.xz:vW.xz;
        vec2 bulbs=texture2D(uBunkerLight,(site-uBunkerLightBounds.xy)/uBunkerLightBounds.zw).rg;
        vec3 light=bulbs.r*vec3(.94,.83,.66)+bulbs.g*vec3(.77,.94,1.);
        lit=mix(c*light*(.74+abs(n.y)*.26),vC,uGlow);
      }
      float f=clamp((length(vW-uEye)-18.)/50.,0.,.8)*uFog;
      gl_FragColor=vec4(mix(lit,fc,f),uA);
    }`));
  gl.linkProgram(p);
  if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(p));
  gl.useProgram(p);
  ['uVP','uM','uPat','uFog','uGlow','uA','uEye','uAtmosphere','uTime','uUnderground','uAlbedo','uSoil','uSoilBias','uSurface','uBunkerLight','uBunkerLightBounds','uBiome']
    .forEach(n=>U[n]=gl.getUniformLocation(p,n));
  initSurfaceTextures();
  initBunkerLightMap();
  aP=gl.getAttribLocation(p,'aP');aN=gl.getAttribLocation(p,'aN');aC=gl.getAttribLocation(p,'aC');
  gl.enableVertexAttribArray(aP);gl.enableVertexAttribArray(aN);
  const cd=[];
  for(let a=0;a<3;a++)for(const d of[-1,1]){
    const n=[0,0,0];n[a]=d;
    const v=(i,j)=>{const q=[0,0,0];q[a]=d*.5;q[(a+1)%3]=i*.5;q[(a+2)%3]=j*.5;cd.push(...q,...n);};
    v(-1,-1);v(1,-1);v(1,1);v(-1,-1);v(1,1);v(-1,1);
  }
  const sphere=(N,M)=>{
    const data=[];
    const sp=(i,j)=>{const a=Math.PI*i/N,b=2*Math.PI*j/M,q=[Math.sin(a)*Math.cos(b),Math.cos(a),Math.sin(a)*Math.sin(b)];data.push(...q,...q);};
    for(let i=0;i<N;i++)for(let j=0;j<M;j++){sp(i,j);sp(i+1,j);sp(i+1,j+1);sp(i,j);sp(i+1,j+1);sp(i,j+1);}
    return data;
  };
  const lathe=(rt,N=18)=>{const d=[],rb=.5,r2=rt*.5,sl=rb-r2,nl=Math.hypot(1,sl),
    P=(an,r,y,nx,ny,nz)=>d.push(r*Math.cos(an),y,r*Math.sin(an),nx,ny,nz);
    for(let i=0;i<N;i++){const a=6.2832*i/N,b=6.2832*(i+1)/N,s=(an,r,y)=>P(an,r,y,Math.cos(an)/nl,sl/nl,Math.sin(an)/nl);
      s(a,rb,-.5);s(b,rb,-.5);s(b,r2,.5);s(a,rb,-.5);s(b,r2,.5);s(a,r2,.5);
      P(0,0,-.5,0,-1,0);P(b,rb,-.5,0,-1,0);P(a,rb,-.5,0,-1,0);
      if(r2>0){P(0,0,.5,0,1,0);P(a,r2,.5,0,1,0);P(b,r2,.5,0,1,0);}}
    return d;};
  cube=makeMesh(cd);ball=makeMesh(sphere(14,20));foliage=makeMesh(sphere(4,7));cyl=makeMesh(lathe(1));cone=makeMesh(lathe(0));
  treeWood=makeMesh(lathe(.48,6));
  treeCrowns=[makeMesh(canopyVertices(2,4,8,16)),makeMesh(canopyVertices(5,4,9,19)),makeMesh(canopyVertices(4,3,7,0))];
  firBough=makeMesh(firBoughVertices());
  fernMesh=makeMesh(fernVertices());grassMesh=makeMesh(grassVertices());
  initPropModels();
  gl.enable(gl.DEPTH_TEST);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
}
function makeMesh(vertices,colored=false,indices=null){
  const data=vertices instanceof Float32Array?vertices:new Float32Array(vertices);
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
  let indexBuffer=null;
  if(indices){
    indexBuffer=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
  }
  boundMesh=null;
  return {buffer,indexBuffer,colored,count:indices?.length??data.length/(colored?9:6),data:colored?null:data};
}
function drawMesh(mesh,color){
  if(boundMesh!==mesh){
    boundMesh=mesh;
    const stride=mesh.colored?36:24;
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh.buffer);
    gl.vertexAttribPointer(aP,3,gl.FLOAT,false,stride,0);gl.vertexAttribPointer(aN,3,gl.FLOAT,false,stride,12);
    if(mesh.colored){gl.enableVertexAttribArray(aC);gl.vertexAttribPointer(aC,3,gl.FLOAT,false,stride,24);}
    else gl.disableVertexAttribArray(aC);
  }
  if(color)gl.vertexAttrib3fv(aC,color);
  if(mesh.indexBuffer){
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,mesh.indexBuffer);gl.drawElements(gl.TRIANGLES,mesh.count,gl.UNSIGNED_SHORT,0);
  }else gl.drawArrays(gl.TRIANGLES,0,mesh.count);
}
function material(o){
  const pattern=o.pat||0,soil=o.soil||0;
  if(activeSurfacePattern!==pattern){
    const style=surfaceMaterials[pattern],texture=style&&surfaceTextures[style[0]];
    if(texture){
      if(texture!==boundSurface){gl.bindTexture(gl.TEXTURE_2D,texture);boundSurface=texture;}
      gl.uniform4f(U.uSurface,style[1],style[2],style[3],style[4]);
    }else gl.uniform4f(U.uSurface,0,0,0,0);
    gl.uniform1f(U.uPat,pattern);activeSurfacePattern=pattern;
  }
  if(activeSoilBias!==soil){gl.uniform1f(U.uSoilBias,soil);activeSoilBias=soil;}
  gl.uniform1f(U.uFog,o.fog??1);gl.uniform1f(U.uGlow,o.glow||0);gl.uniform1f(U.uA,o.a||1);
}
function put(shape,m,col,o={}){
  gl.uniformMatrix4fv(U.uM,false,m);material(o);drawMesh(shape,col);
}
const box=(x,y,z,w,h,d,col,o)=>put(cube,chain(T(x,y,z),S(w,h,d)),col,o);

/* ---------- cenário ---------- */
// caixas: [x, y, z, largura, altura, profundidade, cor, tipo]
const {wood,metal,conc,sand,jer}=gameData.materiais.paleta;
const tower=(x,z)=>{const o=[[x,2,z,4,4,4,[.55,.52,.46],'N']];for(let i=0;i<10;i++){const t=(i+1)*.4;o.push([x,t/2,z+2.2+(9-i)*.4,2.4,t,.4,[.5,.48,.43],'Q']);}return o;};
const arenaSolids=[
  ...tower(...gameData.mapas.arena.torre),...gameData.mapas.arena.obstaculos,
  ...gameData.mapas.arena.postes.flatMap(z=>[-16.4,16.4].map(x=>[x,3.4,z,.22,6.8,.22,[.3,.3,.32],'P']))
];
let WL=null,WS=[];
const fxs=[];
/* mapa 2: paisagem (campo aberto) */
function makeField(seed,proc){
  let sd=seed||11;const rnd=()=>(sd=sd*16807%2147483647)/2147483647;
  const out=[],wd=[.45,.32,.2],wood2=[.5,.34,.2];
  const ok=(x,z,r)=>Math.abs(x)>4&&!(Math.abs(x)>27&&z>-44&&z<-20)&&!(x>-37&&x<-15&&z>-56&&z<-40)&&!out.some(b=>b[7]!=='X'&&Math.hypot(x-b[0],z-b[2])<b[3]/2+b[5]/2+r);
  out.push([0,.7,-78.3,86,1.4,.4,wd,'X'],[0,.7,14.3,86,1.4,.4,wd,'X'],[-42.3,.7,-32,.4,1.4,93,wd,'X'],[42.3,.7,-32,.4,1.4,93,wd,'X']);
  if(!proc)out.push(...tower(24,-36),[-15,1.4,-30,7,2.8,5.5,wood2,'H'],[17,1.1,-52,4,2.2,3.2,[.45,.3,.18],'H']);
  if(!proc)for(let k=0;k<4;k++)out.push([-27+k*4.2,.5,-12,4,1,.25,wood2,'F'],[10+k*4.2,.5,-24,4,1,.25,wood2,'F']);
  if(proc){const add=(n,f)=>{for(let t=0,c=0;t<300&&c<n;t++){const b=f();if(ok(b[0],b[2],b[7]==='N'?5:Math.max(b[3],b[5])/2+1)){out.push(...(b[7]==='N'?tower(b[0],b[2]):[b]));c++;}}},X=()=>rnd()*70-35,Z=()=>-70+rnd()*76;
    add(28,()=>{const hh=[1.2,1.8,2.4,4,5.5][rnd()*5|0];return[X(),hh/2,Z(),1.2,hh,1.2,[.62,.62,.6],'L'];});
    add(5,()=>{const l=rnd()<.5;return[X(),.9,Z(),l?5:.5,1.8,l?.5:5,[.58,.58,.56],'D'];});
    add(1+(rnd()*2|0),()=>[X(),2,Z(),4,4,4,0,'N']);
    add(4+(rnd()*3|0),()=>{const l=rnd()<.5;return[X(),1.3,Z(),l?6:2.4,2.6,l?2.4:6,[[.72,.2,.16],[.2,.5,.35],[.18,.38,.62],[.85,.5,.15]][rnd()*4|0],'K'];});
    add(8,()=>[X(),.55,Z(),1.3,1.1,1.3,wood,'C']);
    add(3,()=>[X(),.5,Z(),4+rnd()*3,1,.4,wood2,'F']);}
  for(let i=0;i<10;i++){const x=rnd()*76-38,z=-74+rnd()*80;if(ok(x,z,1.5))out.push([x,.6,z,1.4,1.2,1.4,[.85,.72,.3],'S']);}
  if(!proc)for(let i=0;i<40;i++){const w=1.4+rnd()*2,h=.9+rnd()*1.4,d=1.4+rnd()*2,x=rnd()*76-38,z=-74+rnd()*80;
    if(out.filter(b=>b[7]==='R').length<18&&ok(x,z,1.5))out.push([x,h/2,z,w,h,d,[.5+.1*rnd(),.5+.08*rnd(),.47],'R']);}
  if(!proc)for(let i=0;i<120;i++){const x=rnd()*78-39,z=-75+rnd()*86;
    if(out.filter(b=>b[7]==='T').length<34&&ok(x,z,3))out.push([x,1.5,z,.7,3,.7,[.33,.22,.12],'T']);}
  return out;
}

const boundary=b=>[
  [(b[0]+b[1])/2,1.25,b[2]-.5,b[1]-b[0]+2,2.5,1,conc,'W'],
  [(b[0]+b[1])/2,1.25,b[3]+.5,b[1]-b[0]+2,2.5,1,conc,'W'],
  [b[0]-.5,1.25,(b[2]+b[3])/2,1,2.5,b[3]-b[2],conc,'W'],
  [b[1]+.5,1.25,(b[2]+b[3])/2,1,2.5,b[3]-b[2],conc,'W']
];
const {front:{bnd:frontBounds},echo:{bnd:echoBounds}}=gameData.mapas.cenarios;
const frontHills=gameData.mapas.morrosLinhaDeFrente;
const woodlandHills=gameData.campanha.morrosBosque;
const ridgeHills=gameData.campanha.morrosColina;
const flatHills=[];
const emptyBrushes=[];
const {riverEnds,riverFords,riverBridgeX,riverSurface,swimDepth}=gameData.campanha.rio;
const smoothRange=(start,end,value)=>{const t=clamp((value-start)/(end-start),0,1);return t*t*(3-2*t);};
function riverCenter(x){
  const bend=clamp((x+19)/66,0,1);
  return -22+30*bend*bend*(3-2*bend)+1.05*Math.sin(x*.074);
}
const fordWeight=x=>1-smoothRange(0,7.5,Math.min(Math.abs(x-riverFords[0]),Math.abs(x-riverFords[1])));
const riverPool=x=>1-smoothRange(0,14,Math.min(Math.abs(x+69),Math.abs(x+23),Math.abs(x-76)));
function riverWidth(x){
  const ford=fordWeight(x),width=3.25+.82*Math.sin(x*.093)+.39*Math.cos(x*.151)+3.45*riverPool(x);
  return width+(2.12-width)*ford;
}
const riverDepth=x=>.39+(2.05+.77*riverPool(x)+.34*Math.sin(x*.091))*(1-fordWeight(x));
const nearRiver=(x,z,margin=0)=>x>=riverEnds[0]&&x<=riverEnds[1]&&Math.abs(z-riverCenter(x))<riverWidth(x)+margin;
const campaignOutdoors=()=>curMap==='campaign'&&!s?.campaign?.bunkerEntered;
const openCampaign=profile=>profile.deserto||profile.neve||profile.frenteContinua;
const campaignHasRiver=()=>campaignOutdoors()&&!openCampaign(campaignProfile);
const bridgeLand=.48,bridgeDeck=.72;
const riverBridge=[riverBridgeX,bridgeDeck-.12,riverCenter(riverBridgeX),4.4,.24,2*(riverWidth(riverBridgeX)+2.2),wood,'bridge'];
const woodlandBrush=[
  ...gameData.campanha.matagalBosque,
  ...gameData.campanha.matagalMargens.map(([x,side],i)=>{
    const rz=1.85+(i%3)*.32;
    return [x,riverCenter(x)+side*(riverWidth(x)+rz+1.35),2.9+i%3*.43,rz,1.52+i%4*.09];
  })
];
const trenchesBrush=gameData.campanha.matagalTrincheiras;
const ridgeBrush=gameData.campanha.matagalColina;
function placeBrushes(blockers,layout){
  const offsets=[[0,0],[1.2,0],[-1.2,0],[0,1.2],[0,-1.2],[1.8,1],[-1.8,-1]];
  return layout.flatMap(([x,z,rx,rz,h])=>{
    const free=offsets.find(([dx,dz])=>!blockers.some(b=>
      b[1]-b[4]/2<2&&Math.abs(x+dx-b[0])<b[3]/2+.86&&Math.abs(z+dz-b[2])<b[5]/2+.86));
    return free?[[x+free[0],z+free[1],rx,rz,h]]:[];
  });
}
function gardenSite(house,blockers,bounds,alongRiver=false,accept=()=>true){
  const {x,z,w,d}=house,gw=3.6,gd=3.15;
  const sites=[[1,.15],[-1,.15],[1,-.33],[-1,-.33],[1,.53],[-1,.53]];
  for(const [side,offset] of sites){
    const px=x+side*(w/2+gw/2+.9),pz=z+d*offset;
    if(px-gw/2<bounds[0]||px+gw/2>bounds[1]||pz-gd/2<bounds[2]||pz+gd/2>bounds[3])continue;
    if(alongRiver&&nearRiver(px,pz,gd/2+1.8))continue;
    if(!accept(px,pz))continue;
    if(blockers.some(b=>Math.abs(px-b[0])<gw/2+b[3]/2+.28&&Math.abs(pz-b[2])<gd/2+b[5]/2+.28))continue;
    return [px,pz];
  }
  return null;
}
function elevationAt(x,z,hills){
  let y=0;
  for(const [cx,cz,rx,rz,rise] of hills){
    const u=(x-cx)/rx,v=(z-cz)/rz,t=1-u*u-v*v;
    if(t>0)y=Math.max(y,rise*t*t);
  }
  return y;
}
function lookoutStairs(x,z,rise){
  const out=[],steps=12,depth=.52,width=3.4,deckZ=z-steps*depth-2.4;
  for(let i=0;i<steps;i++){
    const top=rise*(i+1)/steps;
    out.push([x,top/2,z-(i+.5)*depth,width,top,depth,conc,'stairs']);
  }
  out.push([x,rise/2,deckZ,5.6,rise,4.8,conc,'stairs']);
  for(const side of [-1,1])out.push([x+side*2.7,rise+.38,deckZ,.20,.76,4.7,metal,'stairs']);
  out.push([x,rise+.38,deckZ-2.29,5.6,.76,.20,metal,'stairs']);
  return out;
}
function makeWatchtower(x,entrance,base){
  const steps=15,tread=.64,rise=.32,stairWidth=3.4;
  const width=5.6,depth=4.8,deck=base+steps*rise,roof=deck+2.68;
  const landing=entrance-steps*tread,z=landing-depth/2;
  const timber=[.44,.32,.21],boards=[.53,.41,.28],trim=[.29,.26,.20],roofColor=[.31,.35,.29];
  const parts=[];
  const add=(px,y,pz,w,h,d,color,pat=16)=>parts.push([px,y,pz,w,h,d,color,'watch',pat]);
  for(let i=0;i<steps;i++){
    const top=base+(i+1)*rise;
    add(x,top-.087,entrance-(i+.5)*tread,stairWidth,.174,tread,boards);
  }
  add(x,deck-.13,z,width,.26,depth,boards);
  add(x,roof+.10,z,width+.64,.20,depth+.58,roofColor,4);
  for(const side of [-1,1]){
    const px=x+side*(width/2-.22);
    for(const offset of [-1,1]){
      const pz=z+offset*(depth/2-.24);
      add(px,base+.09,pz,.65,.28,.65,conc,9);
      add(px,(base+roof)/2,pz,.30,roof-base,.32,timber);
    }
    add(px,deck+.48,z,.16,.96,depth,boards,6);
    add(x+side*(width+stairWidth)/4,deck+.48,landing-.09,(width-stairWidth)/2,.96,.18,boards,6);
    for(const step of [0,4,8,12,14]){
      const top=base+(step+1)*rise,pz=entrance-(step+.5)*tread;
      add(x+side*(stairWidth/2-.13),top+.44,pz,.16,.88,.15,timber);
    }
  }
  add(x,deck+.52,z-depth/2+.10,width,1.04,.20,boards,6);
  return {x,z,base,deck,roof,entrance,landing,width,depth,stairWidth,timber,trim,parts};
}
function fillWoodland(solids,seed,groves,count){
  const rng=vegetationRandom(seed);
  for(let i=0,placed=0;i<count*16&&placed<count;i++){
    const [cx,cz,rx,rz]=groves[i%groves.length],angle=rng()*Math.PI*2,r=Math.sqrt(rng());
    const x=cx+Math.cos(angle)*r*rx,z=cz+Math.sin(angle)*r*rz;
    if(solids.some(b=>Math.abs(x-b[0])<b[3]/2+(b[7]==='T'?1.55:.9)&&Math.abs(z-b[2])<b[5]/2+(b[7]==='T'?1.55:.9)))continue;
    const size=.48+rng()*.24,h=1.7+rng()*1.7;
    solids.push([x,h/2,z,size,h,size,wood,'T']);placed++;
  }
}
function groundProps(solids,hills){
  return solids.map(b=>{
    if(b[7]==='stairs'||b[3]>16||b[5]>16||b[1]-b[4]/2>.35)return b;
    const [x,y,z,...rest]=b;
    return [x,y+elevationAt(x,z,hills),z,...rest];
  });
}
const frontSolids=[
  ...boundary(frontBounds),
  ...gameData.mapas.linhaDeFrente.sacos.map(([x,z])=>[x,.48,z,4,.96,1,sand,'B']),
  ...gameData.mapas.linhaDeFrente.muros.map(([x,z,w,h,d])=>[x,h/2,z,w,h,d,conc,'W']),
  ...gameData.mapas.linhaDeFrente.caixas.map(([x,z])=>[x,.65,z,1.4,1.3,1.4,wood,'C']),
  ...gameData.mapas.linhaDeFrente.arvores.map(([x,z])=>[x,1.45,z,.72,2.9,.72,wood,'T'])
];
frontSolids.push(...lookoutStairs(-14.6,31.8,3.4));
fillWoodland(frontSolids,771,[[-24,18,7,14],[-23,-20,8,14],[23,19,7,14],[23,-18,7,16]],42);
const groundedFrontSolids=groundProps(frontSolids,frontHills);
const frontBrush=placeBrushes(frontSolids,gameData.mapas.matagalLinhaDeFrente);
const echoWalls=gameData.mapas.paredesComplexoEco;
const echoSolids=[
  ...boundary(echoBounds),
  ...echoWalls.map(([x,z,w,d],i)=>[x,1.55,z,w,3.1,d,i%3===0?[.47,.54,.53]:[.57,.58,.52],'W']),
  ...gameData.mapas.caixasComplexoEco.map(([x,z])=>[x,.6,z,2,1.2,1.3,metal,'C'])
];
const campaignCatalog={aurora:gameData.campanha,miragem:gameData.deserto,geada:gameData.neve,linha:gameData['linha-de-fogo']};
let campaignId='aurora',campaignProfile=campaignCatalog[campaignId];
const campaignBounds=gameData.campanha.limites;
let campaignStages=campaignProfile.fases.map(stage=>({...stage}));
const bunkerDoor=gameData.bunker.porta;
const bunkerPanels=gameData.bunker.paineis;
const bunkerLevel=gameData.bunker.nivel;
const bunkerEntry=gameData.bunker.entrada;
const bunkerCoordinate=coord=>typeof coord==='number'?coord:bunkerLevel[coord];
const bunkerRooms=[...bunkerEntry,...gameData.bunker.salas.map(room=>({
  ...room,bounds:room.bounds.map(bunkerCoordinate)
}))];
const bunkerRoomAt=(x,z)=>bunkerRooms.find(({bounds:[left,right,back,front]})=>x>=left&&x<right&&z>=back&&z<front);
const inBunkerArena=(x,z)=>Math.abs(x-1)<30&&z<bunkerLevel.arenaFront-1.25;
const bunkerCeilings=gameData.bunker.tetos.map(ceiling=>ceiling.map(bunkerCoordinate));
const bunkerLayout=gameData.bunker.mobilia;
const railHeight=gameData.campanha.alturaDosTrilhos;
const auroraRelief=[
  ...woodlandHills,...gameData.campanha.morrosEntreSetores,...ridgeHills,...gameData.campanha.morrosDepoisDaColina
];
function makeCampaignGrades(profile){
  return [
    ...(!openCampaign(profile)?[[riverBridgeX,riverBridge[2],4.1,riverBridge[5]/2+2.7,bridgeLand,5.8]]:[]),
    ...profile.terraplanagem.map(([x,z,w,d,y,margin])=>[x,z,w,d,y==='alturaDosTrilhos'?railHeight:y,margin]),
    ...bunkerPanels.map(([x,z])=>[x,z,2.2,2.7,0,4.5])
  ];
}
let campaignRelief=auroraRelief,campaignGrades=makeCampaignGrades(campaignProfile);
const campaignHouseGrades=[],campaignGardenGrades=[];
const terrainStep=1.25,terrainMargin=57.5,terrainFloor=-4;
const terrainLeft=campaignBounds[0]-terrainMargin,terrainRight=campaignBounds[1]+terrainMargin;
const terrainMinZ=campaignBounds[2]-terrainMargin,terrainMaxZ=campaignBounds[3]+terrainMargin;
const terrainCols=(terrainRight-terrainLeft)/terrainStep;
const terrainRows=(terrainMaxZ-terrainMinZ)/terrainStep,terrainStride=terrainCols+1;
const patrolBounds=[-92,92,campaignBounds[2]-13,campaignBounds[3]+10];
const campaignHeights=new Float32Array(terrainStride*(terrainRows+1));
const terrainCellMax=new Float32Array(terrainCols*terrainRows);
let terrainPeak=0;
function naturalCampaignHeight(x,z){
  if(campaignProfile.neve)return 2.2+1.12*Math.sin(x*.052+z*.055)+.55*Math.cos(x*.058-z*.13)+elevationAt(x,z,campaignRelief);
  if(campaignProfile.deserto)return 1.5+1.05*Math.sin(x*.065+z*.055)+.51*Math.cos(x*.038-z*.102)+elevationAt(x,z,campaignRelief);
  return 1.82+.69*Math.sin(x*.078+z*.054)+.48*Math.cos(x*.048-z*.102)
    +.34*Math.sin(x*.22-z*.17)+.21*Math.cos(x*.29+z*.31)+elevationAt(x,z,campaignRelief);
}
function sideCrest(z,side){
  return 83+4.7*Math.sin(z*.026+side)+2.2*Math.sin(z*.071-side*.8);
}
function endCrest(x,side){
  return side>0?campaignBounds[3]+14+3*Math.sin(x*.077):campaignBounds[2]-14+3*Math.sin(x*.063);
}
function insideCampaignCrests(x,z){
  return Math.abs(x)<sideCrest(z,Math.sign(x))-.42&&z>endCrest(x,-1)+.42&&z<endCrest(x,1)-.42;
}
function mountainRelief(x,z){
  const side=Math.abs(x),crest=sideCrest(z,Math.sign(x));
  const ridge=Math.max(0,1-((side-crest)/33)**2)**2;
  const peaks=.65+.24*Math.sin(z*.093)**2+.11*Math.cos(z*.037+x*.04)**2;
  const height=campaignProfile.neve?23:campaignProfile.deserto?16:20;
  const shoulder=smoothRange(crest-4,crest+.65,side)*(1-smoothRange(crest+1,crest+8,side));
  const end=z>(campaignBounds[2]+campaignBounds[3])/2?endCrest(x,1):endCrest(x,-1);
  const endRidge=Math.max(0,1-((z-end)/15)**2)**2;
  return Math.max(ridge*peaks*height+shoulder*2.6,endRidge*(height*.67+2.1*Math.cos(x*.071)**2));
}
function sculptCampaignHeight(x,z){
  let ground=naturalCampaignHeight(x,z)+mountainRelief(x,z);
  for(const [cx,cz,mx,mz,base,fade] of campaignGrades){
    const distance=Math.max(Math.abs(x-cx)-mx,Math.abs(z-cz)-mz);
    if(distance<fade)ground+=(base-ground)*(1-smoothRange(0,fade,distance));
  }
  if(!openCampaign(campaignProfile)&&x>=riverEnds[0]-3&&x<=riverEnds[1]+3&&z>=-37&&z<=19){
    const width=riverWidth(x),dist=Math.abs(z-riverCenter(x));
    const bed=dist<width
      ?riverSurface-riverDepth(x)*(1-smoothRange(.18,1,dist/width))
      :riverSurface+(ground-riverSurface)*smoothRange(0,3.6,dist-width);
    const carve=1-smoothRange(64,76,Math.abs(x));
    ground+=(bed-ground)*carve;
  }
  for(const grades of [campaignHouseGrades,campaignGardenGrades]){
    for(const [cx,cz,mx,mz,base,fade] of grades){
      const distance=Math.max(Math.abs(x-cx)-mx,Math.abs(z-cz)-mz);
      if(distance<=0)return base;
      if(distance<fade)ground+=(base-ground)*(1-smoothRange(0,fade,distance));
    }
  }
  const edge=Math.min(x-terrainLeft,terrainRight-x,z-terrainMinZ,terrainMaxZ-z);
  return terrainFloor+(ground-terrainFloor)*smoothRange(0,17,edge);
}
function bakeCampaignTerrain(){
  terrainPeak=0;
  for(let r=0;r<=terrainRows;r++)for(let c=0;c<=terrainCols;c++){
    campaignHeights[r*terrainStride+c]=sculptCampaignHeight(terrainLeft+c*terrainStep,terrainMinZ+r*terrainStep);
  }
  for(let r=0;r<terrainRows;r++)for(let c=0;c<terrainCols;c++){
    const i=r*terrainStride+c;
    const high=Math.max(campaignHeights[i],campaignHeights[i+1],campaignHeights[i+terrainStride],campaignHeights[i+terrainStride+1]);
    terrainCellMax[r*terrainCols+c]=high;terrainPeak=Math.max(terrainPeak,high);
  }
}
function terrainTriangleHeight(i,u,v){
  const b=campaignHeights[i+1],c=campaignHeights[i+terrainStride];
  if(u+v<=1){
    const a=campaignHeights[i];
    return a+(b-a)*u+(c-a)*v;
  }
  const d=campaignHeights[i+terrainStride+1];
  return d+(c-d)*(1-u)+(b-d)*(1-v);
}
function campaignTerrainAt(x,z){
  const u=clamp((x-terrainLeft)/terrainStep,0,terrainCols),v=clamp((z-terrainMinZ)/terrainStep,0,terrainRows);
  const col=Math.min(terrainCols-1,Math.floor(u)),row=Math.min(terrainRows-1,Math.floor(v));
  return terrainTriangleHeight(row*terrainStride+col,u-col,v-row);
}
const raiseSolid=(b,y)=>[b[0],b[1]+y,...b.slice(2)];
function anchorCampaignSolid(b){
  const [x,y,z,w,h,d,color,kind]=b;
  if(['A','I','Q','roof','stairs','bridge','bridgeRail','watch'].includes(kind)||y-h/2>.35)return b;
  const surface=campaignTerrainAt(x,z);
  if(kind==='T')return raiseSolid(b,surface);
  let low=surface,high=surface;
  const cols=Math.ceil(w/4),rows=Math.ceil(d/4);
  for(let row=0;row<=rows;row++)for(let col=0;col<=cols;col++){
    const elevation=campaignTerrainAt(x+w*(col/cols-.5),z+d*(row/rows-.5));
    low=Math.min(low,elevation);high=Math.max(high,elevation);
  }
  const top=Math.max(surface+y+h/2,high+(w>40||d>50?2.8:.18)),bottom=low-.07;
  return [x,(top+bottom)/2,z,w,top-bottom,d,color,kind];
}
function bunkerGeometry(){
  const {floor,roof,stairTop,stepCount,stepDepth,hallTop,bottom,arenaFront}=bunkerLevel,solids=[],fixtures=[],targets=[];
  const concrete=[.39,.42,.42],metal=[.25,.29,.30],floorColor=[.31,.34,.33],trim=[.26,.29,.30];
  const add=(x,z,w,d,base,top,color=concrete,tag='wall')=>solids.push([x,(base+top)/2,z,w,top-base,d,color,tag]);
  const span=hallTop-bottom,mid=(hallTop+bottom)/2;
  add(1,mid,72,span,floor-1,floor,floorColor,'floor');
  add(1,mid,72,span,roof,roof+.9,concrete,'ceiling');
  for(const x of [-34.5,36.5])add(x,mid,1,span,floor,roof);
  add(1,bottom+.5,72,1,floor,roof);
  for(const x of [-18,20])add(x,hallTop-.35,33.8,.7,floor,roof);
  add(1,hallTop-.35,4.2,.7,floor+3.15,roof);
  add(1,(bunkerLevel.top+stairTop)/2,4.6,bunkerLevel.top-stairTop,floor,0,metal,'floor');
  add(1,bunkerLevel.top,5.3,1.15,0,3.3,metal,'bulkhead');
  for(const x of [-1.6,3.6])add(x,(bunkerLevel.top+hallTop)/2,.7,bunkerLevel.top-hallTop,floor,3.3);
  add(1,(bunkerLevel.top+stairTop)/2,5.2,bunkerLevel.top-stairTop,3,3.6,concrete,'ceiling');
  for(let i=0;i<stepCount;i++){
    const y=floor*(i+1)/stepCount,z=stairTop-(i+.5)*stepDepth;
    add(1,z,4.5,stepDepth,floor-.25,y,metal,'step');
  }
  for(let i=0;i<stepCount;i+=4){
    const y=floor*i/stepCount+3,z=stairTop-(i+2)*stepDepth;
    add(1,z,5.2,4*stepDepth,y,y+1.25,concrete,'ceiling');
  }
  const partition=(axis,at,start,end,gaps,doorHeight=0)=>{
    const horizontal=axis==='z';
    const span=(from,to,base,top,tag='wall')=>{
      const center=(from+to)/2,length=to-from;
      if(length<=0)return;
      if(horizontal)add(center,at,length,.64,base,top,concrete,tag);
      else add(at,center,.64,length,base,top,concrete,tag);
    };
    let from=start;
    for(const [open,close] of [...gaps,[end,end]]){
      span(from,open,floor,roof);
      if(doorHeight)span(open,close,floor+doorHeight,roof,'doorhead');
      from=close;
    }
  };
  const edges=[...new Set(bunkerEntry.flatMap(({bounds})=>bounds.slice(2)))].sort((a,b)=>a-b);
  // Fill the ground between occupied rooms, leaving only the planned passages open.
  for(let i=0;i<edges.length-1;i++){
    const back=edges[i],front=edges[i+1],z=(back+front)/2;
    const rooms=bunkerEntry.filter(({bounds})=>z>bounds[2]&&z<bounds[3]).sort((a,b)=>a.bounds[0]-b.bounds[0]);
    let x=-34;
    for(const {bounds:[left,right]} of [...rooms,{bounds:[36,36]}]){
      if(left>x)add((x+left)/2,z,left-x,front-back,floor,roof,concrete,'rock');
      x=Math.max(x,right);
    }
  }
  for(const {bounds:[left,right,back,front],ceiling} of bunkerEntry){
    add((left+right)/2,(back+front)/2,right-left,front-back,floor+ceiling,floor+ceiling+.32,concrete,'ceiling');
  }
  for(const [axis,at,start,end,doors,doorHeight] of gameData.bunker.paredes){
    partition(axis,bunkerCoordinate(at),bunkerCoordinate(start),bunkerCoordinate(end),doors,doorHeight);
  }
  for(const [back,front,height] of bunkerCeilings){
    add(1,(back+front)/2,72,front-back,floor+height,floor+height+.42,concrete,'ceiling');
  }
  for(const [x,z,w,d,h] of gameData.bunker.coberturas){
    add(x,z,w,d,floor,floor+h,trim,'cover');
  }
  for(const [kind,x,z,turn=0] of bunkerLayout){
    const cos=[1,0,-1,0][turn],sin=[0,1,0,-1][turn];
    const piece=(parts,dx,y,dz,w,h,d,color,pat=4,solid=false,glow=0,shape='bevel')=>{
      const box=[x+dx*cos+dz*sin,floor+y,z-dx*sin+dz*cos,turn%2?d:w,h,turn%2?w:d,color];
      parts.push([...box,{pat,glow,shape}]);
      if(solid)solids.push([...box,'fixture']);
    };
    const target=(type,build)=>{
      const parts=[];
      build((...args)=>piece(parts,...args));
      targets.push(bunkerTarget(type,parts));
    };
    furnishBunker(kind,(...args)=>piece(fixtures,...args),target);
  }
  return {solids,fixtures,targets};
}
function bunkerTarget(type,parts){
  const low=[0,1,2].map(axis=>Math.min(...parts.map(b=>b[axis]-b[axis+3]/2)));
  const high=[0,1,2].map(axis=>Math.max(...parts.map(b=>b[axis]+b[axis+3]/2)));
  return {type,parts,center:low.map((v,i)=>(v+high[i])/2),size:low.map((v,i)=>high[i]-v)};
}
function furnishBunker(kind,P,target){
  if(kind==='pantry')return stockBunkerPantry(P);
  if(kind==='messTable'||kind==='mealCounter'||kind==='foodCrate')return furnishBunkerMeals(kind,P);
  if(kind==='bed'||kind==='bunk')return furnishBunkerBeds(P,kind==='bunk');
  if(kind==='chart'||kind==='console'||kind==='radio')return furnishBunkerControl(kind,P,target);
  const steel=[.25,.29,.29],dark=[.12,.17,.17],wood=[.45,.33,.22],fabric=[.32,.33,.23],screen=[.41,.84,.67],paper=[.78,.71,.51];
  const legs=(x,z,w,d,h,draw=P)=>{
    for(const a of [-1,1])for(const b of [-1,1])draw(x+a*w/2,h/2,z+b*d/2,.085,h,.085,steel,4,false,0,'cyl');
  };
  const chair=(x,z,direction)=>target('chair',D=>{
    legs(x,z,.35,.35,.44,D);
    D(x,.46,z,.48,.09,.48,fabric,17);
    D(x,.73,z+direction*.19,.46,.43,.112,fabric,17,false,0,'torso');
    D(x,.90,z+direction*.194,.51,.12,.13,steel);
  });
  if(kind==='desk'){
    legs(0,0,2.1,.64,.72);
    P(0,.77,0,2.4,.12,.93,wood,16,true);
    P(.84,.37,-.07,.59,.68,.68,steel,4,true);
    for(let i=0;i<3;i++)P(.84,.21+i*.19,.29,.22,.025,.06,dark);
    target('computer',D=>{
      D(-.55,1.075,-.20,.63,.48,.42,dark,4,true,0,'monitor');
      for(const side of [-1,1]){
        D(-.55+side*.268,1.12,.019,.045,.39,.034,steel,4);
        D(-.55,1.12+side*.178,.019,.535,.047,.034,steel,4);
      }
      D(-.55,1.12,.018,.49,.31,.019,screen,0,false,.42);
      for(let i=0;i<3;i++)D(-.55,1.032+i*.065,.032,.31+i*.035,.011,.008,[.13,.46,.29],0,false,.28);
    });
    P(-.53,.847,.21,.54,.045,.22,steel);
    target('paper',D=>D(.33,.854,.15,.30,.049,.38,paper,0));
    chair(-.56,1.03,1);
  }else if(kind==='table'){
    legs(0,0,4.55,1.37,.83);
    P(0,.89,0,5.05,.15,1.79,wood,16,true);
    target('paper',D=>{
      D(.25,.983,0,2.8,.036,1.16,[.40,.53,.47],0);
      for(let i=0;i<5;i++){
        D(-.54+i*.39,1.004,0,.012,.009,1.05,paper,0);
        D(.25,1.004,-.44+i*.22,2.35,.009,.012,paper,0);
      }
    });
    for(const x of [-1.63,0,1.63])for(const side of [-1,1])chair(x,side*1.51,side);
  }else if(kind==='shelf'){
    for(const x of [-1.21,1.21])P(x,1.02,0,.13,2.04,.64,steel);
    for(let row=0;row<4;row++){
      const y=.15+row*.53;
      P(0,y,0,2.52,.105,.69,steel,4,row<3);
      for(const x of [-.78,0,.78])target('file',D=>{
        D(x,y+.232,-.02,.62,.35,.57,row%2?wood:fabric,row%2?6:17);
        D(x,y+.25,.281,.21,.08,.017,paper,0);
      });
    }
  }else if(kind==='bench'){
    for(const x of [-.78,.78])P(x,.25,0,.16,.49,.56,steel);
    P(0,.53,0,2.12,.14,.65,fabric,17,true);
    P(0,.82,-.29,2.12,.47,.13,fabric,17,true);
  }else if(kind==='rack'){
    target('server',D=>{
      D(0,1.07,0,1.26,2.14,.73,dark,4,true);
      for(let i=0;i<7;i++){
        const y=.26+i*.25;
        D(0,y,.379,1.08,.17,.04,steel,4);
        D(.36,y,.41,.065,.035,.025,screen,0,false,.7);
      }
    });
  }else{
    P(0,1.07,0,1.26,2.14,.73,steel,4,true);
    for(const y of [.55,1.49]){
      P(0,y,.379,1.08,.81,.04,fabric,4);
      P(.36,y,.41,.065,.035,.025,dark,0);
      for(let i=0;i<3;i++)P(-.19,y+.19+i*.043,.410,.37,.012,.028,dark,4);
    }
  }
}
function stockBunkerPantry(P){
  const steel=[.35,.37,.33],crate=[.47,.34,.21],tin=[.59,.63,.59];
  const labels=[[.69,.25,.16],[.38,.51,.24],[.75,.63,.34]];
  for(const x of [-1.23,1.23])P(x,1.08,0,.14,2.16,.67,steel);
  for(let row=0;row<4;row++){
    const y=.16+.53*row;
    P(0,y,0,2.56,.10,.71,steel,4,row<3);
    for(let i=0;i<5;i++){
      const x=(i-2)*.47,tint=labels[(i+row)%labels.length],type=(i+row*2)%5;
      if(type===0||type===1){
        for(const offset of [-.088,.088]){
          const z=offset>0?.10:-.10;
          P(x+offset,y+.183,z,.16,.26,.16,tin,4,false,0,'cyl');
          P(x+offset,y+.177,z,.164,.16,.164,tint,0,false,0,'cyl');
          P(x+offset,y+.316,z,.167,.021,.167,tin,4,false,0,'cyl');
        }
      }else if(type===2){
        P(x,y+.143,0,.44,.18,.51,crate,16);
        for(let k=0;k<6;k++){
          P(x+(k%3-1)*.115,y+.245,k<3?-.11:.10,.13,.13,.13,tint,0,false,0,'foliage');
        }
      }else if(type===3){
        for(const side of [-1,1]){
          const px=x+.095*side;
          P(px,y+.187,-.07,.142,.268,.142,[.35,.27,.10],4,false,0,'cyl');
          P(px,y+.342,-.07,.065,.060,.065,[.42,.30,.13],4,false,0,'cyl');
          P(px,y+.212,-.07,.145,.12,.145,[.76,.65,.40],0,false,0,'cyl');
        }
      }else{
        const sack=[.71,.63,.43];
        P(x,y+.152,-.02,.39,.23,.54,sack,17,false,0,'foliage');
        P(x,y+.297,-.02,.34,.14,.48,sack,17,false,0,'foliage');
      }
    }
  }
}
function furnishBunkerMeals(kind,P){
  const steel=[.29,.34,.33],wood=[.46,.35,.23],enamel=[.74,.72,.60],cloth=[.37,.43,.26];
  if(kind==='foodCrate'){
    P(0,.247,0,.96,.49,.73,wood,16,true);
    P(-.085,.651,-.03,.78,.31,.66,[.54,.42,.26],16,true);
    P(.095,.882,-.06,.56,.29,.44,[.69,.62,.41],17,false,0,'foliage');
    for(const y of [.275,.65])P(-.16,y,.371,.29,.102,.025,enamel,0);
    return;
  }
  if(kind==='mealCounter'){
    P(0,.45,0,6.8,.90,1.08,[.35,.39,.34],4,true);
    P(0,.95,0,6.97,.12,1.23,steel,4);
    for(let n=0;n<6;n++){
      const x=(n-2.5)*1.01;
      P(x,1.051,.05,.77,.10,.58,steel,4);
      for(let i=0;i<6;i++)P(x+(i%3-1)*.19,1.13,i<3?-.05:.13,.16,.14,.15,n%2?[.54,.34,.18]:[.53,.56,.28],0,false,0,'foliage');
    }
    return;
  }
  for(const x of [-1.84,1.84]){
    P(x,.42,0,.11,.84,.98,steel,4,true);
    for(const side of [-1,1])P(x,.24,side*.91,.12,.48,.26,steel,4,true);
  }
  P(0,.875,0,4.44,.13,1.29,wood,16,true);
  for(const side of [-1,1]){
    P(0,.48,side*.91,4.18,.10,.34,wood,16,true);
    for(const x of [-1.28,0,1.28]){
      P(x,.95,side*.35,.31,.036,.31,enamel,0,false,0,'cyl');
      P(x,.975,side*.35,.14,.039,.14,cloth,0,false,0,'cyl');
      P(x+.27,1.006,side*.40,.103,.144,.103,[.47,.50,.43],4,false,0,'cyl');
    }
  }
}
function furnishBunkerBeds(P,bunk){
  const frame=[.27,.34,.32],cloth=[.31,.45,.37],linen=[.72,.71,.60],pillow=[.83,.80,.66];
  const height=bunk?1.78:.73;
  for(const x of [-.52,.52])for(const z of [-1.04,1.04])P(x,height/2,z,.086,height,.089,frame,4,true,0,'cyl');
  for(const y of bunk?[.44,1.43]:[.44]){
    P(0,y-.078,0,1.12,.13,2.20,frame,4,true);
    P(0,y+.04,0,.99,.15,2.03,linen,17,true);
    P(0,y+.137,-.30,1.02,.065,1.39,cloth,17);
    P(0,y+.19,.69,.64,.14,.36,pillow,17,false,0,'foliage');
    P(0,y+.27,1.04,1.14,.33,.066,frame,4);
  }
  if(bunk){
    P(-.54,1.8,0,.08,.14,2.16,frame,4);
    P(.54,1.8,.48,.08,.14,1.14,frame,4);
    for(const z of [-.61,-.20])P(.59,.84,z,.067,1.68,.064,frame,4);
    for(let i=0;i<5;i++)P(.60,.27+i*.29,-.405,.07,.064,.42,frame,4);
  }
}
function furnishBunkerControl(kind,P,target){
  const steel=[.23,.30,.31],frame=[.13,.19,.20],green=[.40,.76,.58],blue=[.34,.72,.84],amber=[.95,.65,.26];
  if(kind==='chart'){
    P(0,1.82,0,4.32,1.76,.13,steel,4);
    P(0,1.82,.073,4.08,1.51,.027,[.41,.49,.40],0);
    for(let i=0;i<6;i++){
      P((i-2.5)*.59,1.82,.091,.016,1.39,.013,[.69,.72,.58],0);
      P(0,1.19+i*.252,.092,3.95,.013,.013,[.69,.72,.58],0);
    }
    for(const [x,y,w] of [[-.89,1.52,.76],[-.24,1.77,.51],[.39,2.1,.82],[1.07,2.38,.51]]){
      P(x,y,.105,w,.075,.018,[.26,.40,.34],0);
    }
    return;
  }
  if(kind==='radio'){
    P(0,.39,0,2.65,.78,.85,frame,4,true);
    for(const x of [-.68,.68])target('radio',D=>{
      D(x,1.065,0,1.05,.55,.63,steel,4,true);
      D(x-.18,1.135,.32,.40,.10,.023,green,0,false,.26);
      for(let i=0;i<4;i++)D(x+.05+i*.09,.96,.328,.052,.052,.038,amber,0,false,.12);
      D(x+.36,1.62,-.17,.028,.59,.029,steel);
    });
    return;
  }
  P(0,.45,0,4.5,.9,.88,frame,4,true);
  P(0,.935,.105,4.62,.10,1.11,steel,4);
  for(let i=0;i<3;i++){
    const x=(i-1)*1.38,screen=[green,amber,blue][i];
    target('computer',D=>{
      D(x,1.29,-.185,1.20,.62,.41,frame,4,true,0,'monitor');
      D(x,1.30,.025,1.04,.48,.026,[.11,.24,.24],0,false,.48);
      if(i===1){
        D(x-.36,1.29,.044,.015,.34,.01,[.26,.48,.42],0,false,.35);
        D(x,1.14,.044,.73,.015,.01,[.26,.48,.42],0,false,.35);
        for(let n=0;n<9;n++){
          const t=n/8;
          D(x-.30+t*.64,1.19+.24*Math.sin(t*2.4),.051,.035,.035,.012,screen,0,false,.87);
        }
        D(x+.34,1.35,.059,.08,.08,.014,screen,0,false,.87);
      }else for(let line=0;line<4;line++){
        const w=.18+(line%3)*.14;
        D(x-.25+w/2,1.16+line*.086,.045,w,.018,.011,screen,0,false,.8);
      }
      for(let j=0;j<4;j++)D(x-.25+j*.17,1.029,.38,.066,.025,.068,j%2?screen:frame,0,false,.44);
    });
    P(x,.999,.29,.81,.047,.28,steel,4);
  }
}
const {solids:bunkerSolids,fixtures:bunkerFixtures,targets:bunkerTargets}=bunkerGeometry();
let campaignBunkerSolids=bunkerSolids;
const campaignBunkerName=()=>campaignProfile.bunker?.nome??bunkerLevel.name;
const campaignBossProfile=()=>campaignProfile.chefe??campaignProfile.bunker?.chefe??gameData.bunker.general;
const campaignBossName=()=>campaignBossProfile()?.nome??'General dos Generais';
const campaignBossTitle=()=>campaignBossProfile()?.titulo??'General';
function makeBunkerLamps(){
  const {floor,roof,stepCount,stepDepth,stairTop,arenaFront,bottom,top,hallTop}=bunkerLevel;
  const steel=[.22,.27,.28],warm=[1,.79,.53],cool=[.65,.88,.99],lamps=[];
  const add=(x,y,z,w,h,d,bounds,rx,rz,tinted,energy=1)=>{
    const bulb=[
      [x,y,z,w,h,d,steel,{pat:4}],
      [x,y-h/2-.008,z,w*.91,.034,d*.76,tinted?cool:warm,{glow:.96}]
    ];
    lamps.push({...bunkerTarget('lamp',bulb),x,z,bounds,rx,rz,cool:tinted,energy});
  };
  const indicator=(x,y,z,w,h,d)=>{
    const room=bunkerRoomAt(x,z);
    const bulb=[[x,y,z,w,h,d,[1,.69,.34],{glow:.8}]];
    lamps.push({...bunkerTarget('lamp',bulb),x,z,bounds:room?.bounds??[x-.25,x+.25,z-.25,z+.25],
      rx:1.5,rz:1.5,cool:false,energy:.12});
  };
  const stairs=[-1.6,3.6,hallTop,top];
  for(let i=0;i<stepCount;i+=4){
    const y=floor*(i+1)/stepCount,z=stairTop-(i+.5)*stepDepth;
    add(1,y+2.74,z,1.4,.15,.36,stairs,2.85,2.16,false);
  }
  for(const {bounds,color,ceiling,passage} of bunkerRooms){
    const [left,right,back,front]=bounds;
    if(front<=arenaFront)continue;
    const w=right-left,d=front-back,z=(back+front)/2;
    const band=bunkerCeilings.find(([a,b])=>z>=a&&z<b);
    const y=floor+(ceiling??band[2])-.17,rows=Math.ceil(d/(passage?5.2:8.2)),columns=Math.ceil(w/(passage?5.5:10));
    for(let row=0;row<rows;row++)for(let col=0;col<columns;col++){
      add(left+(col+.5)*w/columns,y,back+(row+.5)*d/rows,Math.min(2.7,w*.53),.18,.54,
        bounds,w/columns*.95,d/rows*.95,passage||color[2]>color[0]);
    }
  }
  for(const [x,y,z,w,h,d,,tag] of bunkerSolids){
    if(tag!=='doorhead')continue;
    const horizontal=w>d;
    for(const side of [-1,1]){
      indicator(x+(horizontal?0:side*.37),y-h/2+.13,z+(horizontal?side*.37:0),
        horizontal?.86:.07,.095,horizontal?.07:.86);
    }
  }
  for(const [x,w] of [[-22.5,5],[1,12],[24.5,5]])indicator(x,floor+4.92,arenaFront+.45,Math.min(3.2,w*.62),.08,.14);
  const arena=[-34,36,bottom,arenaFront];
  for(let z=arenaFront-5;z>bottom+2;z-=8){
    for(const x of [-23,1,25])add(x,roof-.69,z,4.3,.11,.57,arena,16.6,7.9,true);
  }
  for(const x of [-33.8,35.8]){
    for(let z=arenaFront-6;z>bottom+3;z-=7)add(x,floor+3.3,z,.20,.44,.29,arena,7.6,5.6,false,.42);
  }
  return lamps;
}
const bunkerLamps=makeBunkerLamps();
bunkerTargets.push(...bunkerLamps);
const bunkerStairLightZone={bounds:[-1.6,3.6,bunkerLevel.hallTop,bunkerLevel.top]};
const bunkerLightZone=(x,z)=>bunkerRoomAt(x,z)??(z>=bunkerLevel.hallTop?bunkerStairLightZone:null);
const bunkerElectronic=type=>type==='computer'||type==='server'||type==='radio';
const bunkerLightSources=bunkerTargets.flatMap(target=>{
  if(target.type!=='lamp'&&!bunkerElectronic(target.type))return [];
  const [x,,z]=target.center,zone=bunkerLightZone(x,z);
  if(!zone)return [];
  if(target.type==='lamp'){
    const {bounds,rx,rz,cool,energy}=target;
    return [{target,zone,x,z,bounds,rx,rz,cool,energy}];
  }
  const server=target.type==='server',radio=target.type==='radio';
  const radius=server?3.7:radio?1.9:2.75;
  return [{target,zone,x,z,bounds:zone.bounds,rx:radius,rz:radius,cool:true,energy:server?.34:radio?.15:.25}];
});
const bunkerLightByTarget=new Map(bunkerLightSources.map(source=>[source.target,source]));
const victoryLamps=gameData.bunker.luzesDeVitoria.map(([x,z])=>({
  x,z,zone:bunkerRoomAt(x,z),bounds:bunkerRoomAt(x,z).bounds,rx:13.5,rz:9,cool:false,energy:.86
}));
const bunkerLightCounts=new Map();
for(const {zone} of bunkerLightSources)bunkerLightCounts.set(zone,(bunkerLightCounts.get(zone)??0)+1);
const bunkerLightSize=[144,230];
const bunkerLightBounds=[bunkerLevel.bounds[0],bunkerLevel.bottom,bunkerLevel.bounds[1]-bunkerLevel.bounds[0],bunkerLevel.top-bunkerLevel.bottom];
const bunkerLightPixels=new Uint8Array(bunkerLightSize[0]*bunkerLightSize[1]*4);
const bunkerLightEnergy=new Float32Array(bunkerLightPixels.length);
function initBunkerLightMap(){
  bunkerLightOwner=null;bunkerLightRevision=-1;bunkerLightMap=gl.createTexture();
  gl.activeTexture(gl.TEXTURE2);gl.bindTexture(gl.TEXTURE_2D,bunkerLightMap);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,...bunkerLightSize,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  gl.uniform1i(U.uBunkerLight,2);gl.uniform4fv(U.uBunkerLightBounds,bunkerLightBounds);
  gl.activeTexture(gl.TEXTURE0);
}
function bakeBunkerLightCells(light){
  const [width,height]=bunkerLightSize,[minX,minZ,w,d]=bunkerLightBounds;
  const [left,right,back,front]=light.bounds,stepX=w/width,stepZ=d/height;
  const firstX=Math.max(0,Math.floor((Math.max(left,light.x-light.rx)-minX)/stepX));
  const lastX=Math.min(width-1,Math.ceil((Math.min(right,light.x+light.rx)-minX)/stepX));
  const firstZ=Math.max(0,Math.floor((Math.max(back,light.z-light.rz)-minZ)/stepZ));
  const lastZ=Math.min(height-1,Math.ceil((Math.min(front,light.z+light.rz)-minZ)/stepZ));
  const cells=[];
  for(let row=firstZ;row<=lastZ;row++)for(let col=firstX;col<=lastX;col++){
    const x=minX+(col+.5)*stepX,z=minZ+(row+.5)*stepZ;
    if(x<left||x>=right||z<back||z>=front)continue;
    const falloff=1-((x-light.x)/light.rx)**2-((z-light.z)/light.rz)**2;
    if(falloff>0)cells.push(4*(row*width+col)+Number(light.cool),falloff**1.25*light.energy);
  }
  return cells;
}
function syncBunkerLightData(effects){
  if(bunkerLightDataOwner===effects&&bunkerLightDataRevision===effects.lightRevision)return;
  bunkerLightEnergy.fill(0);
  const lights=s?.campaign?.victory?bunkerLightSources.concat(victoryLamps):bunkerLightSources;
  for(const light of lights){
    if(effects.hit.has(light.target))continue;
    light.cells??=bakeBunkerLightCells(light);
    for(let i=0;i<light.cells.length;i+=2)bunkerLightEnergy[light.cells[i]]+=light.cells[i+1];
  }
  for(let i=0;i<bunkerLightPixels.length;i++)bunkerLightPixels[i]=255*Math.min(1,bunkerLightEnergy[i]);
  bunkerLightDataOwner=effects;bunkerLightDataRevision=effects.lightRevision;
}
function bunkerLightAt(x,z){
  const effects=s?.campaign?.bunkerEffects;
  if(!effects)return 1;
  const zone=bunkerLightZone(x,z);
  if(!zone||!effects.lightRemaining.get(zone))return 0;
  syncBunkerLightData(effects);
  const [width,height]=bunkerLightSize,[left,back,w,d]=bunkerLightBounds;
  const u=clamp((x-left)*width/w-.5,0,width-1),v=clamp((z-back)*height/d-.5,0,height-1);
  const col=Math.floor(u),row=Math.floor(v),a=u-col,b=v-row;
  const energy=(c,r)=>{
    const at=4*(Math.min(r,height-1)*width+Math.min(c,width-1));
    return (bunkerLightPixels[at]+bunkerLightPixels[at+1])/255;
  };
  const near=energy(col,row)*(1-a)+energy(col+1,row)*a;
  const far=energy(col,row+1)*(1-a)+energy(col+1,row+1)*a;
  return near*(1-b)+far*b;
}
const bunkerDarkAt=(x,z)=>bunkerLightAt(x,z)<.085;
function updateBunkerLightMap(effects){
  if(bunkerLightOwner===effects&&bunkerLightRevision===effects.lightRevision)return;
  syncBunkerLightData(effects);
  gl.activeTexture(gl.TEXTURE2);
  gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,...bunkerLightSize,gl.RGBA,gl.UNSIGNED_BYTE,bunkerLightPixels);
  gl.activeTexture(gl.TEXTURE0);
  bunkerLightOwner=effects;bunkerLightRevision=effects.lightRevision;
}
let campaignLength=campaignStages.length+1;
function houseInterior(x,z,w,h,d,color){
  const pieces=[],left=x-w/2,right=x+w/2,back=z-d/2,front=z+d/2,wall=.32;
  const upstairs=h>=6&&d>=9&&w>=8,upper=3.08,woodFloor=[.42,.33,.24],trim=[.29,.25,.20];
  const part=(cx,cy,cz,width,height,depth,c=color,k='A')=>pieces.push([cx,cy,cz,width,height,depth,c,k]);
  const horizontal=(a,b,y0,y1,face)=>part((a+b)/2,(y0+y1)/2,face,b-a,y1-y0,wall);
  for(const edge of [left,right])part(edge,h/2,z,wall,h,d);
  for(const face of [back,front]){
    const door=.95,lintel=2.27;
    horizontal(left,x-door,0,lintel,face);horizontal(x+door,right,0,lintel,face);
    if(upstairs){
      const lowerWindow=upper+1,upperWindow=upper+2.08,window=.85;
      horizontal(left,right,lintel,lowerWindow,face);
      horizontal(left,x-window,lowerWindow,upperWindow,face);
      horizontal(x+window,right,lowerWindow,upperWindow,face);
      horizontal(left,right,upperWindow,h,face);
    }else horizontal(left,right,lintel,h,face);
  }
  if(campaignProfile.deserto)part(x,h+.10,z,w+.25,.22,d+.27,[.56,.42,.28],'roof');
  else{
    const half=d*.54,tilt=.34,steps=Math.ceil(half/1.15),length=half/steps;
    for(const side of [-1,1])for(let step=0;step<steps;step++){
      const offset=(step+.5)*length;
      part(x,h+(half-offset)*Math.tan(tilt),z+side*offset,w+.7,.18+length*Math.tan(tilt),length,[.30,.23,.19],'roof');
      pieces.at(-1).push(side*tilt);
    }
  }
  part(x+w*.29,.46,z,.84,.92,1.2,woodFloor,'I');
  let stairs=null;
  if(upstairs){
    const width=1.5,sx=x-w*.29,steps=14,depth=.38,start=front-1.48,end=start-steps*depth;
    const a=sx-.94,b=sx+.94;
    const deck=(x0,x1,z0,z1)=>part((x0+x1)/2,upper-.09,(z0+z1)/2,x1-x0,.18,z1-z0,woodFloor,'I');
    deck(left,a,back,front);deck(b,right,back,front);
    deck(a,b,back,end);deck(a,b,start+.15,front);
    for(let n=0;n<steps;n++){
      const step=upper*(n+1)/steps;
      part(sx,step/2,start-(n+.5)*depth,width,step,depth,trim,'Q');
    }
    part(b,upper+.37,(start+end)/2,.09,.74,start-end,trim,'I');
    stairs={x:sx,start,end,upper};
  }
  return {x,z,w,h,d,pieces,stairs};
}
function makeCampaign(){
  const {profundidadeDoSetor,distanciaDoCheckpoint,semente}=campaignProfile.geracao;
  const desert=campaignProfile.deserto,snow=campaignProfile.neve,open=openCampaign(campaignProfile);
  let seed=semente;
  const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
  const palette={B:snow?[.61,.66,.68]:sand,C:wood,H:desert?[.65,.49,.32]:[.49,.40,.33],R:snow?[.4,.46,.52]:desert?[.62,.43,.27]:[.55,.36,.29],V:[.43,.30,.22],W:[.52,.52,.47],T:wood};
  for(const [i,stage] of campaignStages.entries()){
    stage.top=campaignBounds[3]-i*profundidadeDoSetor;
    stage.bottom=stage.top-profundidadeDoSetor;
    stage.checkpoint=[stage.entry,stage.top-(stage.distanciaDoCheckpoint??distanciaDoCheckpoint)];
    stage.solids=[];stage.houses=[];
    const add=(x,d,w,h,depth,kind,authored=false)=>{
      const z=stage.top-d;
      if(kind==='H'){
        const house=houseInterior(x,z,w,h,depth,palette.H);
        house.base=Math.round(naturalCampaignHeight(x,z)*4)/4;
        campaignHouseGrades.push([x,z,w/2+1.45,depth/2+1.65,house.base,4.6]);
        stage.houses.push(house);stage.solids.push(...house.pieces.map(b=>raiseSolid(b,house.base)));
      }else{
        const brickwork=authored&&!open&&(kind==='W'||kind==='R')&&Math.min(w,depth)<=2.6;
        stage.solids.push([x,h/2,z,w,h,depth,palette[kind],brickwork?'masonry':kind]);
      }
    };
    for(const item of stage.layout)add(...item,true);
    if(open){
      stage.brush=[];stage.gardens=[];
      if(stage.bosques){
        const groves=stage.bosques.map(([x,depth,rx,rz])=>[x,stage.top-depth,rx,rz]);
        fillWoodland(stage.solids,semente+i*127,groves,stage.bosques.length*10);
      }
      const task=stage.tarefa;
      if(task)campaignGrades.push([...task.ponto,2.3,2.3,Math.round(naturalCampaignHeight(...task.ponto)*4)/4,3.5]);
      if(stage.escalada){
        const {inicio,fim,desnivel}=stage.escalada;
        const base=Math.round(naturalCampaignHeight(...inicio)*4)/4;
        campaignGrades.push([...inicio,5,2.5,base,5],[...fim,12,5,base+desnivel,8]);
      }
      if(i===campaignStages.length-1&&!campaignProfile.frenteContinua)stage.solids.push([1,1.4,-414.1,11.6,2.8,2.4,palette.R,'R']);
      continue;
    }
    const opening=i===campaignStages.length-1?null:stage.exit;
    if(opening!==null){
      const base=Math.round(naturalCampaignHeight(opening,stage.bottom)*4)/4;
      campaignGrades.push([opening,stage.bottom,7.4,4.2,base,6]);
    }
    if(i<2||i===4){
      for(let n=0;n<(i===0?42:23);n++){
        const x=Math.round((rnd()*2-1)*83),d=10+rnd()*60,z=stage.top-d;
        if(Math.abs(x)<7||Math.hypot(x-stage.entry,d-10)<7||stage.solids.some(b=>Math.abs(b[0]-x)<b[3]/2+2&&Math.abs(b[2]-z)<b[5]/2+2))continue;
        add(x,d,.75,4,.75,'T');
      }
    }
    if(i===campaignStages.length-1)stage.solids.push([1,4.55,-412,12,.65,12,[.40,.43,.39],'W']);
    for(const sign of [-1,1])for(let j=0;j<4;j++){
      const x=sign*(52+12*rnd()+j*4),d=14+j*15,w=7+rnd()*6,h=2.5+rnd()*4;
      add(x,d,w,h,4+rnd()*8,'R');
    }
    if(i===0){
      stage.solids.push(riverBridge);
      for(const side of [-1,1]){
        const [x,,z,w,,d]=riverBridge;
        stage.solids.push([x+side*(w/2-.12),bridgeDeck+.35,z,.16,.82,d*.92,wood,'bridgeRail']);
      }
      fillWoodland(stage.solids,1161,[[-34,5,17,17],[29,-17,15,15],[-30,-18,13,12],[41,14,13,13]],68);
      stage.solids=stage.solids.filter(([x,,z,,,,,kind])=>kind!=='T'||!nearRiver(x,z,.85));
    }
    if(i===4){
      fillWoodland(stage.solids,4614,[[-40,-310,14,15],[34,-328,14,15],[-32,-337,12,13]],36);
    }
    const lookout=i===0?[17,22.2]:i===4?[-1.85,-294.7]:null;
    if(lookout){
      const [x,z]=lookout,base=Math.round(naturalCampaignHeight(x,z)*4)/4;
      if(i===0)stage.watchtower=makeWatchtower(x,z,base);
      const parts=stage.watchtower?.parts??lookoutStairs(x,z,3.7).map(b=>raiseSolid(b,base));
      const margin=stage.watchtower?1.6:.9;
      stage.solids=stage.solids.filter(b=>b[7]!=='T'||!parts.some(part=>
        Math.abs(part[0]-b[0])<part[3]/2+margin&&Math.abs(part[2]-b[2])<part[5]/2+margin));
      if(stage.watchtower){
        const back=stage.watchtower.z-stage.watchtower.depth/2;
        campaignGrades.push([x,(z+back)/2,4.1,(z-back)/2+1.45,base,4.5]);
      }else campaignGrades.push([x,z-4.1,4.3,6.9,base,5]);
      stage.solids.push(...parts);
    }
    const brushLayout=i===0?woodlandBrush:i===1?trenchesBrush:i===4?ridgeBrush:emptyBrushes;
    stage.brush=placeBrushes(stage.solids,brushLayout);
    if(i===0)stage.brush=stage.brush.filter(([x,z,,rz])=>!nearRiver(x,z,rz+.24));
    stage.gardens=stage.houses.flatMap(house=>{
      const clearPad=(x,z)=>!stage.houses.some(other=>other!==house
        &&Math.abs(x-other.x)<other.w/2+4.5&&Math.abs(z-other.z)<other.d/2+4.5);
      const site=gardenSite(house,stage.solids,[-90,90,stage.bottom,stage.top],i===0,clearPad);
      if(!site)return [];
      campaignGardenGrades.push([...site,2.8,2.7,house.base,3.2]);
      return [[...site,house.base]];
    });
  }
  bakeCampaignTerrain();
  for(const stage of campaignStages)stage.solids=stage.solids.map(anchorCampaignSolid);
  return campaignStages.flatMap(stage=>stage.solids);
}
const campaignSolids=makeCampaign();
const {lake:{points:lakePoints},city:{points:cityPoints}}=gameData.mapas.cenarios;
function makeLake(){
  let sd=11;const rnd=()=>(sd=sd*16807%2147483647)/2147483647;
  const out=[],wd=[.45,.32,.2],wood2=[.5,.34,.2];
  const ok=(x,z,r)=>Math.abs(x)>4&&!(Math.abs(x)>56&&z>-52&&z<-12)&&!(x>-74&&x<-30&&z>-82&&z<-46)&&!lakePoints.some(c=>Math.hypot(x-c[0],z-c[1])<c[2]+4)&&!out.some(b=>b[7]!=='X'&&Math.hypot(x-b[0],z-b[2])<b[3]/2+b[5]/2+r);
  out.push([0,.7,-124.6,172,1.4,.4,wd,'X'],[0,.7,60.6,172,1.4,.4,wd,'X'],[-84.6,.7,-32,.4,1.4,186,wd,'X'],[84.6,.7,-32,.4,1.4,186,wd,'X']);
  out.push(...tower(48,-40),...tower(-48,-24));
  [[-30,-28],[30,-36],[34,-72],[-34,8]].forEach(([x,z],i)=>out.push(i<2?[x,1.4,z,7,2.8,5.5,wood2,'H']:[x,1.1,z,4,2.2,3.2,[.45,.3,.18],'H']));
  [[-54,8,1],[20,-20,1],[54,-72,-1],[-20,-44,-1]].forEach(([x,z,d])=>{for(let k=0;k<7;k++)out.push([x+d*k*4.2,.5,z,4,1,.25,wood2,'F']);});
  const add=(n,tries,f,r)=>{for(let t=0,c=0;t<tries&&c<n;t++){const b=f();if(ok(b[0],b[2],r==null?Math.max(b[3],b[5])/2+1:r)){out.push(b);c++;}}};
  const X=()=>rnd()*152-76,Z=()=>-118+rnd()*170;
  add(8,300,()=>{const l=rnd()<.5;return[X(),1.3,Z(),l?6:2.4,2.6,l?2.4:6,[[.72,.2,.16],[.2,.5,.35],[.18,.38,.62],[.85,.5,.15]][rnd()*4|0],'K'];});
  add(14,300,()=>{const l=rnd()<.5;return[X(),.9,Z(),l?5:.5,1.8,l?.5:5,[.62,.62,.6],'D'];});
  add(22,300,()=>[X(),.55,Z(),1.3,1.1,1.3,wood,'C']);
  add(28,300,()=>[X(),.6,Z(),1.4,1.2,1.4,[.85,.72,.3],'S']);
  add(50,600,()=>{const w=1.4+rnd()*2,h=.9+rnd()*1.4,d=1.4+rnd()*2;return[X(),h/2,Z(),w,h,d,[.5+.1*rnd(),.5+.08*rnd(),.47],'R'];},1.5);
  add(110,1500,()=>[X(),1.5,Z(),.7,3,.7,[.33,.22,.12],'T'],3);
  return out;
}

const {cityColumns,cityRows}=gameData.mapas.gradeDaCidade;
function makeCity(){
  let sd=23;const rnd=()=>(sd=sd*16807%2147483647)/2147483647,out=[];
  const pal=[[.62,.58,.5],[.5,.55,.62],[.7,.45,.38],[.45,.5,.45],[.76,.72,.66],[.42,.44,.5]];
  cityColumns.forEach(([a,b])=>cityRows.forEach(([c,d])=>{const h=rnd()<.3?5+rnd()*4:10+rnd()*20;out.push([(a+b)/2,h/2,(c+d)/2,b-a,h,d-c,pal[rnd()*6|0],'B']);}));
  const cw=[.5,.5,.5];out.push([0,.8,-86.5,134,1.6,.4,cw,'X'],[0,.8,6.5,134,1.6,.4,cw,'X'],[-66.5,.8,-40,.4,1.6,93,cw,'X'],[66.5,.8,-40,.4,1.6,93,cw,'X']);
  const ok=(x,z,r)=>!(Math.abs(x)>55&&Math.abs(z+40)<16)&&x>-64&&x<64&&z>-84&&z<4&&!out.some(b=>Math.abs(x-b[0])<b[3]/2+r&&Math.abs(z-b[2])<b[5]/2+r);
  const add=(n,f,r)=>{for(let t=0,c=0;t<800&&c<n;t++){const b=f();if(ok(b[0],b[2],r)){out.push(b);c++;}}};
  const X=()=>rnd()*124-62,Z=()=>rnd()*86-84,L=()=>rnd()<.5;
  add(18,()=>{const l=L();return[X(),.75,Z(),l?4.4:2,1.5,l?2:4.4,[[.7,.12,.1],[.15,.3,.6],[.85,.85,.85],[.1,.1,.12],[.9,.75,.15]][rnd()*5|0],'V'];},2);
  add(12,()=>{const l=L();return[X(),.55,Z(),l?4:.6,1.1,l?.6:4,[.62,.62,.6],'D'];},1.5);
  add(20,()=>[X(),.6,Z(),1.4,1.2,1.4,wood,'C'],1.5);
  add(5,()=>[X(),1.3,Z(),6,2.6,2.4,[.2,.5,.35],'K'],2);
  return out;
}
function buildCity(A,rnd){
  A(cube,0,-.5,-40,520,1,520,[.3,.3,.32],{pat:10});
  cityColumns.forEach(([a,b])=>cityRows.forEach(([c,d])=>A(cube,(a+b)/2,.08,(c+d)/2,b-a+2,.16,d-c+2,[.66,.64,.6],{pat:1})));
  for(let x=-64;x<64;x+=6)A(cube,x,.012,-40,3,.01,.25,[.95,.8,.2],{glow:.2});
  [-26,26].forEach(cx=>{for(let z=-84;z<4;z+=6)A(cube,cx,.012,z,.25,.01,3,[.95,.95,.9],{glow:.2});
    [-8,8].forEach(sx=>{for(let i=0;i<8;i++)A(cube,cx+sx,.014,-46+i*1.8,2.4,.01,.9,[.95,.95,.95],{glow:.15});});});
  for(let x=-60;x<=60;x+=15)[-48.5,-31.5].forEach((z,k)=>{
    A(cyl,x,2.6,z,.14,5.2,.14,[.2,.2,.22]);A(ball,x,5.3,z,.5,.3,.5,[1,.95,.75],{glow:1});
    plantTree(A,x+7.5,z,4.1+.45*k,'broadleaf',true);});
  for(let i=0;i<44;i++){const a=i/44*6.2832+rnd()*.1,h=30+rnd()*70,w=14+rnd()*14,g=.4+.2*rnd();
    A(cube,Math.cos(a)*(115+rnd()*30),h/2,-40+Math.sin(a)*(85+rnd()*30),w,h,w+rnd()*8,[g,g+.03,g+.08],{pat:9});}
  solids.forEach(b=>{const[x,y,z,w,h,d,c,k]=b,P=b.slice(0,6);
    if(k==='B'){A(cube,...P,c,{pat:9});A(cube,x,y+h/2+.15,z,w+.4,.3,d+.4,[.3,.3,.32]);if(h>12)A(cube,x+w*.2,y+h/2+.9,z-d*.2,2.4,1.2,2.4,[.55,.56,.58]);return;}
    if(k==='V'){const l=w>d;A(cube,x,.6,z,w,.7,d,c);A(cube,x,1.15,z,l?w*.5:w*.92,.5,l?d*.92:d*.5,[.14,.2,.27],{glow:.15});
      [-1,1].forEach(a=>[-1,1].forEach(e=>A(cube,x+(l?a*w*.33:e*w*.5),.22,z+(l?e*d*.5:a*d*.33),l?.7:.15,.45,l?.15:.7,[.05,.05,.06])));}
    else A(cube,...P,c,{pat:k==='D'?2:k==='K'?6:k==='X'?1:4});
    if(k!=='X')shade(b);});
}
function buildLake(A,rnd){
  A(cube,0,-.5,-32,520,1,520,[.42,.6,.28],{pat:5});
  A(cube,0,.007,-32,5,.014,184,[.6,.5,.36],{pat:5});
  A(cube,-52,.006,-64,44,.012,33,[.76,.68,.48],{pat:5});
  A(cube,-52,.012,-64,40,.012,30,[.32,.27,.18],{pat:5});for(let i=0;i<46;i++){const a=rnd()*6.2832;A(cube,-52+Math.cos(a)*(20+rnd()*2),.5,-64+Math.sin(a)*(15+rnd()*2),.05,1+rnd()*.5,.05,[.35,.5,.2],{cd:60},Ry(rnd()*3));}
  for(let i=0;i<600;i++){const x=rnd()*164-82;if(Math.abs(x)<2.6)continue;
    A(cube,x,.12,-122+rnd()*178,.05,.25+.2*rnd(),.05,[.2+.12*rnd(),.45+.15*rnd(),.15],{cd:55},Ry(rnd()*3));}
  const fl=gameData.modelos.vegetacao.flores;
  for(let i=0;i<200;i++){const x=rnd()*164-82,z=-122+rnd()*178;if(Math.abs(x)<3)continue;
    A(cube,x,.1,z,.03,.2,.03,[.2,.45,.15],{cd:50});A(cube,x,.22,z,.1,.08,.1,fl[i%fl.length],{glow:.2,cd:50});}
  for(let i=0;i<28;i++){const a=i/28*6.2832+rnd()*.2,r=215+rnd()*30,h=60+rnd()*50,w=h*(1.5+rnd()*.7),x=Math.cos(a)*r,z=-32+Math.sin(a)*r;
    A(cone,x,h/2-1,z,w,h,w,[.4+.06*rnd(),.47,.55]);A(cone,x,h*.83-1,z,w*.37,h*.34,w*.37,[.95,.97,1]);}
  for(let i=0;i<18;i++){const a=i/18*6.2832+rnd()*.3,r=140+rnd()*12,x=Math.cos(a)*r,z=-32+Math.sin(a)*r;
    A(ball,x,-1,z,28+rnd()*20,6+rnd()*5,28+rnd()*20,[.34+.04*rnd(),.55,.25]);}
  for(let i=0;i<145;i++){const a=rnd()*6.2832,r=112+rnd()*34,x=Math.cos(a)*r*.9,z=-32+Math.sin(a)*r;
    if(Math.abs(x)<90&&z>-126&&z<62)continue;plantTree(A,x,z,9+rnd()*6,'mixed',true);}
  A(cube,-52,.011,-64,40,.02,30,[.24,.42,.45],{pat:11});
  growBrush(A,lakeBrush);
  solids.forEach((b,i)=>{const[x,y,z,w,h,d,c,k]=b,P=b.slice(0,6);
    if(k==='T')plantTree(A,x,z,7.5+rnd()*3,'mixed',i%4!==0);
    else if(k==='R'){A(ball,x,h*.4,z,w*.55,h*.62,d*.55,c);A(ball,x+w*.2,h*.3,z-d*.15,w*.35,h*.45,d*.35,c.map(v=>v*1.12));}
    else if(k==='H'){
      A(cube,...P,c,{pat:6});
      const garden=gardenSite({x,z,w,d},solids,bnd);
      if(garden)growGarden(A,...garden);
      const hd=d/2+.45,sl=.45,L=hd/Math.cos(sl),ry=h+hd*Math.tan(sl)/2,rc=[.38,.17,.13];
      A(cube,x,ry,z-hd/2,w+.9,.2,L,rc,{},Rx(-sl));A(cube,x,ry,z+hd/2,w+.9,.2,L,rc,{},Rx(sl));
      A(cube,x,h+.4,z,w,.8,d*.5,c,{pat:6});
      A(cube,x-w*.28,h*.55,z+d/2+.02,1,.9,.04,[.25,.4,.5],{glow:.2});A(cube,x+w*.25,1,z+d/2+.02,1.1,2,.05,[.25,.15,.08]);
      A(cube,x+w*.3,h+1.5,z-d*.2,.6,1.4,.6,[.5,.46,.42]);}
    else if(k==='X'){A(cube,...P,c,{pat:4});A(cube,x,y+h/2+.04,z,w+.1,.08,d+.1,[.25,.17,.1]);}
    else{A(cube,...P,c,{pat:4});if(k==='L')A(cube,x,y+h/2+.05,z,w+.25,.1,d+.25,[.38,.38,.4]);}
    if(k!=='X')shade(b);});
}
const lakeSolids=makeLake(),openFieldSolids=makeField();
const lakeBrush=placeBrushes(lakeSolids,gameData.mapas.matagalValeDoLago);
const fieldBrush=placeBrushes(openFieldSolids,gameData.mapas.matagalPaisagem);
const mapGeometry={
  lake:{solids:lakeSolids,brush:lakeBrush},
  city:{solids:makeCity()},
  campaign:{solids:campaignSolids,brush:campaignStages.flatMap(stage=>stage.brush),
    bnd:campaignBounds,zones:[[...campaignProfile.inicio,4,3],[...bunkerLevel.posts[0],4,3]]},
  front:{solids:groundedFrontSolids,brush:frontBrush},
  echo:{solids:echoSolids},
  arena:{solids:arenaSolids},
  field:{solids:openFieldSolids,brush:fieldBrush},
  proc:{solids:makeField(5,true)}
};
const MAPS=Object.fromEntries(Object.entries(gameData.mapas.cenarios).map(([id,map])=>[id,{...map,...mapGeometry[id]}]));
function selectCampaign(id){
  if(id===campaignId)return;
  campaignId=id;campaignProfile=campaignCatalog[id];
  campaignStages=campaignProfile.fases.map(stage=>({...stage}));
  campaignLength=campaignStages.length+Number(!campaignProfile.frenteContinua);
  campaignRelief=campaignProfile.morros??auroraRelief;
  campaignGrades=makeCampaignGrades(campaignProfile);
  campaignHouseGrades.length=campaignGardenGrades.length=0;
  const bunker=campaignProfile.bunker;
  campaignBunkerSolids=bunker?[...bunkerSolids.filter(piece=>piece[7]!=='cover'),
    ...bunker.coberturas.map(([x,z,w,d,h])=>[x,bunkerLevel.floor+h/2,z,w,h,d,bunker.cor,'cover'])]:bunkerSolids;
  const original=gameData.mapas.cenarios.campaign;
  Object.assign(MAPS.campaign,{name:campaignProfile.nome,preview:campaignProfile.preview??original.preview,
    atmosphere:campaignProfile.atmosfera??original.atmosphere,solids:makeCampaign(),
    brush:campaignStages.flatMap(stage=>stage.brush),zones:[[...campaignProfile.inicio,4,3],[...bunkerLevel.posts[0],4,3]]});
}
let curMap='front',solids=frontSolids,bnd=frontBounds,coverSolids=[],mapImage=null;
const cellSize=8;
let solidCells=new Map();
function cellKey(x,z){return x+z*1000;}
function indexSolids(){
  solidCells=new Map();
  for(const b of solids){
    const [x,,z,w,,d]=b;
    for(let iz=Math.floor((z-d/2-1.5)/cellSize);iz<=Math.floor((z+d/2+1.5)/cellSize);iz++){
      for(let ix=Math.floor((x-w/2-1.5)/cellSize);ix<=Math.floor((x+w/2+1.5)/cellSize);ix++){
        const key=cellKey(ix,iz);
        if(!solidCells.has(key))solidCells.set(key,[]);
        solidCells.get(key).push(b);
      }
    }
  }
}
const emptyCell=[];
const nearbySolids=(x,z)=>solidCells.get(cellKey(Math.floor(x/cellSize),Math.floor(z/cellSize)))||emptyCell;
function setMap(n){
  curMap=n;solids=MAPS[n].solids;bnd=MAPS[n].bnd;WL=null;mapImage=null;
  indexSolids();
  coverSolids=solids.filter(b=>b[4]>=1.2&&b[1]-b[4]/2<.3&&!'WPXFQ'.includes(b[7]));
}
function terrainShape(hill){
  const [x,z,rx,rz]=hill,hills=[hill],nx=Math.ceil(rx*2/1.35),nz=Math.ceil(rz*2/1.35);
  const height=(px,pz)=>elevationAt(px,pz,hills);
  const points=Array.from({length:(nx+1)*(nz+1)},(_,i)=>{
    const px=x-rx+2*rx*(i%(nx+1))/nx,pz=z-rz+2*rz*Math.floor(i/(nx+1))/nz,y=height(px,pz);
    const n=[height(px-.2,pz)-height(px+.2,pz),.4,height(px,pz-.2)-height(px,pz+.2)];
    const len=Math.hypot(...n);
    return [px,y+.014,pz,...n.map(v=>v/len)];
  });
  const vertices=[];
  for(let row=0;row<nz;row++)for(let col=0;col<nx;col++){
    const i=row*(nx+1)+col,a=points[i],b=points[i+1],c=points[i+nx+1],d=points[i+nx+2];
    if(Math.max(a[1],b[1],c[1],d[1])>.015)vertices.push(...a,...c,...b,...b,...c,...d);
  }
  return {data:new Float32Array(vertices),count:vertices.length/6};
}
function terrainSectorMesh(stage){
  const first=Math.round((stage.bottom-terrainMinZ)/terrainStep),rows=Math.round((stage.top-stage.bottom)/terrainStep);
  const vertices=new Float32Array((rows+1)*terrainStride*9),indices=new Uint16Array(rows*terrainCols*6);
  const [red,green,blue]=stage.ground,open=openCampaign(campaignProfile);
  const woodland=!open&&stage===campaignStages[0];
  let vertex=0,index=0;
  for(let r=0;r<=rows;r++)for(let col=0;col<=terrainCols;col++){
    const row=first+r,i=row*terrainStride+col,x=terrainLeft+col*terrainStep,z=terrainMinZ+row*terrainStep;
    const height=campaignHeights[i];
    const nx=campaignHeights[i-Number(col>0)]-campaignHeights[i+Number(col<terrainCols)];
    const nz=campaignHeights[i-(row>0?terrainStride:0)]-campaignHeights[i+(row<terrainRows?terrainStride:0)];
    const length=Math.hypot(nx,2*terrainStep,nz),up=2*terrainStep/length;
    const beach=woodland&&nearRiver(x,z,2.3)?1-smoothRange(riverSurface,riverSurface+.94,height):0;
    const tint=.91+Math.min(height,6)*.025;
    const earth=clamp((1-up)*1.7+beach*.85,0,1);
    const pathX=x+Math.sin(z*.11)*.31,pathZ=Math.abs(z-riverBridge[2])-riverBridge[5]/2;
    const path=woodland
      ?(1-smoothRange(.75,2.7,Math.abs(pathX-riverBridgeX)))*smoothRange(-.3,.6,pathZ)*(1-smoothRange(8,11,pathZ))
      :1-smoothRange(.8,2.6,Math.min(Math.abs(pathX),Math.abs(pathX-26),Math.abs(pathX+26)));
    vertices[vertex++]=x;vertices[vertex++]=height;vertices[vertex++]=z;
    vertices[vertex++]=nx/length;vertices[vertex++]=up;vertices[vertex++]=nz/length;
    vertices[vertex++]=(red*tint*(1-earth)+(.38-beach*.10)*earth)*(1-path)+.51*path;
    vertices[vertex++]=(green*tint*(1-earth)+(.31-beach*.07)*earth)*(1-path)+.43*path;
    vertices[vertex++]=(blue*tint*(1-earth)+(.22-beach*.05)*earth)*(1-path)+.33*path;
    if(open){
      const dune=.91+.071*Math.sin(x*.061+z*.087)+.165*(1-up);
      vertices[vertex-3]=red*dune;vertices[vertex-2]=green*dune;vertices[vertex-1]=blue*dune;
    }
    if(r===rows||col===terrainCols)continue;
    const a=r*terrainStride+col,b=a+1,c=a+terrainStride,d=c+1;
    indices[index++]=a;indices[index++]=c;indices[index++]=b;
    indices[index++]=b;indices[index++]=c;indices[index++]=d;
  }
  return makeMesh(vertices,true,indices);
}
function riverWaterMesh(){
  const vertices=[],indices=[],cols=10,rows=riverEnds[1]-riverEnds[0];
  for(let row=0;row<=rows;row++){
    const x=riverEnds[0]+row,center=riverCenter(x),width=riverWidth(x)+1.25;
    for(let col=0;col<=cols;col++){
      const z=center+width*(2*col/cols-1);
      const depth=smoothRange(0,2.2,riverSurface-campaignTerrainAt(x,z));
      vertices.push(x,riverSurface,z,0,1,0,.32-depth*.19,.43-depth*.17,.35-depth*.053);
      if(row===rows||col===cols)continue;
      const a=row*(cols+1)+col,b=a+1,c=a+cols+1,d=c+1;
      indices.push(a,b,c,b,d,c);
    }
  }
  return makeMesh(vertices,true,new Uint16Array(indices));
}
function growRiver(A){
  const rng=vegetationRandom(7943);
  for(let x=-85;x<88;x+=1.2+rng()*1.1){
    for(const side of [-1,1]){
      const z=riverCenter(x)+side*(riverWidth(x)+rng()*.8+.24);
      if(overlaps(riverBridge,x,z,.29)||collides(x,z,.25))continue;
      const y=groundAt(x,z),size=.13+rng()*.34;
      A(foliage,x,y+.055,z,size,.14+rng()*.12,size*.71,[.36,.35,.27],{pat:10},Ry(rng()*6.28));
      if(rng()<.34||riverFords.some(f=>Math.abs(x-f)<3))continue;
      const height=.48+rng()*.37;
      A(grassMesh,x,y,z,.43,height,.51,[.35,.46,.20],{pat:13},Ry(rng()*6.28));
    }
  }
  for(const x of riverFords){
    for(let i=0;i<17;i++){
      const px=x+(rng()-.5)*2.8,pz=riverCenter(px)+(rng()*2-1)*(riverWidth(px)+.65);
      const floor=campaignTerrainAt(px,pz),height=(i%4===0?.28:.12)+rng()*.21;
      A(foliage,px,floor+height*.43,pz,.32+rng()*.5,height,.19+rng()*.32,[.48,.43,.33],{pat:10},Ry(rng()*6.28));
    }
  }
}
function drawRiverBridge(A,b){
  const [x,y,z,w,h,d]=b,planks=Math.ceil(d/.31),depth=d/planks;
  A(cube,x,y-.024,z,w-.12,h-.048,d,[.31,.23,.16],{pat:6});
  for(let i=0;i<planks;i++){
    const tone=.88+(i*7%11)*.022;
    A(cube,x,y+h/2-.032,z-d/2+(i+.5)*depth,w,.064,depth-.015,[.59*tone,.43*tone,.27*tone],{pat:16});
  }
  for(const side of [-1,1]){
    const railX=x+side*(w/2-.12),end=d*.46;
    A(cube,railX,bridgeDeck+.70,z,.14,.12,2*end+.13,wood,{pat:16});
    A(cube,railX,bridgeDeck+.38,z,.11,.082,2*end,wood,{pat:16});
    for(const offset of [-end,-end/3,end/3,end]){
      const base=campaignTerrainAt(railX,z+offset)-.12,top=bridgeDeck+.8;
      A(cube,railX,(base+top)/2,z+offset,.18,top-base,.21,[.40,.29,.19],{pat:16});
    }
  }
}
function dressWatchtower(A,tower){
  const {x,z,base,deck,roof,entrance,landing,width,depth,stairWidth,timber,trim}=tower;
  const beam=(px,y1,z1,y2,z2,w,h,color)=>{
    const dy=y2-y1,dz=z2-z1;
    A(cube,px,(y1+y2)/2,(z1+z2)/2,w,h,Math.hypot(dy,dz),color,{pat:16},Rx(-Math.atan2(dy,dz)));
  };
  const back=z-depth/2,front=z+depth/2;
  for(const side of [-1,1]){
    const px=x+side*(width/2-.22),railX=x+side*(stairWidth/2-.13);
    beam(px,base+.7,back+.25,deck-.25,front-.25,.17,.19,trim);
    beam(px,base+.7,front-.25,deck-.25,back+.25,.17,.19,trim);
    beam(railX,base+.11,entrance,deck-.10,landing,.20,.26,timber);
    beam(railX,base+1.05,entrance-.25,deck+.83,landing+.25,.19,.12,trim);
    A(cube,px,deck+.965,z,.23,.08,depth,trim,{pat:16});
    A(cube,px,roof-.13,z,.24,.24,depth+.28,trim,{pat:16});
  }
  A(cube,x,deck+1.05,back+.10,width,.085,.27,trim,{pat:16});
  A(cube,x,roof+.02,front+.26,width+.66,.28,.14,trim,{pat:16});
  A(cube,x+width*.38,roof-.32,front+.16,.18,.24,.16,[.94,.70,.37],{glow:.48});
}
function growGarden(A,x,z,y=groundAt(x,z)){
  const rng=vegetationRandom(Math.imul(Math.round(x*131),374761393)^Math.round(z*97));
  const timber=[.43,.29,.17],soil=[.28,.19,.125];
  A(cube,x,y+.027,z,3.6,.055,3.15,[.34,.25,.16],{pat:5});
  for(const side of [-1,1]){
    A(cube,x+side*1.79,y+.07,z,.12,.14,3.16,timber,{pat:12});
    A(cube,x,y+.07,z+side*1.56,3.6,.14,.12,timber,{pat:12});
  }
  for(let row=0;row<3;row++){
    const px=x+(row-1)*1.08;
    A(cube,px,y+.067,z,.76,.093,2.81,soil,{pat:18});
    for(let i=0;i<6;i++){
      const pz=z-1.12+i*.45,plantX=px+(rng()-.5)*.13,bearing=rng()*6.28;
      if(row===0){
        A(foliage,plantX,y+.18,pz,.35,.21,.32,[.30,.51,.18],{pat:13},Ry(bearing));
        A(foliage,plantX+.06,y+.235,pz-.014,.23,.16,.24,[.41,.60,.23],{pat:13},Ry(bearing+1.3));
      }else if(row===1){
        A(foliage,plantX,y+.136,pz,.12,.13,.12,[.74,.37,.12],{pat:10});
        A(fernMesh,plantX,y+.15,pz,.32,.41,.34,[.21,.40,.15],{pat:13},Ry(bearing));
      }else{
        A(cube,plantX-.13,y+.24,pz,.035,.42,.04,timber,{pat:12});
        A(fernMesh,plantX,y+.17,pz,.38,.61,.37,[.20,.40,.16],{pat:13},Ry(bearing));
        A(foliage,plantX+.09,y+.24,pz-.03,.11,.12,.11,[.69,.20,.115],{pat:10});
        if(i%2===0)A(foliage,plantX-.05,y+.28,pz+.08,.105,.1,.1,[.76,.28,.12],{pat:10});
      }
    }
  }
}
const treeSpecies=gameData.modelos.vegetacao.arvores,treeTypes=Object.keys(treeSpecies);
function plantTree(A,x,z,height,species='mixed',distant=false,snow=false){
  const seed=Math.imul(Math.round(x*97),374761393)^Math.imul(Math.round(z*113),668265263);
  const rng=vegetationRandom(seed);
  const kind=species==='mixed'?treeTypes[Math.floor(rng()*treeTypes.length)]:species==='broadleaf'?'oak':species;
  const pine=kind==='pine',birch=kind==='birch',willow=kind==='willow',ground=groundAt(x,z);
  const {copa:crownColor,casca:bark}=treeSpecies[kind]??treeSpecies.oak;
  const tint=.82+rng()*.34,diameter=clamp(height*(.058+rng()*.024),.30,.83);
  const lean=(rng()-.5)*height*.15,drift=(rng()-.5)*height*.15;
  const stem=y=>{
    const rise=(y/height)**1.6;
    return [x+lean*rise,ground+y,z+drift*rise];
  };
  const limb=(from,to,width,color)=>{
    const dy=to[1]-from[1],dx=to[0]-from[0],dz=to[2]-from[2];
    const len=Math.hypot(dx,dy,dz),run=Math.hypot(dx,dz),up=[dx/len,dy/len,dz/len];
    const right=run>.001?[dz/run,0,-dx/run]:[1,0,0];
    const f=vx(right,up),rotation=new Float32Array([...right,0,...up,0,...f,0,0,0,0,1]);
    A(treeWood,(from[0]+to[0])*.5,(from[1]+to[1])*.5,(from[2]+to[2])*.5,width,len+.025,width,color,{pat:birch?14:12},rotation);
  };
  const leaves=(center,wide,tall,long,bearing,shade)=>{
    const mesh=treeCrowns[distant?2:rng()<.52?0:1];
    const color=crownColor.map(v=>v*tint*shade);
    A(mesh,...center,wide,tall,long,color,{pat:13},Ry(bearing));
  };
  const base=stem(0),fork=stem(height*(pine?.52:.49)),upper=stem(height*.80);
  const barkTone=bark.map(v=>v*tint);
  const trunk=birch?diameter*.73:diameter;
  limb(base,fork,trunk,barkTone);
  limb(fork,upper,trunk*.51,barkTone);
  limb(upper,stem(height*.96),trunk*.26,barkTone);
  const bearing=rng()*Math.PI*2;
  if(!distant){
    for(let i=0;i<3;i++){
      const angle=bearing+i*Math.PI*2/3,root=diameter*(.7+rng()*.65);
      const rx=x+Math.cos(angle)*root,rz=z+Math.sin(angle)*root;
      limb(stem(diameter*.71),[rx,groundAt(rx,rz)+.04,rz],diameter*.46,barkTone);
    }
  }
  const branchCount=distant?(pine?6:5):(pine?10:7);
  const spread=(.88+rng()*.26)*(birch?.68:willow?1.23:1);
  for(let i=0;i<branchCount;i++){
    const level=i/(branchCount-1),angle=bearing+i*2.399+(rng()-.5)*.64;
    const y=height*((pine?.31:.53)+level*(pine?.60:.32)+(rng()-.5)*.055);
    const from=stem(y);
    const reach=height*spread*(pine?.06+.25*(1-level)**.78:.14+.13*Math.sin(Math.PI*(.23+level*.66)))*(.81+rng()*.30);
    const dx=Math.sin(angle)*reach,dz=Math.cos(angle)*reach;
    const rise=height*(pine?.015+rng()*.05:willow?-.06+rng()*.08:.06+rng()*.10);
    const elbow=[from[0]+dx*.53,from[1]+rise*.47,from[2]+dz*.53];
    const end=[from[0]+dx,from[1]+rise,from[2]+dz];
    const branchWidth=diameter*(pine?.30:.40)*(1-level*.59);
    if(distant){
      limb(from,end,branchWidth,barkTone);
    }else{
      limb(from,elbow,branchWidth,barkTone);
      limb(elbow,end,branchWidth*.54,barkTone);
    }
    if(pine){
      const color=crownColor.map(v=>v*tint*(.83+rng()*.26));
      const center=[from[0]+dx*.49,from[1]+rise*.7,from[2]+dz*.49];
      A(distant?treeCrowns[2]:firBough,...center,reach*(distant?.51:.97),height*(distant?.10:.21),reach*.61,color,{pat:13},Ry(angle));
      if(snow&&!distant&&i%2===0)A(firBough,center[0],center[1]+.11,center[2],reach*.78,height*.13,reach*.45,[.72,.81,.87],{},Ry(angle));
    }else{
      const radius=height*(.136+rng()*.064)*(1-level*.22)*(birch?.79:1);
      leaves([end[0],end[1]+radius*(willow?-.22:.36),end[2]],radius*(.90+rng()*.29),radius*(willow?1.18:.65+rng()*.26),radius,angle,.88+rng()*.27);
      if(!distant&&i%2===0){
        const side=angle+.84,twig=[elbow[0]+Math.sin(side)*reach*.52,elbow[1]+rise*.81,elbow[2]+Math.cos(side)*reach*.52];
        limb(elbow,twig,branchWidth*.45,barkTone);
        leaves([twig[0],twig[1]+radius*.18,twig[2]],radius*.65,radius*.64,radius*.70,side,.79+rng()*.25);
      }
    }
  }
  leaves(stem(height*.92),height*(pine?.075:.155),height*(pine?.108:.140),height*(pine?.072:.153),bearing,1.04);
}
function growBrush(A,patches){
  const greens=gameData.modelos.vegetacao.matagal;
  for(const [x,z,rx,rz,h] of patches){
    const seed=Math.imul(Math.round(x*43),362437)^Math.imul(Math.round(z*71),75731);
    const rng=vegetationRandom(seed),count=Math.round(14+rx*rz*.9);
    for(let i=0;i<count;i++){
      const angle=i*2.399+rng()*.50,dist=Math.sqrt((i+.55)/count);
      const px=x+rx*dist*Math.cos(angle),pz=z+rz*dist*Math.sin(angle);
      if(collides(px,pz,.16))continue;
      const y=groundAt(px,pz),height=h*(.82+rng()*.34)*(1-dist*.19);
      const color=greens[Math.floor(rng()*greens.length)],bearing=rng()*6.2832;
      const w=.78+rng()*.65;
      A(grassMesh,px,y,pz,w,height,w,color,{pat:13},Ry(bearing));
      if(i%2===0){
        const leafColor=greens[(i+2)%greens.length];
        A(fernMesh,px,y+.075,pz,.75+rng()*.44,height*1.52,1.26+rng()*.52,leafColor,{pat:13},Ry(bearing+1.1));
        if(i%4===0)A(fernMesh,px,y+.08,pz,.75,height*1.43,1.5,leafColor,{pat:13},Ry(bearing+3.7));
      }
      if(i%3===1){
        const w=.39+rng()*.22;
        A(treeCrowns[0],px,y+height*.39,pz,w,height*.22,w*.96,greens[i%greens.length],{pat:13},Ry(bearing*.83));
      }
    }
  }
}
function buildOperation(A,rnd){
  const forest=curMap==='front';
  const moss=[.29,.39,.23],olive=[.29,.39,.22],light=[.43,.51,.27];
  A(cube,0,-.5,0,190,1,190,forest?moss:[.38,.42,.39],{pat:5});
  if(forest){
    for(const hill of frontHills)A(terrainShape(hill),0,0,0,1,1,1,[.30,.44,.24],{pat:5});
    A(cube,0,.007,0,5,.014,78,[.53,.45,.31],{pat:5});
    A(cube,0,.009,17,58,.015,3.4,[.46,.41,.29],{pat:5});
    A(cube,0,.009,-20,42,.015,4,[.46,.41,.29],{pat:5});
    for(const [x,,z,,,,,kind] of solids)if(kind==='T')plantTree(A,x,z,6+rnd()*3);
    for(let i=0;i<68;i++){
      const x=rnd()*66-33,z=rnd()*72-36;
      if(Math.abs(x)<3||Math.abs(z)>26&&Math.abs(x)<8||collides(x,z,.65))continue;
      for(let j=-1;j<=1;j++){
        const px=x+j*.45,pz=z+rnd()*.4;
        A(foliage,px,groundAt(px,pz)+.27+rnd()*.12,pz,.68,.38,.59,j===0?light:olive,{pat:8});
      }
    }
    for(let i=0;i<68;i++){
      const a=i*.39,dist=48+rnd()*21,x=Math.cos(a)*dist,z=Math.sin(a)*dist;
      if(Math.abs(x)>37||Math.abs(z)>42)plantTree(A,x,z,6+rnd()*7,'mixed',true);
    }
    growBrush(A,frontBrush);
  }else{
    A(cube,0,.006,0,60,.012,68,[.48,.51,.47],{pat:2});
    for(const x of [-27,27]){
      A(cube,x,.016,0,.19,.015,66,[.88,.62,.24]);
      for(let z=-30;z<=30;z+=5)A(cube,x,.02,z,.65,.01,1.45,[.71,.74,.67]);
    }
    for(const z of [-39,39])for(const x of [-20,-8,8,20])A(cube,x,3,z,9,6+4*rnd(),5,[.29,.34,.32],{pat:1});
  }
  for(const b of solids){
    const [x,y,z,w,h,d,c,k]=b;
    if(k==='T'){shade(b);continue;}
    if(k==='stairs'){
      A(cube,x,y,z,w,h,d,c,{pat:9});
      if(d<.6&&w>3&&h<3.5)A(cube,x,y+h/2+.012,z+d*.37,w*.98,.024,.08,[.86,.68,.32],{glow:.23});
      continue;
    }
    const top=y+h/2;
    A(cube,x,y,z,w,h,d,c,{pat:k==='B'?7:k==='C'?6:forest?1:9});
    if(k==='W'){
      A(cube,x,top+.06,z,w+.1,.18,d+.1,forest?[.39,.4,.33]:[.28,.35,.34],{pat:1});
      if(!forest){
        const stripe=z<0?[.74,.34,.21]:[.29,.51,.61];
        A(cube,x,h*.64,z,w+.016,.15,d+.016,stripe,{glow:.35});
        const horizontal=w>d,length=horizontal?w:d;
        if(length<30){
          const darkMetal=[.21,.27,.26],lightColor=[1,.76,.41];
          for(const sign of [-1,1]){
            const fx=x+(horizontal?0:sign*(w/2+.02)),fz=z+(horizontal?sign*(d/2+.02):0);
            A(cube,fx,.23,fz,horizontal?w:.07,.43,horizontal?.07:d,darkMetal);
            for(let off=-length/2+1.2;off<length/2-.6;off+=5.4){
              const rx=fx+(horizontal?off:0),rz=fz+(horizontal?0:off);
              A(cube,rx,h/2,rz,horizontal?.25:.14,h+.12,horizontal?.14:.25,darkMetal);
              A(cube,rx+(horizontal?0:sign*.09),h-.3,rz+(horizontal?sign*.09:0),horizontal?.24:.05,.1,horizontal?.05:.24,lightColor,{glow:.95});
            }
          }
        }
      }
    }
    if(k==='B')for(let i=0;i<6;i++)A(foliage,x+(i-2.5)*w/6,top-.02,z,.42,.17,.53,[.68,.61,.42],{pat:7});
    if(k==='C')A(cube,x,top+.03,z,w+.07,.09,d+.07,forest?[.42,.31,.19]:[.33,.44,.46],{pat:4});
    shade(b);
  }
}
// sombra falsa projetada no chão
function shade(b){
  const [x,y,z,w,h,d]=b,surface=groundAt(x,z);
  if(y-h/2>=surface+.3)return;
  const top=y+h/2-surface,n=Math.min(6,Math.max(2,Math.ceil(top*.7)));
  for(let i=0;i<=n;i++){
    const t=i/n,px=x-top*1.05*t,pz=z-top*.565*t;
    WS.push([cube,chain(T(px,groundAt(px,pz)+.034-.003*i,pz),S(w,.002,d)),[0,0,0],{glow:1,a:.22}]);
  }
}
function buildField(A,rnd){
  A(cube,0,-.5,-32,260,1,260,curMap==='proc'?[.66,.6,.5]:[.42,.6,.28],{pat:5});
  if(curMap==='field')growBrush(A,fieldBrush);
  if(curMap==='proc')[-8,-26,-44,-62].forEach(z=>A(cube,0,.014,z,70,.012,.3,[.95,.8,.2]));
  A(cube,0,.007,-32,5,.014,92,[.6,.5,.36],{pat:5});
  if(curMap!=='proc')A(cube,-26,.006,-48,22,.012,16.5,[.76,.68,.48],{pat:5});
  if(curMap!=='proc')A(cube,-26,.012,-48,19,.012,14,[.2,.46,.62],{glow:.3});
  if(curMap!=='proc')for(let i=0;i<260;i++){const x=rnd()*80-40;if(Math.abs(x)<2.6)continue;
    A(cube,x,.12,-76+rnd()*88,.05,.25+.2*rnd(),.05,[.2+.12*rnd(),.45+.15*rnd(),.15],{},Ry(rnd()*3));}
  const fl=gameData.modelos.vegetacao.flores;
  if(curMap!=='proc')for(let i=0;i<90;i++){const x=rnd()*80-40,z=-76+rnd()*88;if(Math.abs(x)<3)continue;
    A(cube,x,.1,z,.03,.2,.03,[.2,.45,.15]);A(cube,x,.22,z,.1,.08,.1,fl[i%fl.length],{glow:.2});}
  // montanhas e colinas ao fundo
  for(let i=0;i<20;i++){const a=i/20*6.2832+rnd()*.2,r=98+rnd()*14,h=34+rnd()*28,w=h*(1.5+rnd()*.7),x=Math.cos(a)*r,z=-32+Math.sin(a)*r;
    A(cone,x,h/2-1,z,w,h,w,[.4+.06*rnd(),.47,.55]);A(cone,x,h*.83-1,z,w*.37,h*.34,w*.37,[.95,.97,1]);}
  for(let i=0;i<14;i++){const a=i/14*6.2832+rnd()*.3,r=70+rnd()*8,x=Math.cos(a)*r,z=-32+Math.sin(a)*r;
    A(ball,x,-1,z,16+rnd()*10,3.5+rnd()*3,16+rnd()*10,[.34+.04*rnd(),.55,.25]);}
  // floresta decorativa fora da área de jogo
  for(let i=0;i<80;i++){const a=rnd()*6.2832,r=56+rnd()*16,x=Math.cos(a)*r*.9,z=-32+Math.sin(a)*r;
    if(Math.abs(x)<44&&z>-80&&z<16)continue;plantTree(A,x,z,8+rnd()*5,'mixed',true);}
  solids.forEach(b=>{const[x,y,z,w,h,d,c,k]=b,P=b.slice(0,6);
    if(k==='T')plantTree(A,x,z,7.5+rnd()*3);
    else if(k==='R'){A(ball,x,h*.4,z,w*.55,h*.62,d*.55,c);A(ball,x+w*.2,h*.3,z-d*.15,w*.35,h*.45,d*.35,c.map(v=>v*1.12));}
    else if(k==='H'){
      A(cube,...P,c,{pat:6});
      const garden=gardenSite({x,z,w,d},solids,bnd);
      if(garden)growGarden(A,...garden);
      const hd=d/2+.45,sl=.45,L=hd/Math.cos(sl),ry=h+hd*Math.tan(sl)/2,rc=[.38,.17,.13];
      A(cube,x,ry,z-hd/2,w+.9,.2,L,rc,{},Rx(-sl));A(cube,x,ry,z+hd/2,w+.9,.2,L,rc,{},Rx(sl));
      A(cube,x,h+.4,z,w,.8,d*.5,c,{pat:6});
      A(cube,x-w*.28,h*.55,z+d/2+.02,1,.9,.04,[.25,.4,.5],{glow:.2});A(cube,x+w*.25,1,z+d/2+.02,1.1,2,.05,[.25,.15,.08]);
      A(cube,x+w*.3,h+1.5,z-d*.2,.6,1.4,.6,[.5,.46,.42]);}
    else if(k==='X'){A(cube,...P,c,{pat:4});A(cube,x,y+h/2+.04,z,w+.1,.08,d+.1,[.25,.17,.1]);}
    else{A(cube,...P,c,{pat:4});if(k==='L')A(cube,x,y+h/2+.05,z,w+.25,.1,d+.25,[.38,.38,.4]);}
    if(k!=='X')shade(b);});
}
function buildWorld(){
  WL=[];WS=[];let sd=curMap==='proc'?MAPS.proc.seed:7;const rnd=()=>(sd=sd*16807%2147483647)/2147483647;
  const A=(sh,x,y,z,w,h,d,c,o,r)=>WL.push([sh,chain(T(x,y,z),r||I(),S(w,h,d)),c,o||{}]);
  MAPS[curMap].zones.forEach(([x,z,hx,hz],i)=>{
    const color=i?[.9,.32,.19]:[.23,.67,.94];
    for(const a of [-1,1]){
      A(cube,x+a*hx,.037,z,.15,.012,hz*2,color,{glow:.75});
      A(cube,x,.037,z+a*hz,hx*2,.012,.15,color,{glow:.75});
    }
  });
  if(curMap==='lake')return buildLake(A,rnd);
  if(curMap==='city')return buildCity(A,rnd);
  if(curMap==='city')return buildCity(A,rnd);
  if(curMap==='lake'){
    A(cube,-52,.011,-64,36,.019,26,[.18,.39,.48],{pat:11,glow:.18});
    return buildLake(A,rnd);
  }
  if(curMap==='front'||curMap==='echo')return buildOperation(A,rnd);
  if(curMap==='field'||curMap==='proc')return buildField(A,rnd);
  const acc=[1,.69,.13],base=[.4,.39,.37],cap=[.52,.5,.47];
  A(cube,0,-.5,-14,38,1,50,[.6,.52,.38],{pat:5});
  [-1,1].forEach(k=>A(cube,k*11.75,.006,-14,10.5,.012,46,[.34,.5,.24],{pat:5}));
  A(cube,0,.006,-14,12,.012,46,[.62,.61,.58],{pat:2});
  [-6,6].forEach(x=>A(cube,x,.017,-14,.14,.008,46,[.9,.9,.85]));
  [10,20,30].forEach(d=>A(cube,0,.017,-d,12,.008,.14,[.95,.75,.15]));
  for(let z=-2;z>-34;z-=3)A(cube,0,.017,z,.12,.008,1.2,[.9,.9,.85]);
  for(let i=0;i<90;i++){const x=(rnd()<.5?-1:1)*(7+rnd()*9.5),z=-34+rnd()*41;A(cube,x,.1,z,.05,.2+.15*rnd(),.05,[.22+.12*rnd(),.42+.12*rnd(),.16],{},Ry(rnd()*3));}
  A(cube,0,.55,-35.47,36,1.1,.06,base);A(cube,0,.55,8.47,36,1.1,.06,base);
  [-1,1].forEach(k=>{A(cube,k*16.97,.55,-14,.06,1.1,46,base);A(cube,k*16.97,3.7,-14,.06,.22,46,acc,{glow:.3});A(cube,k*17.5,5.12,-14,1.6,.25,47,cap);});
  A(cube,0,3.7,8.47,36,.22,.06,acc,{glow:.3});A(cube,0,5.12,-36,37,.25,1.6,cap);A(cube,0,5.12,9,37,.25,1.6,cap);
  [-14,-7,7,14].forEach(x=>A(cube,x,2.5,-35.4,.5,5,.3,[.55,.55,.55],{pat:1}));
  [-10.5,0,10.5].forEach(x=>[2.2,1.75,1.3,.85,.4].forEach((r,k)=>A(cyl,x,2.6,-35.46+.012*k,r*2,.02,r*2,k%2?[.78,.18,.15]:[.92,.9,.85],{},Rx(1.5708))));
  for(let i=0;i<20;i++){const bk=i>=10,x=bk?-30+rnd()*60:(i%2?1:-1)*(21+rnd()*9),z=bk?-40-rnd()*14:-44+rnd()*50,H=8+rnd()*5;
    plantTree(A,x,z,H,'mixed',true);}
  solids.forEach(b=>{const[x,y,z,w,h,d,c,k]=b,P=b.slice(0,6);
    if(k==='W')A(cube,...P,c,{pat:1});
    else if(k==='O'){A(cyl,...P,c);[-.27,.27].forEach(o=>A(cyl,x,y+o,z,w*1.04,.05,d*1.04,[.12,.12,.13]));}
    else if(k==='P'){A(cyl,...P,c);const s=x<0?1:-1;A(cube,x+s*.6,6.85,z,1.2,.09,.14,c);A(cube,x+s*1.15,6.76,z,.55,.1,.3,[1,.95,.8],{glow:1});}
    else{A(cube,...P,c,{pat:k==='C'?6:k==='B'?7:k==='J'?1:4});
      if(k==='C'||k==='K')[-1,1].forEach(a=>[-1,1].forEach(e=>A(cube,x+a*(w/2-.04),y,z+e*(d/2-.04),.09,h+.02,.09,k==='C'?[.36,.24,.13]:[.12,.13,.14])));}
    if(k!=='P')shade(b);
  });
}
function dressPalms(A,stage){
  for(const [x,depth,height] of stage.palmeiras??[]){
    const z=stage.top-depth,y=groundAt(x,z);
    A(cyl,x,y+height/2,z,.27,height,.27,[.43,.31,.20],{pat:12});
    for(let i=0;i<7;i++){
      const angle=i*Math.PI*2/7;
      A(fernMesh,x+Math.sin(angle)*.62,y+height,z+Math.cos(angle)*.62,2.05,.53,2.95,
        i%2?[.41,.40,.19]:[.31,.36,.16],{pat:13},Ry(angle));
    }
  }
}
function buildCampaignSector(stage,index){
  let seed=221+index*763;
  const rnd=()=>(seed=seed*16807%2147483647)/2147483647;
  const A=(sh,x,y,z,w,h,d,c,o,r)=>WL.push([sh,chain(T(x,y,z),r||IDENTITY,S(w,h,d)),c,o||{}]);
  WL=[];WS=[];
  const desert=campaignProfile.deserto,snow=campaignProfile.neve,open=openCampaign(campaignProfile);
  const middle=stage.top-40,steel=[.25,.28,.27],ash=[.65,.57,.46],pine=[.23,.30,.20];
  if(open)dressPalms(A,stage);
  else if(index===0)growRiver(A);
  if(stage.watchtower)dressWatchtower(A,stage.watchtower);
  growBrush(A,stage.brush);
  for(const site of stage.gardens)growGarden(A,...site);
  if(!open)for(const sign of [-1,1]){
    for(let i=0;i<12;i++){
      const x=sign*(54+rnd()*29),z=stage.top-5-rnd()*70;
      A(foliage,x,groundAt(x,z)+.33,z,1.5,.45,1.2,index%2?ash:pine,{pat:8});
    }
  }
  if(!open&&index===3){
    for(const x of [-14,17]){
      for(const sign of [-1,1])A(cube,x+sign*1.1,railHeight+.077,middle,.12,.13,72,steel);
      for(let d=6;d<76;d+=2.1)A(cube,x,railHeight+.026,stage.top-d,3.2,.05,.34,wood,{pat:6});
    }
  }
  for(const b of stage.solids){
    const [x,y,z,w,h,d,c,kind]=b;
    if(kind==='watch'){A(cube,x,y,z,w,h,d,c,{pat:b[8]});continue;}
    if(kind==='bridge'){drawRiverBridge(A,b);continue;}
    if(kind==='bridgeRail')continue;
    if(kind==='T'){
      plantTree(A,x,z,4.6+rnd()*5.6,snow?'pine':'mixed',Math.abs(x)>44,snow);
      continue;
    }
    if(kind==='stairs'){
      A(cube,x,y,z,w,h,d,c,{pat:9});
      if(d<.6&&w>3&&h<3.8)A(cube,x,y+h/2+.012,z+d*.37,w*.98,.024,.08,[.86,.68,.32],{glow:.23});
      continue;
    }
    if(isStructure(b))continue;
    if(kind==='I'||kind==='Q'){
      A(cube,x,y,z,w,h,d,c,{pat:6});
      continue;
    }
    if(kind!=='B')A(kind==='C'||kind==='V'||open&&kind==='R'?modelMeshes.bevel:cube,x,y,z,w,h,d,c,{pat:kind==='R'&&!open?7:kind==='C'?6:kind==='V'?4:9});
    if(w>50||d>50)continue;
    const top=y+h/2,base=y-h/2;
    if(snow&&kind==='R')A(modelMeshes.bevel,x,top+.05,z,w*.93,.21,d*.91,[.80,.87,.92]);
    shade(b);
    if(kind==='B'){
      const alongX=w>d,length=Math.max(w,d),cross=Math.min(w,d);
      const rows=Math.max(2,Math.round(h/.35)),cols=Math.ceil(length/1.26);
      for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
        const step=length/cols,pos=-length/2+(col+.5)*step+(row%2?.072:-.033);
        const shade=.83+((row*7+col*11)%9)*.022;
        A(modelMeshes.bevel,x+(alongX?pos:0),base+(row+.5)*h/rows,z+(alongX?0:pos),
          alongX?step*1.035:cross*.96,h/rows*1.08,alongX?cross*.96:step*1.035,c.map(v=>v*shade),{pat:17});
      }
    }else if(kind==='C'){
      A(modelMeshes.bevel,x,top+.068,z,w+.07,.138,d+.06,c.map(v=>v*.80),{pat:16});
      for(const offset of [-.34,.34])A(modelMeshes.bevel,x+w*offset,y,z,.115,h*.94,d+.065,[.32,.30,.24],{pat:4});
    }else if(kind==='V'){
      A(modelMeshes.bevel,x,top+.11,z,w+.2,.22,d,steel,{pat:4});
      for(const sign of [-1,1]){
        A(cube,x+sign*(w/2+.03),base+h*.57,z,.06,h*.78,d*.32,[.30,.26,.21],{pat:4});
        for(const offset of [-1,1])A(cyl,x+sign*w*.44,railHeight+.34,z+d*.34*offset,.68,.26,.68,steel,{},Ry(0));
      }
    }else{
      if(open&&kind==='R')continue;
      A(cube,x,top+.06,z,w+.15,.18,d+.16,steel,{pat:9});
      if(h>3)for(const sign of [-1,1])A(cube,x,base+h*.65,z+sign*(d/2+.035),Math.min(w*.72,7),.19,.075,steel);
      if(kind==='R')for(let j=0;j<4;j++)A(modelMeshes.bevel,x-w*.4+j*w*.25,top+.21+rnd()*.28,z,w*.15,.46+rnd()*.51,d*.74,c,{pat:7},Ry((rnd()-.5)*.32));
    }
  }
  for(const {x,z,w,h,d,stairs,base} of stage.houses){
    const roof=[.56,.42,.28],trim=desert?[.48,.32,.19]:[.26,.20,.15];
    A(cube,x,base+.013,z,w,.025,d,[.51,.42,.31],{pat:6});
    if(desert){
      for(const sign of [-1,1]){
        A(cube,x+sign*(w/2-.15),base+h+.32,z,.26,.64,d,roof,{pat:9});
        A(cube,x,base+h+.32,z+sign*(d/2-.15),w,.64,.26,roof,{pat:9});
      }
    }
    for(const sign of [-1,1]){
      const face=z+sign*(d/2+.18);
      for(const edge of [-1,1])A(cube,x+edge*.94,base+1.12,face,.16,2.25,.15,trim,{pat:6});
      A(cube,x,base+2.24,face,2.03,.18,.18,trim,{pat:6});
      if(stairs)A(cube,x,base+stairs.upper+.98,face,1.88,.11,.33,trim,{pat:6});
    }
    A(cube,x+w*.25,base+2.43,z-d*.20,.17,.16,.21,[.91,.72,.39],{glow:.8});
  }
  const soilBias=open?1:[.08,.66,.52,.72,.23,.61][index];
  const meshes=[{mesh:terrainSectorMesh(stage),o:{pat:5,soil:soilBias}}];
  if(!open&&index===0)meshes.push({mesh:riverWaterMesh(),o:{pat:15}});
  return {solid:[...meshes,...batchWorld(WL)],shadow:batchWorld(WS),structures:buildStructures(stage),stage,top:stage.top,bottom:stage.bottom};
}
function stagePieces(stage){
  const damage=s?.campaign?.frontline?.structures;
  return damage?.size?stage.solids.flatMap(piece=>damage.get(piece)?.parts??[piece]):stage.solids;
}
function isStructure(piece){
  return piece[7]==='A'||piece[7]==='roof'||piece[7]==='masonry';
}
function buildStructures(stage){
  const parts=[];
  for(const [x,y,z,w,h,d,color,kind,tilt] of stagePieces(stage)){
    if(kind==='A'||kind==='masonry')parts.push([cube,chain(T(x,y,z),S(w,h,d)),color,{pat:7}]);
    if(kind!=='roof')continue;
    const roof=tilt?chain(T(x,y,z),Rx(tilt),S(w,.18,d/Math.cos(tilt))):chain(T(x,y,z),S(w,h,d));
    parts.push([cube,roof,color,{pat:6}]);
    if(campaignProfile.neve){
      parts.push([cube,chain(T(x,y+.105,z),Rx(tilt||0),S(w,.05,d/Math.cos(tilt||0))),[.83,.90,.94],{}]);
    }
  }
  return batchWorld(parts);
}
const bunkerFixtureMesh=style=>style?.shape==='cyl'?cyl:style?.shape==='foliage'?foliage:modelMeshes[style?.shape]||cube;
function buildBunkerWorld(){
  WL=[];WS=[];
  const {floor,roof,arenaFront,bottom,stairTop,stepDepth,stepCount}=bunkerLevel;
  const A=(x,y,z,w,h,d,color,options,rotation=IDENTITY)=>{
    WL.push([bunkerFixtureMesh(options),chain(T(x,y,z),rotation,S(w,h,d)),color,options||{}]);
  };
  const variant=campaignProfile.bunker;
  const steel=[.22,.27,.28],stripe=variant?.faixa??[.83,.55,.19];
  for(const [x,y,z,w,h,d,color,tag] of campaignBunkerSolids){
    if(tag==='fixture'||tag==='floor'&&z<bunkerLevel.hallTop)continue;
    A(x,y,z,w,h,d,variant&&z<arenaFront&&tag!=='cover'&&tag!=='floor'?variant.cor:color,{pat:tag==='step'||tag==='bulkhead'?4:tag==='floor'?2:9});
    if(tag==='doorhead'){
      const top=y-h/2,horizontal=w>d,opening=horizontal?w:d;
      A(x,top+.07,z,horizontal?w:.72,.15,horizontal?.72:d,steel,{pat:4});
      for(const side of [-1,1]){
        const edge=side*opening/2;
        A(x+(horizontal?edge:0),(floor+top)/2,z+(horizontal?0:edge),
          horizontal?.10:.71,top-floor,horizontal?.71:.10,steel,{pat:4});
      }
    }
    if(tag==='wall'&&y-h/2===floor&&z<bunkerLevel.hallTop){
      const tint=z<arenaFront?(variant?.faixa??(variant?[.71,.43,.18]:[.38,.32,.23])):z< -462?[.26,.41,.41]:[.34,.40,.35];
      const horizontal=w>=d;
      A(x,floor+.26,z,w+(horizontal?0:.032),.52,d+(horizontal?.032:0),steel,{pat:9});
      A(x,floor+1.34,z,w+(horizontal?0:.038),.16,d+(horizontal?.038:0),tint,{pat:4});
    }
  }
  for(const fixture of bunkerFixtures)A(...fixture);
  for(let i=0;i<stepCount;i++){
    const y=floor*(i+1)/stepCount,z=stairTop-(i+.5)*stepDepth;
    A(1,y+.009,z+.23,4.43,.018,.07,i%5===0?stripe:steel);
    if(i%4!==0)continue;
    for(const x of [-1.17,3.17]){
      A(x,y+.56,z,.09,1.12,.095,steel,{pat:4});
    }
  }
  const run=stepCount*stepDepth,railRotation=Rx(Math.atan2(floor,run));
  for(const x of [-1.17,3.17]){
    A(x,floor/2+1.04,stairTop-run/2,.13,.10,Math.hypot(run,floor),[.37,.40,.40],{pat:4},railRotation);
  }
  for(const {bounds:[left,right,back,front],color,ceiling,passage} of bunkerRooms){
    const w=right-left,d=front-back,x=(left+right)/2,z=(back+front)/2;
    A(x,floor-.5,z,w,1,d,color,{pat:2});
    if(passage){
      const horizontal=w>d&&w>8,pipeY=floor+ceiling-.29;
      A(horizontal?x:right-.30,pipeY,horizontal?front-.30:z,
        horizontal?w-.18:.13,.14,horizontal?.13:d-.18,[.47,.33,.21],{pat:4});
      A(horizontal?x:left+.34,floor+.018,horizontal?back+.34:z,
        horizontal?w-.20:.08,.028,horizontal?.08:d-.20,[.60,.51,.24]);
    }
  }
  for(const [x,w] of [[-22.5,5],[1,12],[24.5,5]]){
    for(const side of [-1,1])A(x+side*(w/2+.045),floor+2.55,arenaFront+.34,.24,5.1,.19,steel,{pat:4});
    A(x,floor+5.12,arenaFront+.34,w+.25,.24,.19,steel,{pat:4});
  }
  for(let z=arenaFront-5;z>bottom+2;z-=8){
    for(const x of [-23,1,25]){
      A(x,roof-.34,z,19,.62,.78,[.32,.35,.35],{pat:9});
    }
    for(const x of [-3.6,5.6])A(x,floor+.012,z,.13,.022,7,stripe);
  }
  for(const x of [-33.8,35.8]){
    A(x,floor+2.3,(arenaFront+bottom)/2,.13,.21,arenaFront-bottom,[.49,.27,.15],{pat:4});
  }
  if(campaignProfile.neve)for(const x of [-8,11]){
    for(const dx of [-1,0,1]){
      A(x+dx,floor+2,-509.2,.21,3.8,.15,[.65,.89,1],{shape:'cyl',glow:.58});
      A(x+dx,floor+3.92,-510.1,.17,.17,2.1,steel,{pat:4});
    }
  }
  for(const x of [-1.07,3.07])A(x,floor+1.5,bunkerLevel.hallTop-.7,.1,2.92,.13,stripe,{pat:4});
  return {solid:batchWorld(WL),shadow:[],top:bunkerLevel.top,bottom};
}
function batchWorld(parts){
  const groups=new Map();
  for(const part of parts){
    const [shape,,,o]=part;
    const key=[o.pat||0,o.fog??1,o.glow||0,o.a||1,o.soil||0].join('/');
    if(!groups.has(key))groups.set(key,{parts:[],size:0,o});
    const group=groups.get(key);group.parts.push(part);group.size+=shape.count*9;
  }
  return Array.from(groups.values(),({parts,size,o})=>{
    const vertices=new Float32Array(size);let at=0;
    for(const [{data},m,c] of parts){
      const ix=1/(m[0]**2+m[1]**2+m[2]**2),iy=1/(m[4]**2+m[5]**2+m[6]**2),iz=1/(m[8]**2+m[9]**2+m[10]**2);
      for(let j=0;j<data.length;j+=6){
        const x=data[j],y=data[j+1],z=data[j+2],nx=data[j+3]*ix,ny=data[j+4]*iy,nz=data[j+5]*iz;
        vertices[at++]=m[0]*x+m[4]*y+m[8]*z+m[12];
        vertices[at++]=m[1]*x+m[5]*y+m[9]*z+m[13];
        vertices[at++]=m[2]*x+m[6]*y+m[10]*z+m[14];
        vertices[at++]=m[0]*nx+m[4]*ny+m[8]*nz;
        vertices[at++]=m[1]*nx+m[5]*ny+m[9]*nz;
        vertices[at++]=m[2]*nx+m[6]*ny+m[10]*nz;
        vertices[at++]=c[0];vertices[at++]=c[1];vertices[at++]=c[2];
      }
    }
    return {mesh:makeMesh(vertices,true),o};
  });
}
function discardBatches(groups){
  for(const {mesh} of groups){
    gl.deleteBuffer(mesh.buffer);
    if(mesh.indexBuffer)gl.deleteBuffer(mesh.indexBuffer);
  }
}
function drawBunkerTargets(scene,effects){
  const revision=effects.hit.size+effects.moved.size;
  if(scene.propOwner!==effects||scene.propRevision!==revision){
    discardBatches(scene.props||[]);
    const parts=[];
    const add=(shape,x,y,z,w,h,d,color,style,rotation=IDENTITY)=>{
      parts.push([shape,chain(T(x,y,z),rotation,S(w,h,d)),color,style]);
    };
    for(const prop of bunkerTargets){
      if(effects.moved.has(prop))continue;
      if(!effects.hit.has(prop)){
        for(const part of prop.parts)add(bunkerFixtureMesh(part[7]),...part);
      }else if(prop.type==='lamp'){
        add(cube,...prop.parts[0].slice(0,6),[.074,.078,.072],{pat:4});
      }else if(bunkerElectronic(prop.type)){
        add(bunkerFixtureMesh(prop.parts[0][7]),...prop.parts[0].slice(0,6),[.12,.105,.095],{pat:4});
        const pieces=prop.type==='server'?[1,5,11]:[1];
        for(const index of pieces){
          const [x,y,z,w,h,d]=prop.parts[index];
          add(cube,x,y-.039,z,w,h,d,[.083,.105,.109],{pat:4},Ry((index%3-1)*.18));
        }
      }
    }
    for(const {x,z,size,angle} of effects.scorch){
      add(foliage,x,bunkerLevel.floor+.012,z,size,.013,size*.67,[.078,.069,.059],{pat:10},Ry(angle));
    }
    scene.props=batchWorld(parts);scene.propOwner=effects;scene.propRevision=revision;
  }
  for(const {mesh,o} of scene.props){material(o);drawMesh(mesh);}
}
function drawWorld(){
  if(!WL){
    if(worldBatches)for(const chunk of worldBatches){
      discardBatches(chunk.solid);discardBatches(chunk.shadow);discardBatches(chunk.props||[]);discardBatches(chunk.structures||[]);
    }
    if(s?.campaign?.bunkerEntered)worldBatches=[buildBunkerWorld()];
    else if(curMap==='campaign'){
      worldBatches=campaignStages.map(buildCampaignSector);
      for(const [bottom,top,stage] of [[terrainMinZ,campaignBounds[2],campaignStages.at(-1)],[campaignBounds[3],terrainMaxZ,campaignStages[0]]]){
        worldBatches.push({solid:[{mesh:terrainSectorMesh({top,bottom,ground:stage.ground}),o:{pat:5,soil:.9}}],shadow:[],top,bottom});
      }
    }
    else{buildWorld();worldBatches=[{solid:batchWorld(WL),shadow:batchWorld(WS),top:Infinity,bottom:-Infinity}];}
    WL.length=0;WS.length=0;
  }
  const visible=worldBatches.filter(chunk=>EYE[2]>chunk.bottom-100&&EYE[2]<chunk.top+100);
  gl.uniformMatrix4fv(U.uM,false,IDENTITY);
  const dirty=s?.campaign?.frontline?.damagedStages;
  for(const chunk of visible){
    if(chunk.stage&&dirty?.delete(chunk.stage)){
      discardBatches(chunk.structures);
      chunk.structures=buildStructures(chunk.stage);
    }
    for(const batch of [chunk.solid,chunk.structures??emptyCell])for(const {mesh,o} of batch){material(o);drawMesh(mesh);}
  }
  const effects=s?.campaign?.bunkerEffects;
  if(effects)drawBunkerTargets(worldBatches[0],effects);
  gl.enable(gl.BLEND);gl.depthMask(false);
  for(const chunk of visible)for(const {mesh,o} of chunk.shadow){material(o);drawMesh(mesh);}
  gl.depthMask(true);gl.disable(gl.BLEND);
}

/* ---------- boneco ---------- */
const headR=()=>.16*s.r, headY=()=>1.58+headR();
const uniformFabric={pat:19},weaponMetal={pat:20,fog:0},weaponFabric={pat:19,fog:0};
const facing=t=>t.dead?t.face:t.yaw==null?Math.atan2(EYE[0]-t.x,EYE[2]-t.z):t.yaw;
const vs=(a,b)=>a.map((v,i)=>v-b[i]),va=(a,b)=>a.map((v,i)=>v+b[i]),vk=(a,k)=>a.map(v=>v*k),
  vx=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]],vn=a=>vk(a,1/(Math.hypot(...a)||1));
function bone(base,p,q,w,col,o){const y=vs(q,p),L=Math.hypot(...y)||.01,u=vk(y,1/L);let x=vx(u,[0,0,1]);if(Math.hypot(...x)<.2)x=vx(u,[1,0,0]);x=vn(x);
  const z=vx(x,u),m=va(p,vk(y,.5));
  put(o===uniformFabric?modelMeshes.limb:cube,mul(base,new Float32Array([...vk(x,w),0,...y,0,...vk(z,w),0,...m,1])),col,o);}
function arm(base,sh,H,pole,col,hand){const L=.34,D=vs(H,sh),d=Math.min(Math.hypot(...D),2*L-.01),u=vn(D),a=d/2,h=Math.sqrt(L*L-a*a);
  const pv=vn(vs(pole,vk(u,dot(pole,u)))),E=va(va(sh,vk(u,a)),vk(pv,h)),Hh=va(sh,vk(u,d));
  bone(base,sh,E,.13,col,uniformFabric);bone(base,E,Hh,.12,col,uniformFabric);
  put(modelMeshes.bevel,chain(base,T(...Hh),Rx(-.2),S(.102,.122,.13)),hand,uniformFabric);}
const NPC=gameData.partidas.soldados;
const GL=gameData.partidas.canoDosSoldados;
const precisionBoss=t=>t.bossProfile?.estilo==='precisao';
const commandBoss=t=>t.bossProfile?.estilo==='comando';
const muzzle=t=>{
  const precision=precisionBoss(t),command=commandBoss(t),a=facing(t),size=t.size||1;
  const side=t.boss&&!precision&&!command?(t.shotSide||1)*.43:0,length=precision?1.17:command?.93:GL[t.type];
  return [t.x+(Math.sin(a)*length+Math.cos(a)*side)*size,1.31*size+t.dy,t.z+(Math.cos(a)*length-Math.sin(a)*side)*size];
};
function drawBot(t){
  const fall=t.dead?Math.min(1,t.dead/.3):0,ty=t.type;
  const gait=t.dead?0:t.gait||0,step=t.step||0;
  const cheering=t.celebration!=null,beat=cheering?t.celebration*4.8+t.step:0;
  const bounce=cheering&&!t.claps?Math.max(0,Math.sin(beat))**2*.15:0;
  const size=t.size||1,base=chain(T(t.x,t.dy+bounce,t.z),Ry(facing(t)),Rx(-fall*fall*1.5),S(size,size,size));
  const tn=c=>t.hurt>0?[Math.min(1,c[0]+.5),c[1]*.45,c[2]*.45]:c;
  const torso=chain(base,T(0,Math.sin(step*2)*gait*.027,0),Rx(gait*.095));
  const part=(x,y,z,w,h,d,c,o,mesh=modelMeshes.bevel,rotation=IDENTITY)=>put(mesh,chain(torso,T(x,y,z),rotation,S(w,h,d)),tn(c),o);
  const precision=precisionBoss(t);
  const command=commandBoss(t);
  const cloth=t.col,dark=[.084,.094,.086],vest=precision?[.62,.71,.76]:t.boss?[.32,.35,.29]:[.23,.26,.21],skin=t.skin||[.78,.59,.44],leather=[.32,.26,.17];
  for(const side of [-1,1]){
    const x=side*.135,phase=step+(side>0?Math.PI:0);
    const reach=Math.sin(phase)*gait*.41,lift=Math.max(0,Math.cos(phase))*gait*.18;
    const hip=[x,.92,0],knee=[x,.49+lift*.45,reach*.47+.07+lift*.4],heel=[x,.11+lift,reach];
    bone(base,hip,knee,.19,tn(cloth),uniformFabric);bone(base,knee,heel,.162,tn(cloth),uniformFabric);
    put(modelMeshes.bevel,chain(base,T(x,knee[1],knee[2]+.064),Rx(-.12),S(.147,.18,.084)),tn(vest),uniformFabric);
    put(modelMeshes.bevel,chain(base,T(x,.10+lift,reach+.064),Rx(lift*.68),S(.175,.17,.30)),tn(dark),uniformFabric);
    put(modelMeshes.bevel,chain(base,T(x,.041+lift,reach+.076),S(.18,.052,.318)),tn([.064,.067,.055]));
  }
  part(0,.94,0,.46,.12,.27,dark);
  part(0,1.24,0,.54,.58,.33,cloth,uniformFabric,modelMeshes.torso);
  part(0,1.27,.065,.484,.43,.31,vest,uniformFabric,modelMeshes.torso);
  part(0,1.42,.03,.29,.13,.26,cloth,uniformFabric,modelMeshes.limb);
  part(0,.952,.167,.135,.062,.043,[.40,.43,.38],{pat:20});
  if(precision){
    for(const side of [-1,1])part(side*.31,1.43,.015,.22,.23,.34,[.59,.66,.71],{pat:9});
    part(0,1.30,.22,.48,.36,.11,[.48,.55,.62],{pat:9});
    part(0,1.33,.46,.112,.186,.64,dark,{pat:20});
    part(0,1.32,.86,.079,.61,.079,[.20,.31,.35],{pat:20},modelMeshes.tube,Rx(Math.PI/2));
    part(0,1.50,.52,.115,.26,.115,dark,{pat:20},modelMeshes.tube,Rx(Math.PI/2));
    part(0,1.50,.67,.104,.10,.034,t.aim>0?[1,.37,.25]:[.36,.75,.92],{glow:t.aim>0?1:.45});
    if(t.flash>0)part(0,1.32,1.21,.19,.20,.30,[.82,.94,1],{glow:1});
  }else if(command){
    part(0,1.29,.32,.19,.24,.42,[.27,.30,.23],{pat:9});
    part(0,1.3,.58,.12,.15,.40,dark,{pat:20});
    part(0,1.31,.79,.069,.31,.069,[.24,.28,.22],{pat:20},modelMeshes.tube,Rx(Math.PI/2));
    for(const side of [-1,1])part(side*.225,1.46,.10,.12,.058,.16,[.65,.48,.23],{pat:20});
    if(t.flash>0)part(0,1.31,1.0,.22,.16,.17,[1,.71,.34],{glow:1});
  }else if(t.boss){
    const armor=[.36,.38,.34],edge=[.62,.47,.25];
    part(0,1.30,.165,.43,.33,.12,armor,{pat:9});
    part(0,1.40,.23,.19,.1,.02,edge);
    for(const sign of [-1,1]){
      const x=sign*.43;
      part(sign*.275,1.45,.02,.19,.19,.34,armor,{pat:9});
      part(x,1.22,.33,.20,.192,.54,dark,{pat:20});
      part(x,1.22,.72,.128,.36,.128,armor,{pat:20},modelMeshes.tube,Rx(Math.PI/2));
      part(x,1.12,.31,.21,.14,.25,edge,{pat:4});
      for(const offset of [-.028,.028])part(x+offset,1.24,.94,.028,.035,.29,dark);
      if(t.flash>0&&sign===t.shotSide)part(x,1.26,1.11,.21,.19,.25,[1,.70,.25],{glow:1});
    }
  }
  part(0,1.21,-.214,.35,.43,.22,leather,uniformFabric);
  part(0,1.35,-.32,.25,.12,.095,vest,uniformFabric);
  for(const side of [-1,1]){
    part(side*.145,1.34,.182,.052,.32,.031,leather,uniformFabric);
    part(side*.106,1.13,.206,.115,.138,.124,vest,uniformFabric);
    part(side*.106,1.179,.269,.121,.038,.033,leather,uniformFabric);
    part(side*.269,1.438,.016,.123,.14,.24,vest,uniformFabric,modelMeshes.limb);
  }
  part(0,1.53,0,.156,.13,.15,skin,undefined,modelMeshes.limb);
  // arma na mão, apontada para o jogador
  const gp=ty==='knife'?[[0,1.3,.52,.025,.07,.42,[.82,.84,.88]],[0,1.3,.28,.045,.055,.14,[.1,.07,.05]],[0,1.3,.34,.09,.03,.03,[.4,.4,.42]]]:ty==='sniper'?[[0,1.3,.38,.06,.08,.8,[.12,.13,.12]],[0,1.32,1,.03,.03,.7,[.05,.05,.06]],[0,1.38,.42,.05,.05,.3,[.05,.05,.06]],[0,1.27,.1,.07,.12,.22,[.15,.17,.12]]]
    :ty==='shotgun'?[[0,1.3,.42,.08,.09,.62,[.25,.17,.1]],[0,1.33,.85,.045,.045,.45,[.1,.1,.11]],[0,1.26,.72,.07,.06,.22,[.35,.22,.1]],[0,1.27,.1,.07,.12,.16,[.3,.18,.08]]]
    :[[0,1.3,.4,.07,.1,.64,[.1,.1,.11]],[0,1.32,.82,.035,.035,.22,[.06,.06,.07]],[0,1.2,.36,.05,.14,.08,[.08,.08,.09]],[0,1.27,.1,.06,.12,.2,[.1,.1,.11]],[0,1.37,.5,.02,.04,.02,[.05,.05,.06]]];
  if(!t.boss&&!cheering&&!t.surrender)gp.forEach((a,i)=>{
    const [x,y,z,w,h,d,c]=a;
    if(i===1&&ty!=='knife')part(x,y,z,w,d,w,c,{pat:20},modelMeshes.tube,Rx(Math.PI/2));
    else part(x,y,z,w,h,d,c,{pat:20});
  });
  const hands=precision||command?[[-.079,1.28,.58],[.082,1.28,.29]]:t.boss?[[-.42,1.19,.22],[.42,1.19,.22]]:ty==='knife'?[[-.04,1.3,.34],[.09,1.28,.3]]:[[-.08,1.3,ty==='rifle'?.55:.62],[.09,1.28,.2]];
  [-1,1].forEach((k,i)=>{
    const sh=[k*.3,1.47,0];
    const H=cheering?(t.claps?[k*(.05+.28*Math.sin(t.celebration*Math.PI*2.4)**2),1.51,.34]:
      [k*(.45+.15*Math.sin(beat+i*1.3)),1.79+.25*Math.sin(beat+i*.95),.16]):
      t.surrender?[k*.45,1.72,.36]:hands[i];
    arm(torso,sh,H,[k,-.8,.35],tn(cloth),tn(cheering||t.surrender?skin:dark));
  });
  part(-.326,1.38,.032,.045,.11,.145,t.team==='a'?[.32,.62,.86]:[.72,.32,.21]);
  if(t.flash>0&&!t.dead&&!t.boss)part(0,1.32,GL[ty],.18,.18,.14,[1,.85,.3],{glow:1});
  const R=headR(),y=headY();
  part(0,y,0,R*2.0,R*2.22,R*1.95,skin,undefined,modelMeshes.head);
  const helmet=t.boss?(t.bossProfile?.capacete??[.37,.14,.102]):cloth.map(v=>v*.82);
  part(0,y+R*.76,-R*.09,R*2.26,R*1.13,R*2.26,helmet,uniformFabric,modelMeshes.helmet);
  part(0,y+R*.285,R*.022,R*2.32,R*.122,R*2.31,vest,{pat:20},modelMeshes.limb);
  for(const side of [-1,1]){
    part(side*R*.47,y+R*.10,R*.856,R*.40,R*.143,R*.20,[.28,.215,.16]);
    part(side*R*.43,y+R*.10,R*.97,R*.257,R*.083,R*.08,[.58,.57,.49]);
    part(side*R*.43,y+R*.102,R*1.014,R*.102,R*.091,R*.057,[.082,.101,.094]);
    part(side*R*.88,y-R*.14,R*.051,R*.18,R*.43,R*.24,skin,undefined,modelMeshes.limb);
    part(side*R*.89,y-R*.29,R*.087,R*.10,R*.55,R*.134,dark,uniformFabric,modelMeshes.limb,Rx(side*.11));
  }
  part(0,y-R*.105,R*.945,R*.255,R*.327,R*.282,skin,undefined,modelMeshes.limb,Rx(-.22));
  if(cheering){
    part(0,y-R*.43,R*.93,R*.67,R*.2,R*.08,[.23,.13,.10]);
    part(0,y-R*.38,R*.974,R*.52,R*.063,R*.027,[.86,.78,.68]);
  }else part(0,y-R*.499,R*.82,R*.44,R*.073,R*.15,[.36,.22,.16]);
  if(t.boss){
    const firing=t.flash>0||t.burst>0,rage=t.hp<t.maxHp*.5;
    part(0,y+R*.42,R*.68,R*1.85,R*.36,R*.55,precision?[.65,.76,.82]:t.bossProfile?.estilo==='assalto'?[.39,.29,.12]:[.44,.10,.08]);
    if(precision){
      part(0,y+R*.12,R*1.01,R*1.77,R*.38,.051,[.18,.48,.69],{glow:.34});
      part(0,y-R*.35,R*.89,R*1.72,R*.64,.095,[.54,.65,.71],uniformFabric);
    }else if(command){
      part(0,y+R*.36,R*.76,R*1.8,R*.115,.076,[.12,.15,.10]);
      part(0,y+R*.52,R*.91,R*.28,R*.29,.043,[.67,.48,.23]);
    }else if(t.bossProfile?.estilo==='assalto'){
      part(0,y+R*.105,R*1.02,R*1.64,R*.33,.057,[.09,.14,.15],{pat:20});
      part(0,y-R*.36,R*.92,R*1.53,R*.72,.072,[.25,.29,.27],{pat:20});
    }else{
      part(0,y-R*.24,R*1.007,R*.52,R*.22,.026,[.12,.08,.05]);
      part(0,y-R*.51,R*.95,R*(firing?.75:.44),R*(firing?.33:.12),.032,[.12,.067,.055]);
      if(firing)part(0,y-R*.43,R*.98,R*.59,.031,.014,[.83,.73,.55]);
    }
    for(const sign of [-1,1]){
      put(cube,chain(torso,T(sign*R*.34,y+R*.15,R*.95),Ry(sign*(firing?.22:.08)),S(R*.56,R*.16,.028)),rage?[.54,.17,.10]:[.17,.11,.08]);
    }
  }
}
function drawShadow(t){
  const size=t.size||1;
  gl.enable(gl.BLEND);
  put(foliage,chain(T(t.x,groundAt(t.x,t.z)+.037,t.z),Ry(facing(t)),S(1.01*size,.009,.75*size)),[0,0,0],{glow:1,a:.23});
  gl.disable(gl.BLEND);
}

/* ---------- arma ---------- */
function weaponParts(base){
  return (x,y,z,w,h,d,color,style)=>put(modelMeshes.bevel,chain(base,T(x,y,z),S(w,h,d)),color,style?{fog:0,...style}:weaponMetal);
}
function weaponTube(base,x,y,z,width,length,color,style=weaponMetal){
  put(modelMeshes.tube,chain(base,T(x,y,z),Rx(Math.PI/2),S(width,length,width)),color,style);
}
function weaponLens(base,x,y,z,width,color){
  put(cyl,chain(base,T(x,y,z),Rx(Math.PI/2),S(width,.007,width)),color,{fog:0,glow:.12});
}
function drawSniper(){
  const k=gun.kick,bob=Math.sin(gun.bob)*.008*gun.moving;
  const base=chain(T(Math.min(.22,.21*W/H/1.6)+bob*.6,-.21+Math.abs(bob)+k*.02,-.62+k*.12),Rx(k*.2));
  const p=weaponParts(base);
  const body=[.24,.3,.2],black=[.07,.07,.08],steel=[.3,.31,.34],glove=[.14,.13,.11],brass=[.78,.6,.22];
  p(0,-.015,.02,.065,.085,.42,body);p(0,-.04,.3,.055,.12,.2,body);
  weaponTube(base,0,.012,-.45,.026,.56,steel);weaponTube(base,0,.012,-.78,.050,.13,black);
  weaponTube(base,0,.1,-.02,.061,.29,black);
  weaponTube(base,0,.1,-.19,.091,.14,black);weaponTube(base,0,.1,.145,.081,.13,steel);
  for(const z of [-.094,.05]){weaponTube(base,0,.1,z,.067,.022,black);p(0,.061,z,.052,.031,.031,steel);}
  weaponLens(base,0,.1,.211,.054,[.18,.35,.40]);weaponLens(base,0,.1,-.255,.058,[.20,.42,.47]);
  p(.038,.107,-.01,.027,.041,.039,steel);p(0,.144,-.01,.033,.026,.042,steel);p(0,.06,.34,.05,.03,.14,[.2,.12,.07]);
  [-1,1].forEach(k=>put(cube,chain(base,T(k*.03,-.07,-.55),Rx(.2),S(.01,.12,.01)),steel,{fog:0}));p(0,-.025,.3,.058,.012,.2,brass);
  p(0,-.07,.0,.05,.06,.12,black);p(0,.061,.0,.03,.015,.3,steel);p(0,.0,.4,.056,.12,.02,black);
  p(0,.062,-.08,.022,.04,.025,steel);p(0,.062,.07,.022,.04,.025,steel);
  const open=gun.cool>.25&&gun.cool<.95?Math.sin((gun.cool-.25)/.7*Math.PI):0;
  p(.052,.015,.1+open*.09,.05,.018,.018,steel);p(.08,.008,.1+open*.09,.028,.028,.028,black);
  p(0,-.1,-.02,.045,.1,.08,black);
  put(cube,chain(base,T(0,-.11,.17),Rx(-.32),S(.05,.13,.06)),black,{fog:0});
  p(.012,-.105,.18,.085,.075,.09,glove,weaponFabric);p(.04,-.15,.29,.1,.1,.2,[.22,.29,.2],weaponFabric);
  p(-.03,-.075,-.2,.09,.055,.1,glove,weaponFabric);
  if(gun.flash>0){
    p(0,.012,-.83,.18,.035,.03,[1,.75,.2],{glow:1});p(0,.012,-.83,.035,.18,.03,[1,.75,.2],{glow:1});
    p(0,.012,-.85,.07,.07,.1,[1,.95,.7],{glow:1});
  }
}
function drawShotgun(){
  const k=gun.kick,bob=Math.sin(clock*1.7)*.003+Math.abs(Math.sin(gun.bob))*.012*gun.moving;
  const base=chain(T(Math.min(.23,.22*W/H/1.6),-.22+bob+k*.02,-.6+k*.1),Rx(k*.22));
  const p=weaponParts(base);
  const steel=[.2,.21,.23],black=[.07,.07,.08],glove=[.14,.13,.11],wd=[.36,.22,.1],brass=[.78,.6,.22];
  const pump=gun.cool>.15&&gun.cool<.75?Math.sin((gun.cool-.15)/.6*Math.PI)*.1:0;
  p(0,0,.02,.075,.095,.3,steel);
  weaponTube(base,0,.022,-.34,.039,.56,steel);
  weaponTube(base,0,-.015,-.299,.032,.45,black);
  p(0,.045,-.6,.01,.02,.01,[.9,.7,.2]);
  for(let i=0;i<5;i++)p(0,.052,-.2-i*.07,.032,.01,.02,black);
  for(let i=0;i<3;i++)p(.043,.03,.0+i*.045,.012,.012,.034,[.8,.15,.1]);
  weaponTube(base,0,.022,-.62,.046,.036,black);p(0,-.010,-.55,.046,.036,.025,steel);p(.0395,0,.02,.004,.05,.14,brass);
  for(let i=0;i<5;i++)p(0,-.027,-.38+pump+i*.038,.082,.066,.008,[.25,.16,.091],{pat:16});
  p(0,-.02,.4,.062,.1,.02,black);p(-.0395,0,.02,.004,.05,.14,brass);
  p(0,-.03,-.3+pump,.075,.065,.17,wd,{pat:16});
  p(-.02,-.07,-.28+pump,.09,.055,.11,glove,weaponFabric);
  p(0,-.02,.27,.06,.1,.24,wd,{pat:16});
  put(cube,chain(base,T(0,-.1,.12),Rx(-.3),S(.05,.13,.06)),wd,{fog:0,pat:16});
  p(.012,-.095,.14,.085,.075,.09,glove,weaponFabric);p(.04,-.14,.25,.1,.1,.2,[.22,.29,.2],weaponFabric);
  if(gun.flash>0){
    p(0,.022,-.66,.2,.04,.03,[1,.75,.2],{glow:1});p(0,.022,-.66,.04,.2,.03,[1,.75,.2],{glow:1});
    p(0,.022,-.7,.1,.1,.12,[1,.95,.7],{glow:1});
  }
}
function drawKnife(){
  const k=gun.kick,base=chain(T(.2,-.22+Math.abs(Math.sin(gun.bob))*.01*gun.moving,-.5-k*.25),Rx(-.3+k*.6),Ry(-.15));
  const p=weaponParts(base);
  const bl=[.82,.85,.9],brass=[.78,.6,.22];
  put(modelMeshes.blade,chain(base,T(0,.016,-.235),Rx(Math.PI/2),S(.024,.39,.073)),bl,weaponMetal);
  p(0,0,-.03,.07,.025,.02,brass);p(0,0,.06,.03,.035,.16,[.12,.08,.05]);p(0,0,.15,.04,.04,.02,brass);p(0,.008,-.2,.016,.012,.26,[.65,.68,.74]);for(let i=0;i<4;i++)p(0,.034,-.1-i*.05,.014,.01,.02,[.4,.42,.46]);[.0,.05,.1].forEach(z=>p(0,0,z,.034,.038,.008,brass));
  p(0,-.01,.07,.065,.065,.11,[.14,.13,.11],weaponFabric);p(.02,-.1,.22,.1,.1,.24,[.22,.29,.2],weaponFabric);
}
const GD=gameData.armas.modelosGenericos;
function drawGeneric(k){
  const kk=gun.kick,bob=Math.abs(Math.sin(gun.bob))*.012*gun.moving,base=chain(T(Math.min(.22,.21*W/H/1.6),-.2+bob+kk*.015,-.5+kk*.08),Rx(kk*.2));
  const p=weaponParts(base);
  const bl=[.07,.07,.08],gv=[.14,.13,.11],gd=[.78,.6,.22];let fz;
  if(k==='bazooka'){
    weaponTube(base,0,.04,-.15,.135,1,[.28,.33,.22]);
    put(cone,chain(base,T(0,.04,.45),Rx(1.5708),S(.17,.2,.17)),bl,{fog:0});
    p(0,.04,-.62,.16,.16,.04,gd);p(0,.04,.1,.15,.15,.03,gd);p(0,.13,-.2,.03,.05,.1,bl);p(0,-.05,-.05,.05,.12,.06,bl);
    p(.012,-.1,-.05,.085,.075,.09,gv,weaponFabric);p(-.03,-.075,-.35,.09,.055,.1,gv,weaponFabric);fz=-.68;
  }else{
    const [L,Hh,B,col,t]=GD[k];
    p(0,0,0,.067,Hh,L,col);weaponTube(base,0,Hh*.12,-L/2-B/2,.032,B,bl);
    p(0,-Hh*.36,.055,.059,.034,L*.82,[.17,.18,.18]);
    p(0,Hh/2+.014,-L/2+.03,.013,.019,.017,bl);p(0,Hh/2+.014,L/2-.03,.025,.016,.017,bl);
    put(modelMeshes.bevel,chain(base,T(0,-Hh-.02,L/2-.04),Rx(-.32),S(.056,.132,.073)),bl,weaponMetal);
    if(k==='revolver')weaponTube(base,0,0,-L/2+.013,.075,.074,[.41,.43,.43]);
    else put(modelMeshes.magazine,chain(base,T(0,-Hh-.049,t?-.02:L/2-.10),S(.049,.115,.062)),bl,weaponMetal);
    if(t===2){p(0,-.11,0,.1,.09,.14,[.2,.25,.15]);[-1,1].forEach(q=>p(q*.03,-.06,-L/2-B*.6,.01,.1,.01,bl));}
    if(t===3)p(0,Hh/2+.04,-.03,.04,.04,.22,bl);
    if(t>=1)p(0,-.01,L/2+.1,.05,.08,.18,col);
    p(0,-Hh/2-.02,L/2-.1,.012,.04,.012,bl);p(0,-Hh/2-.045,L/2-.1,.034,.014,.073,bl);
    for(let i=0;i<5;i++)for(const side of [-1,1])p(side*.033,0,L/2-.035-i*.014,.006,Hh*.68,.006,bl);
    p(.012,-.095,L/2,.085,.075,.09,gv,weaponFabric);p(-.025,-.06,-L/2+.02,.09,.055,.09,gv,weaponFabric);fz=-L/2-B;
  }
  if(gun.flash>0){p(0,.012,fz-.01,.12,.025,.025,[1,.75,.2],{glow:1});p(0,.012,fz-.01,.025,.12,.025,[1,.75,.2],{glow:1});p(0,.012,fz-.02,.06,.06,.07,[1,.95,.7],{glow:1});}
}
function drawGun(){
  if(s&&bs()==='sniper'&&gun.scope&&gun.z>gun.zoom*.8)return;
  gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.uniformMatrix4fv(U.uVP,false,persp(1.0,W/H,.01,10));
  if(!s||bs()==='sniper')return drawSniper();
  if(bs()==='shotgun')return drawShotgun();
  if(s.arm==='knife')return drawKnife();
  if(bs()!=='rifle')return drawGeneric(bs());
  const k=gun.kick,bob=Math.sin(clock*1.7)*.003+Math.abs(Math.sin(gun.bob))*.012*gun.moving;
  const base=chain(T(Math.min(.23,.22*W/H/1.6),-.22+bob+k*.012,-.6+k*.07),Rx(k*.16));
  const p=weaponParts(base);
  const steel=[.17,.18,.2],black=[.08,.08,.09],glove=[.14,.13,.11],brass=[.78,.6,.22];
  const woodStock=s.arm==='ak47'?[.43,.254,.114]:[.15,.181,.16];
  p(0,0,0,.074,.089,.35,steel);p(0,.052,-.02,.052,.023,.31,black);
  weaponTube(base,0,.012,-.318,.029,.23,steel);p(0,-.007,-.214,.067,.064,.19,woodStock,{pat:16});
  p(0,.034,-.205,.055,.029,.18,woodStock,{pat:16});
  p(0,.076,-.13,.012,.032,.014,black);
  for(let i=0;i<6;i++)p(0,.072,-.1-i*.035,.02,.012,.012,steel);
  weaponTube(base,0,.100,-.052,.056,.092,black);
  weaponLens(base,0,.1,-.092,.032,[.35,.18,.123]);p(0,-.05,-.23,.035,.078,.047,black);
  weaponTube(base,0,.012,-.43,.042,.063,black);p(.039,.017,-.05,.007,.020,.17,[.32,.34,.33]);
  p(.037,0,.06,.004,.025,.05,black);p(0,.058,.1,.03,.015,.04,steel);p(0,.075,-.38,.012,.035,.012,black);p(0,-.015,.36,.06,.09,.02,[.1,.1,.1]);p(0,.0,-.31,.05,.05,.02,steel);p(-.019,.076,.09,.012,.026,.016,black);p(.019,.076,.09,.012,.026,.016,black);
  put(modelMeshes.magazine,chain(base,T(0,-.115,-.026),Rx(.24),S(.058,.173,.091)),black,weaponMetal);
  put(modelMeshes.bevel,chain(base,T(0,-.1,.13),Rx(-.32),S(.051,.132,.068)),black,weaponMetal);
  p(0,-.022,.253,.062,.097,.19,woodStock,{pat:16});
  p(.012,-.095,.14,.085,.075,.09,glove,weaponFabric);p(.04,-.14,.25,.1,.1,.2,[.22,.29,.2],weaponFabric);
  p(-.025,-.06,-.21,.09,.055,.09,glove,weaponFabric);
  if(gun.flash>0){
    p(0,.012,-.43,.11,.025,.025,[1,.75,.2],{glow:1});p(0,.012,-.43,.025,.11,.025,[1,.75,.2],{glow:1});
    p(0,.012,-.44,.05,.05,.07,[1,.95,.7],{glow:1});
  }
}

/* ---------- som ---------- */
let ac=null;
let soundscape=null;
const harmony=gameData.audio.harmonia;
const melody=gameData.audio.melodia;
const environments=gameData.audio.ambientes;
function createSoundscape(){
  const music=ac.createGain(),ambient=ac.createGain(),wind=ac.createGain(),river=ac.createGain();
  music.gain.value=ambient.gain.value=wind.gain.value=river.gain.value=0;
  music.connect(ac.destination);ambient.connect(ac.destination);wind.connect(ambient);river.connect(ambient);
  const buffer=ac.createBuffer(1,ac.sampleRate*3,ac.sampleRate),data=buffer.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=rand(-1,1);
  const breeze=ac.createBufferSource(),filter=ac.createBiquadFilter();
  breeze.buffer=buffer;breeze.loop=true;filter.type='lowpass';filter.frequency.value=410;
  const water=ac.createBiquadFilter();
  water.type='bandpass';water.frequency.value=880;water.Q.value=.65;
  breeze.connect(water);water.connect(river);
  breeze.connect(filter);filter.connect(wind);breeze.start();
  return {music,ambient,wind,river,riverVolume:0,filter,buffer,beat:0,event:0,bar:0,sector:-1};
}
function syncSoundscape(){
  try{
    const active=!!s&&!s.paused&&!s.pick;
    const music=active&&$('music').checked,ambient=active&&$('ambience').checked;
    if(active&&(music||ambient||$('sound').checked)){
      ac=ac||new AudioContext();
      if(ac.state==='suspended')ac.resume().catch(()=>{});
    }
    if(!ac)return;
    if((music||ambient)&&!soundscape)soundscape=createSoundscape();
    if(!soundscape)return;
    const now=ac.currentTime;
    soundscape.music.gain.setTargetAtTime(music?.57:0,now,.19);
    soundscape.ambient.gain.setTargetAtTime(ambient?.74:0,now,.19);
  }catch(e){}
}
function scoreTone(hz,time,length,volume,output,type='triangle',attack=.25){
  const tone=ac.createOscillator(),volumeNode=ac.createGain();
  tone.type=type;tone.frequency.value=hz;
  volumeNode.gain.setValueAtTime(0,time);
  volumeNode.gain.linearRampToValueAtTime(volume,time+attack);
  volumeNode.gain.exponentialRampToValueAtTime(.0001,time+length);
  tone.connect(volumeNode);volumeNode.connect(output);
  tone.start(time);tone.stop(time+length+.01);
}
const noteHz=n=>440*2**((n-69)/12);
function victoryMusic(victory,now,mix){
  if(!$('music').checked||now<(victory.nextMusic??0))return;
  const first=victory.nextMusic==null,when=now+.06;
  const {abertura,repeticao,acordes}=gameData.audio.vitoria;
  const phrase=first?abertura:repeticao;
  phrase.forEach((note,i)=>scoreTone(noteHz(note),when+i*.29,i===6?1.8:.69,first?.057:.025,mix.music,'triangle',.045));
  for(const [i,chord] of acordes){
    for(const note of chord)scoreTone(noteHz(note),when+i*.29,2.6,first?.041:.025,mix.music,'sine',.16);
  }
  victory.nextMusic=now+(first?6:10);
}
function victoryClap(distance){
  if(!soundscape||ac.state!=='running'||!$('ambience').checked||distance>=11)return;
  const time=ac.currentTime,noise=ac.createBufferSource(),filter=ac.createBiquadFilter(),gain=ac.createGain();
  noise.buffer=soundscape.buffer;filter.type='bandpass';filter.frequency.value=1100;filter.Q.value=.6;
  gain.gain.setValueAtTime(.30*(1-distance/11),time);
  gain.gain.exponentialRampToValueAtTime(.0001,time+.08);
  noise.connect(filter);filter.connect(gain);gain.connect(soundscape.ambient);
  noise.start(time);noise.stop(time+.09);
}
function ambientDetail(kind,when){
  const mix=soundscape;
  if(kind==='birds'){
    for(let n=0;n<3;n++)scoreTone(1650+n*265,when+n*.16,.12,.013,mix.ambient,'sine',.026);
    return;
  }
  if(kind==='rail'){
    scoreTone(147,when,2.4,.015,mix.ambient,'sine',.1);
    scoreTone(339,when+.13,1.55,.009,mix.ambient,'sine',.05);
  }
  const noise=ac.createBufferSource(),filter=ac.createBiquadFilter(),gain=ac.createGain();
  const rumble=kind==='rumble';
  noise.buffer=mix.buffer;filter.type='lowpass';filter.frequency.value=rumble?107:kind==='embers'?2300:kind==='dust'?490:kind==='snow'?630:810;
  gain.gain.setValueAtTime(0,when);
  gain.gain.linearRampToValueAtTime(rumble?.22:.075,when+(rumble?.13:.035));
  gain.gain.exponentialRampToValueAtTime(.0001,when+(rumble?2.4:.68));
  noise.connect(filter);filter.connect(gain);gain.connect(mix.ambient);
  noise.start(when);noise.stop(when+(rumble?2.5:.72));
}
function tickSoundscape(){
  if(!soundscape||ac.state!=='running')return;
  const now=ac.currentTime,mix=soundscape,sector=s.campaign?.bunkerEntered?campaignStages.length:s.campaign?.index??(curMap==='echo'?5:0);
  const victory=s.campaign?.victory;
  if(victory){
    if(mix.sector!==-2){mix.sector=-2;mix.wind.gain.setTargetAtTime(.045,now,.8);}
    victoryMusic(victory,now,mix);
    return;
  }
  const setting=s.campaign&&!s.campaign.bunkerEntered&&campaignProfile.ambiente||environments[sector];
  const ambienceKey=s.campaign?campaignId+':'+sector:sector;
  if(ambienceKey!==mix.sector){
    mix.sector=ambienceKey;
    mix.filter.frequency.setTargetAtTime(setting.color,now,.55);
    mix.wind.gain.setTargetAtTime(setting.wind,now,.55);
    mix.event=now+2.2;
  }
  const [x,,z]=EYE;
  const distance=sector===0&&campaignHasRiver()?Math.abs(z-riverCenter(x))-riverWidth(x):16;
  const waterVolume=Math.round(clamp(1-distance/16,0,1)*16)/16;
  if(waterVolume!==mix.riverVolume){
    mix.riverVolume=waterVolume;
    mix.river.gain.setTargetAtTime(waterVolume*.14,now,.22);
  }
  if($('music').checked&&mix.beat<now+.12){
    const time=Math.max(mix.beat,now+.035),bar=mix.bar++%harmony.length;
    const pressure=s.campaign&&!s.campaign.clear?.19:0;
    for(const [i,n] of harmony[bar].entries())scoreTone(noteHz(n),time+i*.055,3.52,i===0?.077:.018,mix.music,i===0?'sine':'triangle',i===0?.18:.55);
    for(const [i,n] of melody[bar].entries())scoreTone(noteHz(n),time+.45+i*.62,1.25,.022,mix.music,'triangle',.055);
    const pulse=.48+pressure;
    for(let i=0;i<4;i++)scoreTone(51+i*4,time+i*.68,.25,.052*pulse,mix.music,'sine',.029);
    mix.beat=time+2.72;
  }
  if($('ambience').checked&&mix.event<now+.12){
    ambientDetail(setting.detail,Math.max(mix.event,now+.025));
    mix.event=now+setting.delay+rand(0,4);
  }
}
function sound(type,v=1){
  if(!$('sound').checked)return;
  try{
    ac=ac||new AudioContext();
    const t=ac.currentTime,gn=ac.createGain();gn.connect(ac.destination);
    if(type==='shot'||type==='sniper'||type==='shotgun'||type==='electric'){
      const electrical=type==='electric',sg=type==='shotgun',big=type==='sniper';
      const n=ac.sampleRate*(electrical?.26:sg?.4:big?.6:.18)|0,buf=ac.createBuffer(1,n,ac.sampleRate),d=buf.getChannelData(0);
      for(let i=0;i<n;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/n,3);
      const src=ac.createBufferSource(),lp=ac.createBiquadFilter();src.buffer=buf;lp.type='lowpass';lp.frequency.value=electrical?3550:sg?1500:big?1100:2200;
      gn.gain.value=(electrical?.36:sg?.85:big?.8:.45)*v;src.connect(lp);lp.connect(gn);src.start(t);
    }else{
      const o=ac.createOscillator();o.type=type==='hurt'?'sawtooth':'triangle';o.frequency.value=type==='head'?1500:type==='hurt'?110:420;
      gn.gain.setValueAtTime(.25,t);gn.gain.exponentialRampToValueAtTime(.001,t+(type==='head'?.22:type==='hurt'?.3:.09));
      o.connect(gn);o.start(t);o.stop(t+.35);
    }
  }catch(e){}
}

/* ---------- raio e colisão ---------- */
function ray(spread=0){
  const {r,u,f}=basis();
  const a=rand(0,Math.PI*2),m=Math.sqrt(Math.random())*spread;
  const d=[0,1,2].map(i=>f[i]+(r[i]*Math.cos(a)+u[i]*Math.sin(a))*m),l=Math.hypot(...d);
  return d.map(v=>v/l);
}
function hitBox(d,c,h,o=EYE){
  let a=0,b=Infinity;
  for(let i=0;i<3;i++){
    const inv=1/(d[i]||1e-9);let p=(c[i]-h[i]/2-o[i])*inv,q=(c[i]+h[i]/2-o[i])*inv;
    if(p>q)[p,q]=[q,p];a=Math.max(a,p);b=Math.min(b,q);
  }
  return a<=b?a:Infinity;
}
function hitBall(d,c,R,e=EYE){
  const o=[0,1,2].map(i=>e[i]-c[i]),b=dot(o,d),q=b*b-dot(o,o)+R*R;
  return q<0||-b<0?Infinity:-b-Math.sqrt(q);
}
function raySolids(d,origin,limit,impact=null){
  if(limit<=0)return Infinity;
  let ix=Math.floor(origin[0]/cellSize),iz=Math.floor(origin[2]/cellSize);
  const sx=Math.sign(d[0]),sz=Math.sign(d[2]);
  const dx=sx?cellSize/Math.abs(d[0]):Infinity,dz=sz?cellSize/Math.abs(d[2]):Infinity;
  let nx=sx?((ix+(sx>0?1:0))*cellSize-origin[0])/d[0]:Infinity;
  let nz=sz?((iz+(sz>0?1:0))*cellSize-origin[2])/d[2]:Infinity;
  let closest=Infinity;
  const checked=new Set();
  while(true){
    for(const b of solidCells.get(cellKey(ix,iz))||emptyCell){
      if(checked.has(b))continue;
      checked.add(b);
      let start=0,end=Math.min(closest,limit);
      for(let axis=0;axis<3;axis++){
        const inv=1/(d[axis]||1e-9),delta=b[axis]-origin[axis],half=b[axis+3]/2;
        const a=(delta-half)*inv,c=(delta+half)*inv;
        start=Math.max(start,Math.min(a,c));end=Math.min(end,Math.max(a,c));
        if(start>end)break;
      }
      if(start<=end&&start<closest){
        closest=start;
        if(impact)impact.piece=b;
      }
    }
    if(Math.min(nx,nz)>=Math.min(closest,limit))break;
    if(nx<=nz){ix+=sx;nx+=dx;}else{iz+=sz;nz+=dz;}
  }
  const terrain=terrainHit(d,origin,Math.min(closest,limit));
  if(impact&&terrain<closest)impact.piece=null;
  return Math.min(closest,terrain);
}
function campaignTerrainHit(d,origin,limit){
  if(Math.min(origin[1],origin[1]+d[1]*limit)>terrainPeak)return Infinity;
  const u=(origin[0]-terrainLeft)/terrainStep,v=(origin[2]-terrainMinZ)/terrainStep;
  const du=d[0]/terrainStep,dv=d[2]/terrainStep;
  let from=0,to=limit;
  for(const [start,speed,size] of [[u,du,terrainCols],[v,dv,terrainRows]]){
    if(Math.abs(speed)<1e-10){
      if(start<0||start>size)return Infinity;
      continue;
    }
    const a=-start/speed,b=(size-start)/speed;
    from=Math.max(from,Math.min(a,b));to=Math.min(to,Math.max(a,b));
  }
  if(from>to)return Infinity;
  let col=clamp(Math.floor(u+du*from),0,terrainCols-1),row=clamp(Math.floor(v+dv*from),0,terrainRows-1);
  const cx=Math.sign(du),cz=Math.sign(dv);
  let edgeX=cx?(col+Number(cx>0)-u)/du:Infinity,edgeZ=cz?(row+Number(cz>0)-v)/dv:Infinity;
  const deltaX=cx?1/Math.abs(du):Infinity,deltaZ=cz?1/Math.abs(dv):Infinity;
  while(col>=0&&col<terrainCols&&row>=0&&row<terrainRows){
    const end=Math.min(edgeX,edgeZ,to);
    const startY=origin[1]+d[1]*from,endY=origin[1]+d[1]*end;
    if(Math.min(startY,endY)<=terrainCellMax[row*terrainCols+col]){
      const i=row*terrainStride+col,x=u-col,z=v-row;
      const diagonal=(1-x-z)/(du+dv);
      const startGap=startY-terrainTriangleHeight(i,x+du*from,z+dv*from);
      if(startGap<=0)return from;
      let begin=from,gap=startGap;
      if(diagonal>from&&diagonal<end){
        const midGap=origin[1]+d[1]*diagonal-terrainTriangleHeight(i,x+du*diagonal,z+dv*diagonal);
        if(midGap<=0)return from+(diagonal-from)*startGap/(startGap-midGap);
        begin=diagonal;gap=midGap;
      }
      const endGap=endY-terrainTriangleHeight(i,x+du*end,z+dv*end);
      if(endGap<=0)return begin+(end-begin)*gap/(gap-endGap);
    }
    if(end>=to)break;
    const nextX=edgeX<=edgeZ,nextZ=edgeZ<=edgeX;
    if(nextX){col+=cx;edgeX+=deltaX;}
    if(nextZ){row+=cz;edgeZ+=deltaZ;}
    from=end;
  }
  return Infinity;
}
function terrainHit(d,origin,limit){
  if(campaignOutdoors())return campaignTerrainHit(d,origin,limit);
  let closest=limit;
  for(const hill of activeHills()){
    const [x,z,rx,rz,rise]=hill;
    if(Math.min(origin[1],origin[1]+d[1]*closest)>rise)continue;
    let near=0,far=closest;
    for(const [axis,center,radius] of [[0,x,rx],[2,z,rz]]){
      if(Math.abs(d[axis])<.00001){
        if(Math.abs(origin[axis]-center)>radius){near=Infinity;break;}
        continue;
      }
      const a=(center-radius-origin[axis])/d[axis],b=(center+radius-origin[axis])/d[axis];
      near=Math.max(near,Math.min(a,b));far=Math.min(far,Math.max(a,b));
    }
    if(near>far)continue;
    const above=t=>{
      const u=(origin[0]+d[0]*t-x)/rx,v=(origin[2]+d[2]*t-z)/rz,r=Math.max(0,1-u*u-v*v);
      return origin[1]+d[1]*t>rise*r*r;
    };
    const count=Math.max(1,Math.ceil((far-near)/.65));
    let previous=near;
    if(!above(near)){closest=near;continue;}
    for(let i=1;i<=count;i++){
      const next=near+(far-near)*i/count;
      if(!above(next)){
        let low=previous,high=next;
        for(let j=0;j<7;j++){
          const mid=(low+high)/2;
          if(above(mid))low=mid;else high=mid;
        }
        closest=high;break;
      }
      previous=next;
    }
  }
  return closest<limit?closest:Infinity;
}
const activeTurrets=()=>s?.campaign?.bunkerEntered?emptyCell:s?.campaign?.frontline?.turrets??emptyCell;
function cast(spread=0,range=80){
  const d=ray(spread);
  let best={d:range,part:'miss',z:null},zz=null;
  const test=(dist,part)=>{if(dist<best.d)best={d:dist,part,z:part==='miss'?null:zz};};
  const impact=campaignOutdoors()&&s.campaign?.frontline?{}:null;
  const surface=raySolids(d,EYE,range,impact),piece=impact?.piece;
  if(piece&&isStructure(piece)&&surface<best.d)best={d:surface,part:'structure',piece,z:null};
  else test(surface,'miss');
  if(d[1]<0&&!campaignOutdoors())test((worldFloor()-EYE[1])/d[1],'miss');
  for(const turret of activeTurrets()){
    if(turret.hp<=0)continue;
    const dist=hitBox(d,[turret.x,turret.y+.88,turret.z],[1.3,1.3,1.3]);
    if(dist<best.d)best={d:dist,part:'turret',turret,z:null};
  }
  const effects=s.campaign?.bunkerEffects;
  if(effects){
    for(const target of bunkerTargets){
      if(effects.hit.has(target))continue;
      const center=effects.chairs.get(target)?.box||target.center;
      const distance=hitBox(d,center,target.size);
      if(distance<=best.d+(best.part==='miss'?.002:0))best={d:Math.min(distance,best.d),part:'prop',target,z:null};
    }
  }
  for(const t of s.zs){
    if(t.dead)continue;
    zz=t;
    // raio nas coordenadas do boneco, que está virado para o jogador
    const a=facing(t),c=Math.cos(a),n=Math.sin(a),rot=(x,y,z)=>[x*c-z*n,y,x*n+z*c];
    const o=rot(EYE[0]-t.x,EYE[1]-t.dy,EYE[2]-t.z),q=rot(...d);
    const size=t.size||1;
    test(hitBall(q,[0,headY()*size,0],headR()*size,o),'head');
    test(hitBox(q,[0,1.22*size,0],[.5*size,.72*size,.28*size],o),'body');
    test(hitBox(q,[0,1.3*size,.55*size],[.3*size,.2*size,.9*size],o),'body');
    test(hitBox(q,[0,.45*size,0],[.45*size,.9*size,.32*size],o),'body');
  }
  best.p=[0,1,2].map(i=>EYE[i]+d[i]*best.d);
  return best;
}

/* ---------- jogo ---------- */
const key=()=>'headshot3d4:'+[s.map,s.mode,s.r,s.dur,s.used.size>1?'mista':s.arm,s.recoil?1:0].join(':');
const worldFloor=()=>s?.campaign?.bunkerEntered?bunkerLevel.floor:0;
const activeHills=()=>curMap==='front'?frontHills:flatHills;
function groundAt(x,z){
  if(campaignOutdoors()){
    const height=campaignTerrainAt(x,z);
    return campaignHasRiver()&&overlaps(riverBridge,x,z,0)?Math.max(height,bridgeDeck):height;
  }
  return worldFloor()+elevationAt(x,z,activeHills());
}
function waterDepthAt(x,z){
  if(!campaignHasRiver()||z< -34||z>17||x<riverEnds[0]||x>riverEnds[1])return 0;
  return Math.max(0,riverSurface-campaignTerrainAt(x,z));
}
const waterSpeed=immersion=>1-.57*smoothRange(0,swimDepth,immersion);
function botGroundAt(x,z){
  const floor=groundAt(x,z);
  return floor<riverSurface-swimDepth&&waterDepthAt(x,z)>swimDepth?riverSurface-swimDepth:floor;
}
function activeBrushes(){
  return s?.campaign?.bunkerEntered?emptyBrushes:MAPS[curMap].brush||emptyBrushes;
}
function playerBrush(){
  if(!s||s.hp<=0||gun.fy-groundAt(EYE[0],EYE[2])>.32)return null;
  return activeBrushes().find(([x,z,rx,rz])=>
    ((EYE[0]-x)/rx)**2+((EYE[2]-z)/rz)**2<.86)||null;
}
function concealedByBrush(brush){
  return !!brush&&gun.h<1.35&&(crouching()||s.hide)&&s.noise<=0;
}
const descendingBunker=()=>s?.campaign?.bunkerEntered&&EYE[2]>bunkerLevel.hallTop;
const overlaps=(b,x,z,pad)=>Math.abs(x-b[0])<b[3]/2+pad&&Math.abs(z-b[2])<b[5]/2+pad;
function collides(x,z,pad,boxes){
  const floor=groundAt(x,z),candidates=(!boxes||boxes===solids)&&pad<=1.5?nearbySolids(x,z):boxes||solids;
  return candidates.some(b=>b[1]-b[4]/2<floor+1.9&&b[1]+b[4]/2>floor+.01&&overlaps(b,x,z,pad));
}
const inArena=(x,z)=>x>bnd[0]&&x<bnd[1]&&z>bnd[2]&&z<bnd[3];
function inCombatArea(x,z){
  if(!s?.campaign)return inArena(x,z);
  const c=s.campaign,stage=campaignStages[c.index];
  if(c.bunkerEntered)return x>-32&&x<34&&z>bunkerLevel.bottom+1.5&&z<bunkerLevel.hallTop-1.25;
  if(c.frontline)return insideCampaignCrests(x,z);
  const floor=c.index===campaignStages.length-1?bunkerDoor[2]+1.5:stage.bottom+.75;
  return Math.abs(x)<60&&z>floor&&z<stage.top-.75;
}
function hidden(x,z,dy=0){
  const v=[x-EYE[0],headY()+dy-EYE[1],z-EYE[2]],l=Math.hypot(...v),d=v.map(a=>a/l);
  return raySolids(d,EYE,l)<l;
}
const TYPES=gameData.partidas.soldadosPadrao,NZ=TYPES.length;
const angd=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
const chooseRandom=list=>list[Math.floor(Math.random()*list.length)];
function canWalkTerrain(x,z,nx,nz){
  if(!campaignOutdoors())return true;
  if(!insideCampaignCrests(nx,nz))return false;
  const rise=groundAt(nx,nz)-groundAt(x,z);
  if(rise<=.45&&campaignHasRiver()&&(overlaps(riverBridge,x,z,0)||overlaps(riverBridge,nx,nz,0)))return true;
  return rise<=.025+Math.hypot(nx-x,nz-z)*1.12;
}
function clearPath(x,z,nx,nz,boxes=solids){
  const steps=Math.max(1,Math.ceil(Math.hypot(nx-x,nz-z)/.45));
  let previousX=x,previousZ=z;
  for(let i=1;i<=steps;i++){
    const a=i/steps,px=x+(nx-x)*a,pz=z+(nz-z)*a;
    if(collides(px,pz,.48,boxes)||!canWalkTerrain(previousX,previousZ,px,pz))return false;
    previousX=px;previousZ=pz;
  }
  return true;
}
function buildNavigation(area=bnd,step=1.5,boxes=area===bnd?solids:solids.filter(b=>b[2]+b[5]/2>=area[2]&&b[2]-b[5]/2<=area[3])){
  const cols=Math.floor((area[1]-area[0]-1)/step)+1,rows=Math.floor((area[3]-area[2]-1)/step)+1;
  const nodes=Array.from({length:cols*rows},(_,index)=>{
    const x=area[0]+.5+(index%cols)*step,z=area[2]+.5+Math.floor(index/cols)*step;
    if(campaignOutdoors()&&!insideCampaignCrests(x,z)||collides(x,z,.52,boxes))return null;
    return {x,z,index,neighbors:[]};
  });
  const open=nodes.filter(Boolean);
  for(const node of open){
    const {index,x,z}=node,col=index%cols;
    for(const [offset,valid] of [[1,col<cols-1],[-1,col>0],[cols,true],[-cols,true]]){
      const next=valid&&nodes[index+offset];
      if(next&&clearPath(x,z,next.x,next.z,boxes))node.neighbors.push(next);
    }
  }
  let region=0;
  for(const node of open){
    if(node.region!==undefined)continue;
    const queue=[node];node.region=region;
    for(let i=0;i<queue.length;i++){
      for(const next of queue[i].neighbors)if(next.region===undefined){next.region=region;queue.push(next);}
    }
    region++;
  }
  const nearest=(x,z,allowBlocked=false)=>{
    const col=Math.round((x-area[0]-.5)/step),row=Math.round((z-area[2]-.5)/step);
    let best=null,dist=Infinity;
    for(let r=Math.max(0,row-2);r<=Math.min(rows-1,row+2);r++)for(let c=Math.max(0,col-2);c<=Math.min(cols-1,col+2);c++){
      const node=nodes[r*cols+c];
      if(!node)continue;
      const d=Math.hypot(x-node.x,z-node.z);
      if(d<dist&&(allowBlocked||clearPath(node.x,node.z,x,z,boxes))){best=node;dist=d;}
    }
    return best;
  };
  return {nodes:open,grid:nodes,nearest};
}
function routeTo(x,z,gx,gz){
  if(clearPath(x,z,gx,gz))return [];
  const nav=s.nav,from=nav.nearest(x,z),to=nav.nearest(gx,gz);
  if(!from||!to)return [];
  const queue=[from],parent=new Int32Array(nav.grid.length);
  parent.fill(-1);parent[from.index]=from.index;
  for(let i=0;i<queue.length&&parent[to.index]===-1;i++){
    const node=queue[i];
    for(const next of node.neighbors)if(parent[next.index]===-1){parent[next.index]=node.index;queue.push(next);}
  }
  if(parent[to.index]===-1)return [];
  const route=[];
  for(let index=to.index;index!==from.index;index=parent[index])route.push(nav.grid[index]);
  route.push(from);route.reverse();
  const simplified=[];let px=x,pz=z;
  for(let i=0;i<route.length;){
    let end=i;
    while(end+1<route.length&&clearPath(px,pz,route[end+1].x,route[end+1].z))end++;
    const node=route[end];simplified.push(node);px=node.x;pz=node.z;i=end+1;
  }
  return simplified;
}
function deployment(t){
  if(s.campaign){
    const c=s.campaign,stage=c.bunkerEntered?bunkerLevel:campaignStages[c.index],ally=t.team==='a';
    const occupied=s.zs.filter(o=>o&&!o.dead);
    const entry=s.nav.nearest(...(c.bunkerEntered?bunkerLevel.hallEntry:stage.checkpoint));
    const candidates=s.nav.nodes.filter(node=>{
      const depth=stage.top-node.z;
      return inCombatArea(node.x,node.z)&&node.region===entry?.region&&node.neighbors.length>0&&
        (c.bunkerEntered?node.z<bunkerLevel.hallTop-7:ally?depth>9&&depth<17&&Math.abs(node.x-stage.entry)<10:depth>23&&depth<73&&Math.abs(node.x)<47&&flagDistance(node.x,node.z)>13)&&
        occupied.every(o=>Math.hypot(node.x-o.x,node.z-o.z)>5);
    });
    return chooseRandom(candidates)||entry;
  }
  const zones=MAPS[curMap].zones,index=t.team==='e'?1:0;
  const [x,z]=zones[index],[ox,oz]=zones[1-index],offset=Math.hypot(x-ox,z-oz);
  const range=Math.min(23,Math.max(10,offset*.42)),base=s.nav.nearest(x,z);
  const side=s.nav.nodes.filter(node=>{
    const own=Math.hypot(node.x-x,node.z-z),other=Math.hypot(node.x-ox,node.z-oz);
    return own>3.2&&own<range&&other>own+1.8&&flagDistance(node.x,node.z)>5&&node.neighbors.length>0&&(!base||node.region===base.region);
  });
  const occupied=s.zs.filter(other=>other&&other!==t&&!other.dead);
  const spacing=node=>Math.min(...occupied.map(other=>Math.hypot(node.x-other.x,node.z-other.z)),Infinity);
  const spread=side.filter(node=>spacing(node)>4.6);
  if(spread.length)return chooseRandom(spread);
  if(side.length)return side.reduce((a,b)=>spacing(a)>=spacing(b)?a:b);
  return base||s.nav.nodes[0];
}
// posição escondida atrás da cobertura (lado oposto ao jogador) e posição de "espiar" ao lado dela
function hideSpot(t,cv){
  const [cx,,cz,w,,d]=cv,dx=cx-EYE[0],dz=cz-EYE[2],l=Math.hypot(dx,dz)||1,ux=dx/l,uz=dz/l;
  const ext=Math.abs(ux)*w/2+Math.abs(uz)*d/2,hx=cx+ux*(ext+.55),hz=cz+uz*(ext+.55);
  const sup=Math.abs(uz)*w/2+Math.abs(ux)*d/2+.85;
  for(const sg of(Math.random()<.5?[1,-1]:[-1,1])){
    const px=hx-uz*sup*sg,pz=hz+ux*sup*sg;
    if(inCombatArea(hx,hz)&&inCombatArea(px,pz)&&!collides(hx,hz,.3)&&!collides(px,pz,.3)){t.hx=hx;t.hz=hz;t.px=px;t.pz=pz;return true;}
  }
  return false;
}
function spawn(i,type=TYPES[i],team=i<5?'e':'a',entry=null){
  const ty=type,d=s.diff;
  const t={type:ty,x:0,z:-18,dy:0,age:0,walk:false,hp:100,hurt:0,dead:0,face:0,col:team==='e'?NPC[ty].col:[.16,.3,.55],cd:rand(1.8,3),aim:0,burst:0,bt:0,flash:0,
    team,yaw:ty==='sniper'?null:rand(0,6.28),aware:0,spot:0,tg:null,lk:null,wp:null,wT:0,ph:rand(0,6.28),stk:0,state:'hide',sT:rand(1.5,3)*d.hide,pk:0,los:false,cv:null,hx:0,hz:0,px:0,pz:0};
  t.gait=0;t.step=rand(0,Math.PI*2);t.skin=chooseRandom([[.82,.65,.51],[.56,.39,.27],[.72,.54,.39]]);
  t.slot=i;t.offset=[rand(-5,5),rand(-5,5)];
  if(entry){
    Object.assign(t,entry);
  }else if(ty==='sniper'){
    const cs=coverSolids.filter(b=>inCombatArea(b[0],b[2])&&Math.hypot(b[0]-EYE[0],b[2]-EYE[2])>13);
    const zc=MAPS[curMap].zones[1],fwd=s.campaign?cs:cs.filter(b=>Math.hypot(b[0]-zc[0],b[2]-zc[1])<14);
    const pool=(fwd.length?fwd:cs).slice();
    while(pool.length){
      const [cv]=pool.splice(Math.floor(Math.random()*pool.length),1);
      if(hideSpot(t,cv)&&!s.zs.some(o=>o&&!o.dead&&Math.hypot(t.hx-o.x,t.hz-o.z)<4.6)){t.cv=cv;break;}
    }
    if(!t.cv){
      const {x,z}=deployment(t);
      t.hx=t.px=x;t.hz=t.pz=z;
    }
    t.x=t.hx;t.z=t.hz;t.dy=groundAt(t.x,t.z)-.85;
  }else{
    const home=deployment(t);
    t.x=home.x;t.z=home.z;t.dy=botGroundAt(t.x,t.z);t.home=home;t.hearing=rand(16,32);
    t.route=[];t.goal=null;
    const others=s.zs.filter(o=>o&&o.type!=='sniper'&&!o.dead);
    for(let attempt=0;attempt<9;attempt++){
      wander(t);
      const [gx,gz]=patrolStep(t,t.wp);
      t.yaw=Math.atan2(gx-t.x,gz-t.z);
      if(others.every(o=>Math.abs(angd(t.yaw,o.yaw))>.55))break;
    }
  }
  s.zs[i]=t;
  return t;
}
const {extractionRadius,flagRadius,flagReturn}=gameData.partidas.bandeira;
const flagColor='#f3bc60',baseColor='#77d6ff';
function flagDistance(x,z){return Math.hypot(EYE[0]-x,EYE[2]-z);}
const teams=['a','e'],opponent=team=>team==='a'?'e':'a';
const teamZone=team=>MAPS[curMap].zones[team==='a'?0:1];
const teamName=team=>team==='a'?'Azul':'Vermelho';
function startTeamMode(mode){
  s.match={mode,score:{a:0,e:0},kills:0,deaths:0,captures:0,points:0,notice:null,player:{team:'a',isPlayer:true,x:EYE[0],z:EYE[2],dead:false}};
  const match=s.match;
  if(mode==='ctf')match.flags=Object.fromEntries(teams.map(team=>{
    const home=teamZone(team).slice(0,2);
    return [team,{team,home,pos:home,holder:null,timer:0}];
  }));
  if(mode==='area'){
    const map=MAPS[curMap],[[ax,az],[ex,ez]]=map.zones,len=Math.hypot(ex-ax,ez-az)||1;
    const spacing=Math.min(23,(bnd[3]-bnd[2])*.23,(bnd[1]-bnd[0])*.43);
    const intended=map.points||[-1,0,1].map(i=>[(ax+ex)/2+i*spacing*(ez-az)/len,(az+ez)/2-i*spacing*(ex-ax)/len,7]);
    const areaRegion=s.nav.nearest(ax,az)?.region;
    match.zones=intended.map(([x,z,r],i)=>{
      const options=s.nav.nodes.filter(node=>node.region===areaRegion&&!collides(node.x,node.z,1.2));
      const node=options.reduce((a,b)=>Math.hypot(b.x-x,b.z-z)<Math.hypot(a.x-x,a.z-z)?b:a,options[0]);
      return {x:node?.x??x,z:node?.z??z,r,name:'ABC'[i],owner:null,progress:0,points:0,contested:false};
    });
  }
  for(let i=0;i<2*NZ-1;i++)spawn(i,TYPES[i%NZ],i<NZ?'e':'a');
}
function notifyMatch(message,team){
  s.match.notice={message,color:team==='a'?baseColor:team==='e'?'#ff977e':'#f3f0e6',time:3};
}
function returnTeamFlag(flag){
  flag.holder=null;flag.pos=flag.home;flag.timer=0;
}
function dropTeamFlag(actor){
  const flags=s.match?.flags;
  if(!flags||!actor.carry)return;
  const flag=flags[actor.carry];
  actor.carry=null;flag.holder=null;
  if(collides(actor.x,actor.z,.27)){returnTeamFlag(flag);return;}
  flag.pos=[actor.x,actor.z];flag.timer=20;
  notifyMatch('Bandeira '+(flag.team==='a'?'azul':'vermelha')+' caída',flag.team);
}
function teamFlagPoint(flag){
  return flag.holder?[flag.holder.x,flag.holder.z]:flag.pos;
}
function teamFlagNear(actor,point,radius){
  const [x,z]=point;
  return Math.hypot(actor.x-x,actor.z-z)<radius&&(!actor.isPlayer||gun.fy+gun.jy<1.2)&&seg([actor.x,1,actor.z],[x,1,z]);
}
function updateTeamMode(dt){
  const match=s.match;
  if(match.notice&&(match.notice.time-=dt)<=0)match.notice=null;
  const player=match.player;
  player.x=EYE[0];player.z=EYE[2];player.dead=s.hp<=0;
  const actors=[player,...s.zs].filter(t=>!t.dead&&t.type!=='sniper');
  if(match.flags){
    for(const flag of Object.values(match.flags)){
      if(flag.timer>0){
        flag.timer-=dt;
        if(flag.timer<=0){returnTeamFlag(flag);notifyMatch('Uma bandeira voltou à base');}
      }
    }
    for(const actor of actors){
      const own=match.flags[actor.team],enemy=match.flags[opponent(actor.team)];
      if(own.timer>0&&teamFlagNear(actor,own.pos,2.2)){
        returnTeamFlag(own);notifyMatch(teamName(actor.team)+' recuperou sua bandeira',actor.team);
      }
      if(!actor.carry&&!enemy.holder&&teamFlagNear(actor,enemy.pos,2.2)){
        actor.carry=enemy.team;enemy.holder=actor;enemy.timer=0;
        notifyMatch(actor.isPlayer?'Você pegou a bandeira! Volte à base azul.':teamName(actor.team)+' roubou a bandeira',actor.team);
      }
      if(actor.carry&&own.pos===own.home&&!own.holder&&teamFlagNear(actor,own.home,3.2)){
        returnTeamFlag(enemy);actor.carry=null;match.score[actor.team]++;
        if(actor.isPlayer){match.captures++;match.points+=5;}
        notifyMatch(teamName(actor.team)+' marcou uma captura',actor.team);
        if(match.score[actor.team]>=TEAM_MODES.ctf.goal)break;
      }
    }
  }else if(match.zones){
    for(const zone of match.zones){
      const present={a:0,e:0};
      for(const actor of actors)if(Math.hypot(actor.x-zone.x,actor.z-zone.z)<zone.r&&(!actor.isPlayer||gun.fy<1.3))present[actor.team]++;
      zone.contested=!!(present.a&&present.e);
      if(!zone.contested&&present.a!==present.e)zone.progress=clamp(zone.progress+dt*.15*clamp(present.a-present.e,-3,3),-1,1);
      const owner=zone.progress>=1?'a':zone.progress<=-1?'e':
        (zone.owner==='a'&&zone.progress>0||zone.owner==='e'&&zone.progress<0)?zone.owner:null;
      if(owner!==zone.owner){
        zone.owner=owner;zone.points=0;
        notifyMatch(owner?teamName(owner)+' dominou '+zone.name:'Ponto '+zone.name+' neutralizado',owner);
      }
      if(zone.owner&&!zone.contested){
        zone.points+=dt;
        if(zone.points>=2){
          zone.points-=2;match.score[zone.owner]++;
          if(zone.owner==='a'&&!player.dead&&Math.hypot(player.x-zone.x,player.z-zone.z)<zone.r)match.points++;
        }
      }
    }
  }
  if(teams.some(team=>match.score[team]>=TEAM_MODES[match.mode].goal))s.left=0;
}
function teamBotGoal(t){
  const match=s.match,home=teamZone(t.team),foe=teamZone(opponent(t.team));
  if(match.flags){
    const own=match.flags[t.team],enemy=match.flags[opponent(t.team)];
    if(t.carry)return own.home;
    if(own.holder||own.timer>0)return teamFlagPoint(own);
    if(t.slot%4===0||enemy.holder?.team===t.team)return [home[0]+t.offset[0],home[1]+t.offset[1]];
    return teamFlagPoint(enemy);
  }
  if(match.zones){
    const slot=t.slot%match.zones.length,pick=match.zones[slot];
    const remaining=match.zones.filter(zone=>zone.owner!==t.team);
    const zone=pick.owner===t.team&&remaining.length?remaining[slot%remaining.length]:pick;
    return [zone.x+t.offset[0]*.6,zone.z+t.offset[1]*.6];
  }
  return [home[0]+(foe[0]-home[0])*.59+t.offset[0]*1.9,home[1]+(foe[1]-home[1])*.59+t.offset[1]*1.9];
}
function campaignCollisions(){
  const c=s.campaign;
  bnd=c.bunkerEntered?bunkerLevel.bounds:campaignBounds;
  solids=c.bunkerEntered?[...campaignBunkerSolids,...Array.from(c.bunkerEffects.chairs.values(),chair=>chair.box)]:
    c.frontline?.structures.size?campaignStages.flatMap(stagePieces):[...MAPS.campaign.solids];
  if(!c.bunkerOpen&&!c.bunkerEntered)solids.push(bunkerDoor);
  mapImage=null;
  indexSolids();
}
function structureRemainder(root,state){
  const {horizontal,vertical,columns,rows,width,height,removed}=state;
  const rectangles=[],previous=new Map();
  for(let row=0;row<rows;row++){
    const next=new Map();
    for(let column=0;column<columns;){
      if(removed.has(row*columns+column)){column++;continue;}
      const first=column++;
      while(column<columns&&!removed.has(row*columns+column))column++;
      const key=first+':'+column,prior=previous.get(key);
      const rectangle=prior??{first,last:column,top:row,bottom:row};
      rectangle.bottom=row+1;
      if(!prior)rectangles.push(rectangle);
      next.set(key,rectangle);
    }
    previous.clear();for(const [key,value] of next)previous.set(key,value);
  }
  return rectangles.map(({first,last,top,bottom})=>{
    const piece=root.slice();
    piece[horizontal]=root[horizontal]-root[horizontal+3]/2+(first+last)*width/2;
    piece[vertical]=root[vertical]-root[vertical+3]/2+(top+bottom)*height/2;
    piece[horizontal+3]=(last-first)*width;piece[vertical+3]=(bottom-top)*height;
    if(root[7]==='roof'&&root[8]){
      piece[1]=root[1]-(piece[2]-root[2])*Math.tan(root[8]);
      piece[4]=.18+piece[5]*Math.abs(Math.tan(root[8]));
    }
    return piece;
  });
}
function strikeStructure(hit,damage,blast=false){
  const front=s.campaign.frontline,root=front.structureRoots.get(hit.piece)??hit.piece;
  let state=front.structures.get(root);
  const roof=root[7]==='roof';
  if(!state){
    const stage=campaignStages.find(item=>item.solids.includes(root));
    if(!stage)return;
    const horizontal=roof||root[3]>root[5]?0:2,vertical=roof?2:1;
    const columns=Math.ceil(root[horizontal+3]/(roof?1.05:.92)),rows=Math.ceil(root[vertical+3]/(roof?.83:.61));
    state={stage,horizontal,vertical,columns,rows,width:root[horizontal+3]/columns,height:root[vertical+3]/rows,
      strength:roof?43:64,chips:new Map(),removed:new Set(),parts:null};
    front.structures.set(root,state);
  }
  const {horizontal,vertical,columns,rows,width,height,strength}=state;
  const column=clamp(Math.floor((hit.p[horizontal]-root[horizontal]+root[horizontal+3]/2)/width),0,columns-1);
  const row=clamp(Math.floor((hit.p[vertical]-root[vertical]+root[vertical+3]/2)/height),0,rows-1);
  const index=row*columns+column;
  if(state.removed.has(index))return;
  const remaining=(state.chips.get(index)?.remaining??strength)-Math.min(damage,strength*(blast?1.12:.59));
  const axis=horizontal===0?2:0;
  state.chips.set(index,{remaining,axis,p:hit.p.map((v,i)=>v+(i===axis?Math.sign(EYE[i]-v)*.012:0))});
  const broken=remaining<=0;
  const fragments=broken?17:5;
  const spread=blast?3.1:1.7;
  for(let i=0;i<fragments;i++)sparks.push({p:hit.p.slice(),v:[rand(-spread,spread),rand(-1.6,blast?3.1:1.4),rand(-spread,spread)],
    life:rand(.22,blast?.72:.51),c:roof?[.47,.31,.19]:[.68,.47,.33],scale:broken?(blast?.095:.077):.042});
  if(!broken)return;
  state.chips.delete(index);state.removed.add(index);
  state.parts=structureRemainder(root,state);
  for(const fragment of state.parts)front.structureRoots.set(fragment,root);
  front.damagedStages.add(state.stage);
  return true;
}
function blastStructures(origin,radius,damage){
  if(!campaignOutdoors()||!s.campaign?.frontline)return;
  const range=radius*.76,nearby=new Set(),candidates=[];
  for(let iz=Math.floor((origin[2]-range)/cellSize);iz<=Math.floor((origin[2]+range)/cellSize);iz++){
    for(let ix=Math.floor((origin[0]-range)/cellSize);ix<=Math.floor((origin[0]+range)/cellSize);ix++){
      for(const piece of solidCells.get(cellKey(ix,iz))??emptyCell)if(isStructure(piece))nearby.add(piece);
    }
  }
  for(const piece of nearby){
    const roof=piece[7]==='roof',horizontal=roof||piece[3]>piece[5]?0:2,vertical=roof?2:1;
    const normal=roof?1:horizontal===0?2:0;
    const low=piece.slice(0,3).map((v,i)=>v-piece[i+3]/2+.004);
    const high=piece.slice(0,3).map((v,i)=>v+piece[i+3]/2-.004);
    const nearest=origin.map((v,i)=>clamp(v,low[i],high[i]));
    const side=Math.sign(origin[normal]-piece[normal])||1;
    nearest[normal]=side>0?high[normal]:low[normal];
    const source=origin.slice();
    if(Math.abs(source[normal]-nearest[normal])<.06)source[normal]+=side*.075;
    for(const [x,y] of [[0,0],[-.94,0],[.94,0],[0,-.65],[0,.65]]){
      const point=nearest.slice();point[horizontal]+=x;point[vertical]+=y;
      if(point[horizontal]<low[horizontal]||point[horizontal]>high[horizontal]||point[vertical]<low[vertical]||point[vertical]>high[vertical])continue;
      const distance=Math.hypot(...vs(point,origin));
      if(distance<range&&seg(source,point))candidates.push({piece,p:point,distance});
    }
  }
  candidates.sort((a,b)=>a.distance-b.distance);
  let holes=0;
  for(const hit of candidates.slice(0,8)){
    if(strikeStructure(hit,damage*.83*(1-hit.distance/range),true)&&++holes>=5)break;
  }
  if(holes)campaignCollisions();
}
function campaignWave(newSector){
  const c=s.campaign,stage=campaignStages[c.index];
  const allies=newSector?[]:s.zs.filter(t=>t.team==='a'&&!t.dead);
  s.zs=allies;
  const types=c.index===0?['rifle','shotgun','rifle','rifle']:['rifle','shotgun','rifle','sniper','rifle','shotgun'];
  for(let i=0;i<stage.waves[c.wave];i++){
    const type=types[i%types.length];
    spawn(s.zs.length,type==='sniper'&&(i>4||c.bunkerOpen)?'rifle':type,'e');
    if(c.bunkerEntered){
      const t=s.zs[s.zs.length-1],post=s.nav.nearest(...bunkerLevel.posts[i]);
      t.dy=bunkerLevel.floor;
      if(i===0){
        t.bossProfile=campaignBossProfile();
        const {tamanho,vida,cor}=t.bossProfile;
        t.boss=true;t.size=tamanho;t.maxHp=t.hp=vida;t.col=cor;t.shotSide=1;t.vulnerable=0;t.yaw=0;
      }
      if(post){t.x=post.x;t.z=post.z;t.home=post;t.goal=null;wander(t);}
    }
  }
  if(newSector&&!c.bunkerEntered)for(const type of ['rifle','shotgun'])spawn(s.zs.length,type,'a');
}
function campaignState(index,unlocked=false){
  return {index,wave:0,clear:false,taskDone:false,climbDone:false,notice:4,panels:bunkerPanels.map(()=>unlocked),bunkerOpen:unlocked,bunkerEntered:false};
}
function frontlineSoldier(home,type,team,sector=null,sentry=false){
  const point=[home.x,home.z];
  return spawn(s.zs.length,type,team,{x:home.x,z:home.z,dy:groundAt(home.x,home.z),yaw:team==='a'?Math.PI:0,
    home,wp:point,station:sentry?point:null,route:[],hearing:32,frontline:true,sector});
}
const turretRules=()=>campaignProfile.metralhadora??campaignCatalog.linha.metralhadora;
function deploySectorWave(index,wave){
  const stage=campaignStages[index],occupied=s.zs.filter(t=>!t.dead);
  const entry=s.nav.nearest(...stage.checkpoint,true);
  const minimumDepth=index===0&&wave===0?56:27;
  const sites=s.nav.nodes.filter(node=>node.region===entry.region&&Math.abs(node.x)<46&&
    stage.top-node.z>=minimumDepth&&stage.top-node.z<74);
  for(let i=0;i<stage.waves[wave];i++){
    const available=sites.filter(node=>occupied.every(t=>Math.hypot(t.x-node.x,t.z-node.z)>4.6));
    const post=chooseRandom(available.length?available:sites)??entry;
    occupied.push(frontlineSoldier(post,i%4===3?'shotgun':'rifle','e',index));
  }
}
function deployFlankPatrols(index){
  const stage=campaignStages[index],rear=index===campaignStages.length-1;
  for(const side of [-1,1]){
    const depth=index===0?65:28+(side+1)*9;
    const home=s.nav.nearest(side*70,stage.top-depth,true);
    const turn=s.nav.nearest(side*57,stage.top-depth-12,true);
    if(!home||!turn||home.region!==turn.region)continue;
    const guard=frontlineSoldier(home,'rifle','e',index);
    guard.patrol=[[turn.x,turn.z],[home.x,home.z]];
    guard.yaw=side*.42;
  }
  if(rear)for(const x of [-24,24]){
    const home=s.nav.nearest(x,stage.bottom+7,true);
    if(!home)continue;
    const guard=frontlineSoldier(home,'rifle','e',index,true);
    guard.yaw=Math.PI;
    guard.stationYaw=Math.PI;
  }
}
function startFrontline(testFinal){
  const index=testFinal?campaignStages.length-1:0;
  const outdoorBoss=!!campaignProfile.frenteContinua,c=s.campaign=campaignState(index,outdoorBoss);
  const front=c.frontline={outdoorBoss,turrets:[],boss:null,checkpoint:{index,position:campaignStages[index].checkpoint},checkpointNotice:0,checkpointProbe:0,
    sectors:campaignStages.map(()=>({wave:0,taskDone:false,climbDone:false,clear:false})),
    structures:new Map(),structureRoots:new WeakMap(),damagedStages:new Set()};
  campaignCollisions();s.nav=buildNavigation(patrolBounds,2.6,solids);placePlayer(true);
  for(let j=index;j<campaignStages.length;j++){
    const stage=campaignStages[j];
    if(!outdoorBoss)deploySectorWave(j,0);
    else for(const [i,[x,depth,post]] of stage.guardas.entries())frontlineSoldier(s.nav.nearest(x,stage.top-depth,true),i%4===3?'shotgun':'rifle','e',j,post==='sentinela');
    for(const [x,depth,bearing] of stage.postos??[]){
      const z=stage.top-depth,y=groundAt(x,z);
      front.turrets.push({x,y,z,bearing,yaw:bearing,hp:turretRules().vida,cool:0,lock:0,rounds:0,flash:0});
    }
    deployFlankPatrols(j);
  }
  if(outdoorBoss){
    const profile=campaignBossProfile();
    front.boss=frontlineSoldier(s.nav.nearest(...profile.posto,true),'rifle','e',campaignStages.length-1);
    Object.assign(front.boss,{boss:true,bossProfile:profile,size:profile.tamanho,col:profile.cor,hp:profile.vida,maxHp:profile.vida,shotSide:1,vulnerable:0});
  }
  for(const [x,type] of [[-4,'rifle'],[4,'shotgun']])frontlineSoldier(s.nav.nearest(x,EYE[2]-5,true),type,'a');
}
function checkpointRisk(x,z){
  const eye=[x,groundAt(x,z)+1.65,z];
  let risk=0;
  for(const t of s.zs){
    if(t.dead||t.team!=='e')continue;
    const distance=Math.hypot(t.x-x,t.z-z),range=t.bossProfile?.alcance??(t.type==='shotgun'?12:40);
    if(distance<6)risk+=4;
    else if(distance<range&&seg(muzzle(t),eye))risk+=1;
  }
  for(const t of s.campaign.frontline.turrets){
    if(t.hp>0&&Math.hypot(t.x-x,t.z-z)<turretRules().alcance&&
      Math.abs(angd(Math.atan2(x-t.x,z-t.z),t.bearing))<1.76&&seg([t.x,t.y+1.24,t.z],eye))risk+=5;
  }
  return risk;
}
function shelteredCheckpoint(index,position){
  const stage=campaignStages[index],[x,z]=position;
  const valid=insideCampaignCrests(x,z)&&!collides(x,z,.38);
  let risk=valid?checkpointRisk(x,z):Infinity;
  if(risk===0)return position;
  const candidates=s.nav.nodes.filter(node=>node.z>stage.bottom+1&&node.z<stage.top-1&&Math.hypot(node.x-x,node.z-z)<18);
  candidates.sort((a,b)=>Math.hypot(a.x-x,a.z-z)-Math.hypot(b.x-x,b.z-z));
  let best=valid?position:stage.checkpoint;
  for(const node of candidates.slice(0,45)){
    const score=checkpointRisk(node.x,node.z);
    if(score<risk){best=[node.x,node.z];risk=score;}
    if(risk===0)break;
  }
  return best;
}
function changeFrontlineSector(index){
  const c=s.campaign,front=c.frontline;
  const {wave,taskDone,climbDone,clear}=c;
  Object.assign(front.sectors[c.index],{wave,taskDone,climbDone,clear});
  Object.assign(c,front.sectors[index],{index,notice:3.4});mapImage=null;
}
function updateFrontline(dt){
  const c=s.campaign,front=c.frontline,size=campaignProfile.geracao.profundidadeDoSetor;
  const index=clamp(Math.floor((campaignBounds[3]-EYE[2])/size),0,campaignStages.length-1);
  if(c.index!==index)changeFrontlineSector(index);
  front.checkpointNotice=Math.max(0,front.checkpointNotice-dt);
  front.checkpointProbe=Math.max(0,front.checkpointProbe-dt);
  if(inArena(EYE[0],EYE[2])&&insideCampaignCrests(EYE[0],EYE[2])){
    const stage=campaignStages[index],[x,,z]=EYE;
    if(index>front.checkpoint.index){
      front.checkpoint={index,position:shelteredCheckpoint(index,[x,clamp(z,stage.bottom+2,stage.top-2)])};
      front.checkpointNotice=3;
    }else if(index===front.checkpoint.index&&front.checkpoint.position[1]-z>=32&&front.checkpointProbe===0){
      front.checkpointProbe=.7;
      if(Math.abs(gun.fy-groundAt(x,z))<.5&&!collides(x,z,.38)&&checkpointRisk(x,z)===0){
        front.checkpoint={index,position:[x,z]};front.checkpointNotice=3;c.notice=Math.max(c.notice,3);
      }
    }
  }
  for(const turret of front.turrets)updateTurret(turret,dt);
  if(front.outdoorBoss||s.hp<=0)return;
  const stage=campaignStages[index];
  if(index===campaignStages.length-1){
    if(c.bunkerOpen&&EYE[2]<bunkerDoor[2]-2&&Math.abs(EYE[0]-bunkerDoor[0])<3.55)enterBunker();
  }else if(!c.clear&&!campaignRemaining()&&!pendingSectorTask(0)){
    if(c.wave+1<stage.waves.length){
      c.wave++;deploySectorWave(index,c.wave);c.notice=3;
    }else c.clear=true;
  }
}
function enterBunker(){
  const c=s.campaign;
  if(!c.bunkerEntered)WL=null;
  c.bunkerEntered=true;c.wave=1;c.notice=4;c.clear=false;
  const chairs=new Map(bunkerTargets.filter(prop=>prop.type==='chair')
    .map(prop=>[prop,{box:[...prop.center,...prop.size,null,'chair'],slide:null}]));
  c.bunkerEffects={hit:new Set(),moved:new Set(),chairs,lightRevision:0,lightRemaining:new Map(bunkerLightCounts),debris:[],scorch:[],smoke:[]};
  campaignCollisions();s.nav=buildNavigation([-32,34,bunkerLevel.bottom+1.5,bunkerLevel.hallTop-1.25],1.2,solids);
  sparks.length=fxs.length=grens.length=booms.length=0;
  s.noise=0;s.flash=null;s.hp=100;s.hurt=0;s.since=9;
  placePlayer(true);campaignWave(true);
}
function campaignRemaining(){
  const c=s.campaign,local=c.frontline&&!c.frontline.outdoorBoss&&!c.bunkerEntered;
  return s.zs.reduce((total,t)=>total+Number(t.team==='e'&&!t.dead&&(!local||t.sector===c.index)),0);
}
function enterVictory(){
  const c=s.campaign,effects=c.bunkerEffects;
  s.won=true;s.hurt=s.noise=0;s.flash=null;s.hide=false;
  touchLayer.classList.add('celebrating');
  gun.fire=gun.scope=gun.rescope=false;gun.burst=gun.rec=gun.kick=gun.cool=0;gun.z=1;
  for(const t of s.zs)if(!t.dead){t.surrender=true;t.gait=t.flash=t.spot=t.aim=0;}
  if(effects){
    for(const {zone} of victoryLamps)effects.lightRemaining.set(zone,(effects.lightRemaining.get(zone)??0)+1);
    effects.lightRevision++;
  }
  grens.length=0;
  if(c.frontline?.outdoorBoss){
    for(const turret of c.frontline.turrets)turret.flash=turret.lock=turret.rounds=0;
    const boss=c.frontline.boss,center=c.victory.center=[boss.x,boss.z];
    const nearby=(x,z)=>s.nav.nearest(clamp(x,bnd[0]+1,bnd[1]-1),clamp(z,bnd[2]+1,bnd[3]-1),true)??boss.home;
    c.victory.squad=[-4,-1.4,1.4,4].map((offset,i)=>{
      const goal=nearby(center[0]+offset,center[1]+4),approach=nearby(center[0]+offset*1.5,center[1]+21);
      const entry=approach.region===goal.region?approach:goal;
      const path=routeTo(entry.x,entry.z,goal.x,goal.z);
      if(path.at(-1)!==goal)path.push(goal);
      return {start:{x:entry.x,z:entry.z,dy:groundAt(entry.x,entry.z),yaw:Math.PI,claps:i%2===1},path,index:0,delay:.6+i*.63,actor:null};
    });
  }else{
    const entry={x:bunkerLevel.hallEntry[0],z:bunkerLevel.hallEntry[1]};
    const {postos:rally}=gameData.bunker.celebracao;
    c.victory.squad=rally.map(([x,z],i)=>{
      const goal=s.nav.nearest(x,z),lane=1+(i%2===0?-.55:.55);
      const route=routeTo(entry.x,entry.z,goal.x,goal.z);
      if(route.at(-1)!==goal)route.push(goal);
      const path=[{x:lane,z:bunkerLevel.hallTop-.35},entry,...route];
      return {start:{x:lane,z:bunkerLevel.top-.5,dy:0,yaw:Math.PI,claps:i%2===1},path,index:0,delay:.45+i*.86,actor:null};
    });
  }
  c.victory.record=saveRecord(campaignProfile.recorde+':'+s.mode,Math.round(s.run*1000),true,true);
}
function updateVictory(dt){
  const victory=s.campaign.victory;
  if(!victory.squad)enterVictory();
  victory.time+=dt;s.flash=null;
  walk(dt);projUpdate(dt);updateParticles(dt);
  for(const t of s.zs)if(t.dead){t.dead+=dt;t.hurt=Math.max(0,t.hurt-dt);t.flash=0;}
  for(const [i,reinforcement] of victory.squad.entries()){
    if(victory.time<reinforcement.delay)continue;
    const t=reinforcement.actor??=spawn(s.zs.length,i%2?'shotgun':'rifle','a',reinforcement.start);
    const point=reinforcement.path[reinforcement.index];
    if(!point){
      if(t.celebration==null){t.celebration=0;victory.arrived++;}
      const previousClap=Math.floor(t.celebration*2.4);
      t.celebration+=dt;
      const distance=flagDistance(t.x,t.z),clap=Math.floor(t.celebration*2.4);
      if(t.claps&&clap!==previousClap)victoryClap(distance);
      const [cx,cz]=victory.center??gameData.bunker.celebracao.centro;
      const desired=distance<11?Math.atan2(EYE[0]-t.x,EYE[2]-t.z):Math.atan2(cx-t.x,cz-t.z);
      t.yaw+=angd(desired,t.yaw)*Math.min(1,dt*3.5);
      continue;
    }
    const dx=point.x-t.x,dz=point.z-t.z,d=Math.hypot(dx,dz),pace=(t.z>bunkerLevel.hallTop?5.8:7.8)*dt;
    if(d>0){
      const travel=Math.min(d,pace);
      t.x+=dx/d*travel;t.z+=dz/d*travel;
      t.yaw+=angd(Math.atan2(dx,dz),t.yaw)*Math.min(1,dt*12);
      t.step+=travel*4.2;t.gait=.95;
    }
    const {floor,stairTop,stepDepth,stepCount}=bunkerLevel;
    t.dy=s.campaign.frontline?.outdoorBoss?groundAt(t.x,t.z):floor*clamp(Math.floor((stairTop-t.z)/stepDepth)+1,0,stepCount)/stepCount;
    if(d<=pace){
      reinforcement.index++;
      if(reinforcement.index===reinforcement.path.length)t.gait=0;
    }
  }
}
function updateCampaign(dt){
  const c=s.campaign;
  c.notice=Math.max(0,c.notice-dt);
  if(s.hp>0&&c.frontline&&!c.bunkerEntered)updateFrontline(dt);
}
function pendingSectorTask(remaining=campaignRemaining()){
  const c=s.campaign,stage=campaignStages[c.index];
  const task=stage.tarefa,requiredWave=task?.antesDaOnda?task.antesDaOnda-1:stage.waves.length;
  return !c.bunkerEntered&&!c.taskDone&&(c.frontline||!remaining)&&c.wave+1===requiredWave?task:null;
}
function pendingClimb(){
  const c=s.campaign;
  return !c.bunkerEntered&&!c.climbDone?campaignStages[c.index].escalada:null;
}
function startClimb(route){
  s.campaign.climb={route,time:0,from:EYE.slice()};
  gun.fire=gun.scope=gun.rescope=false;gun.burst=gun.rec=0;gun.z=1;
  cam.yaw=Math.atan2(route.fim[0]-EYE[0],EYE[2]-route.fim[1]);cam.pitch=.23;
  sound('body',.32);
}
function updateClimb(dt){
  const c=s.campaign,climb=c.climb;
  climb.time=Math.min(3.6,climb.time+dt);s.run+=dt;
  const t=climb.time/3.6,step=t*t*(3-2*t),[endX,endZ]=climb.route.fim;
  const x=climb.from[0]+(endX-climb.from[0])*step,z=climb.from[2]+(endZ-climb.from[2])*step;
  gun.fy=Math.max(groundAt(x,z),climb.from[1]-gun.h+(groundAt(endX,endZ)-climb.from[1]+gun.h)*step);
  EYE.splice(0,3,x,gun.fy+gun.h+Math.sin(t*Math.PI)*Math.sin(t*22)*.065,z);
  if(t>=1){
    c.climb=null;c.climbDone=true;gun.jy=gun.vy=0;
    s.flash={txt:'SALIÊNCIA ALCANÇADA',col:baseColor,life:1.3};
  }
}
function canUseSectorTask(task){
  const [x,z]=task.ponto;
  return s.hp>0&&flagDistance(x,z)<2.55&&seg(EYE,[x,groundAt(x,z)+.9,z]);
}
function useBunkerPanel(){
  const c=s.campaign;
  if(c.index!==campaignStages.length-1||c.bunkerOpen||s.hp<=0||!c.frontline&&campaignRemaining())return;
  const index=bunkerPanels.findIndex(([x,z],i)=>!c.panels[i]&&flagDistance(x,z)<2.3&&
    seg(EYE,[x,(openCampaign(campaignProfile)?groundAt(x,z):0)+1.14,z]));
  if(index<0)return;
  c.panels[index]=true;
  if(c.panels.every(Boolean)){
    c.bunkerOpen=true;
    campaignCollisions();
    s.flash={txt:'BUNKER ABERTO',col:flagColor,life:1.1};
  }else s.flash={txt:'TRAVA 1 DE 2 LIBERADA',col:baseColor,life:1.1};
  sound('body',.6);
}
function canTakeFlag(){
  const flag=s?.flag;
  return flag&&s.hp>0&&!flag.carrying&&gun.fy+gun.jy<1.2&&flagDistance(flag.x,flag.z)<=flagRadius&&seg(EYE,[flag.x,1,flag.z]);
}
function interact(){
  const climb=s.campaign&&pendingClimb();
  if(climb&&!s.campaign.climb&&s.hp>0&&flagDistance(...climb.inicio)<2.7){startClimb(climb);return;}
  const task=s.campaign&&pendingSectorTask();
  if(task&&canUseSectorTask(task)){
    s.campaign.taskDone=true;updateCampaign(0);
    s.flash={txt:task.conclusao,col:baseColor,life:1.5};
    return;
  }
  if(s.campaign?.index===campaignStages.length-1&&!s.campaign.bunkerOpen){useBunkerPanel();return;}
  if(!canTakeFlag()){
    const effects=s.campaign?.bunkerEffects;
    if(effects&&s.hp>0){
      const prop=cast(0,2.25).target;
      if(prop?.type==='chair')nudgeBunkerChair(prop,effects,.64);
    }
    return;
  }
  s.flag.carrying=true;s.flag.returnIn=0;s.flash={txt:'BANDEIRA CAPTURADA',col:flagColor,life:.8};sound('head');
}
function dropFlag(){
  const flag=s.flag;
  if(!flag?.carrying)return;
  flag.carrying=false;
  if(!collides(EYE[0],EYE[2],.4)){
    flag.x=EYE[0];flag.z=EYE[2];flag.returnIn=flagReturn;
  }else resetFlag(flag);
}
function resetFlag(flag){
  [flag.x,flag.z]=MAPS[curMap].zones[1];flag.returnIn=0;
}
function updateFlag(dt){
  const flag=s.flag;
  if(!flag)return;
  if(flag.returnIn>0){
    flag.returnIn-=dt;
    if(flag.returnIn<=0)resetFlag(flag);
  }
  const [x,z]=MAPS[curMap].zones[0];
  if(flag.carrying&&s.hp>0&&gun.fy+gun.jy<1&&flagDistance(x,z)<=extractionRadius)s.won=true;
}
function placePlayer(mission,position=null){
  if(s.campaign){
    const stage=s.campaign.bunkerEntered?bunkerLevel:campaignStages[s.campaign.index];
    const [x,z]=position??stage.checkpoint,base=s.campaign.bunkerEntered?0:groundAt(x,z);
    EYE.splice(0,3,x,base+1.65,z);
    gun.h=1.65;gun.fy=base;gun.jy=gun.vy=0;cam.yaw=0;cam.pitch=0;
    return;
  }
  const [[x,z],[enemyX,enemyZ]]=MAPS[curMap].zones;
  EYE[0]=x+rand(-1,1);EYE[2]=z+rand(-1,1);EYE[1]=1.65;
  gun.h=1.65;gun.fy=gun.jy=gun.vy=0;
  if(mission){cam.yaw=Math.atan2(enemyX-x,z-enemyZ);cam.pitch=0;}
}
function equip(a){
  if(!s||s.arm===a)return;
  s.arm=a;s.used.add(a);gun.scope=false;gun.rescope=false;gun.rec=0;gun.z=1;gun.cool=.4;gun.kick=0;gun.flash=0;
  gun.reload=gun.burst=gun.bloom=0;
}
function start(testFinal=false){
  if(!gl||graphicsLost||testFinal&&!isCampaignPage)return;
  touchLayer.classList.remove('celebrating');
  if(isCampaignPage)selectCampaign(campaignChoice.value);
  const map=selectedMap();
  if(map==='proc'){const sd=Date.now()%2147483000+1;MAPS.proc.solids=makeField(sd,true);MAPS.proc.seed=sd%9973+1;}
  setMap(map);
  const game=gameTypeSelect?.value,mission=game==='flag',duration=isCampaignPage?0:Number($('dur').value);
  s={mode:$('mode').value,diff:DIFF[$('mode').value],r:1.15,dur:duration,arm:$('weapon').value,used:new Set([$('weapon').value]),recoil:$('recoil').checked,
     left:duration,hits:0,body:0,shots:0,reac:0,on:0,run:0,zs:[],flash:null,paused:false,onNow:false,hp:100,hurt:0,dying:0,since:9,map:curMap,prim:$('weapon').value,sec:'glock',hide:false,noise:0,fk:0,flag:mission?{}:null,won:false,ammo:{},mobile:$('platform').value==='touch'};
  if(s.flag)resetFlag(s.flag);
  gun.kick=gun.flash=gun.cool=gun.bob=gun.moving=0;gun.scope=false;gun.rescope=false;gun.rec=0;gun.z=1;gun.zoom=4;sparks.length=0;fxs.length=0;grens.length=booms.length=0;gun.gcd=0;
  gun.reload=gun.burst=gun.bloom=0;
  $('pick').hidden=true;$('result').textContent=$('best').textContent='';
  if(isCampaignPage&&campaignProfile.frenteContinua){
    s.finalTest=testFinal;startFrontline(testFinal);
  }else if(testFinal){
    s.finalTest=true;
    s.campaign=campaignState(campaignStages.length-1,true);
    enterBunker();
  }else if(isCampaignPage)startFrontline(false);
  else{
    s.nav=buildNavigation(bnd,curMap==='city'||curMap==='lake'?1.9:1.5);placePlayer(true);
    if(TEAM_MODES[game])startTeamMode(game);else for(let i=0;i<NZ;i++)spawn(i);
  }
  go();
}
const clearKeys=()=>{
  for(const k in keys)delete keys[k];
  gun.fire=false;touchState.move=touchState.look=null;touchState.x=touchState.y=0;joystick.hidden=true;
};
function go(){
  s.paused=false;$('menu').hidden=true;cv.classList.add('play');document.body.classList.add('playing');
  if(endVictoryButton)endVictoryButton.hidden=true;
  touchLayer.hidden=!s.mobile||!!s.pick;
  resize();hud();redraw=true;
  document.activeElement.blur();clearKeys();syncSoundscape();
  if(!s.pick)requestLock();
}
function requestLock(){
  if(s?.mobile||!cv.requestPointerLock)return;
  try{const p=cv.requestPointerLock();if(p&&p.catch)p.catch(()=>{});}catch(e){}
}
function releaseLock(){
  if(document.pointerLockElement!==cv)return;
  releasingLock=true;document.exitPointerLock();
}
document.addEventListener('pointerlockchange',()=>{
  locked=document.pointerLockElement===cv;
  if(locked){hadLock=true;releasingLock=false;}
  else if(releasingLock)releasingLock=false;
  else if(s&&!s.paused&&!s.pick)pause();
});
function showPick(){
  s.pick=true;touchLayer.hidden=true;clearKeys();syncSoundscape();
  const d=s.hp<=0;$('pickT').textContent=d?'Você morreu':'Escolher arma';
  $('pickP').textContent=d?(s.campaign?'Escolha uma arma para recomeçar esta fase do ponto de controle.':'Escolha a arma para voltar ao combate.'):'Pistolas e revólveres vão para a tecla 2. As demais vão para a tecla 1. Pressione T para fechar.';
  if(d&&s.campaign?.frontline)$('pickP').textContent='Escolha uma arma para voltar ao último ponto de controle. As baixas e os postos destruídos permanecem.';
  $('pickX').hidden=d;$('pick').hidden=false;releaseLock();
}
function closePick(){s.pick=false;$('pick').hidden=true;touchLayer.hidden=!s.mobile;clearKeys();syncSoundscape();requestLock();}
function choose(k){if(s.hp<=0)return respawn(k);setSlot(k);equip(k);closePick();}
function respawn(k){
  setSlot(k);equip(k);s.hp=100;s.dying=0;s.pick=false;s.hurt=0;s.since=9;s.hide=false;
  s.crouchToggled=false;
  s.ammo={};gun.reload=gun.burst=gun.bloom=0;
  if(s.campaign?.bunkerEntered){
    sparks.length=fxs.length=grens.length=booms.length=0;s.noise=0;s.flash=null;placePlayer(true);
  }else if(s.campaign?.frontline){
    const {checkpoint}=s.campaign.frontline;
    changeFrontlineSector(checkpoint.index);s.campaign.frontline.checkpointNotice=0;
    sparks.length=fxs.length=grens.length=booms.length=0;s.noise=0;s.flash=null;
    placePlayer(true,shelteredCheckpoint(checkpoint.index,checkpoint.position));
  }else placePlayer(!!s.flag);
  if(s.match)Object.assign(s.match.player,{x:EYE[0],z:EYE[2],dead:false});
  gun.cool=.4;$('pick').hidden=true;touchLayer.hidden=!s.mobile;clearKeys();syncSoundscape();requestLock();
}
function pause(){
  s.paused=true;cv.classList.remove('play');clearKeys();
  touchLayer.hidden=true;
  const victory=!!s.campaign?.victory;
  $('menu').hidden=false;$('resume').hidden=false;
  if(endVictoryButton)endVictoryButton.hidden=!victory;
  $('resume').textContent=victory?'Voltar à comemoração':s.campaign?'Continuar '+campaignProfile.nome:'Continuar partida';
  $('result').textContent=victory?campaignBossTitle()+' derrotado. A comemoração está pausada.':'Partida pausada.';redraw=true;
  syncSoundscape();releaseLock();
}
function stats(){
  const acc=s.shots?s.hits/s.shots*100:null;
  return {acc,reac:s.hits?s.reac/s.hits*1000:null,score:Math.max(0,s.hits-2*s.fk)};
}
function hud(){
  const x=stats();
  const set=(id,value)=>{const el=$(id);if(el.textContent!==String(value))el.textContent=value;};
  set('lTime',s.campaign?'Tempo decorrido':'Tempo');
  set('hTime',fmtT(s.campaign?s.run:s.left));
  set('hHits',x.score);set('lHits','Headshots'+(s.fk?' (−'+2*s.fk+' fogo amigo)':''));
  set('hAcc',x.acc==null?'–':x.acc.toFixed(0)+'%');set('hReac',x.reac==null?'–':x.reac.toFixed(0)+' ms');
  if(s.campaign){
    const c=s.campaign,stage=c.bunkerEntered?bunkerLevel:campaignStages[c.index];
    if(c.victory){
      set('missionStatus',(s.finalTest?'Teste · ':'')+campaignLength+'/'+campaignLength+' · Vitória · '+campaignBossTitle()+' derrotado');
      return;
    }
    if(c.frontline?.outdoorBoss){
      const threat=c.frontline.turrets.some(t=>t.lock>.16);
      set('missionStatus',(s.finalTest?'Teste · ':'')+stage.name+' · '+(threat?'Sob fogo de metralhadora':'Alvo: '+campaignBossName()));
      return;
    }
    if(c.bunkerEntered&&bunkerDarkAt(EYE[0],EYE[2])){
      set('missionStatus',(s.finalTest?'Teste · ':'')+campaignLength+'/'+campaignLength+' · '+campaignBunkerName()+' · Oculto no escuro');
      return;
    }
    const boss=s.zs.find(t=>t.boss&&!t.dead);
    const neutralized=campaignRemaining();
    const bossObjective=EYE[2]>=bunkerLevel.arenaFront?'Encontre o salão do '+campaignBossTitle():'Derrote o '+campaignBossName();
    const room=c.bunkerEntered&&bunkerRoomAt(EYE[0],EYE[2]);
    const roomName=room?.name==='Salão do General'?campaignProfile.bunker?.sala??room.name:room?.name;
    const task=pendingSectorTask(neutralized),climb=pendingClimb();
    const objective=descendingBunker()?'Desça a escadaria':climb?(c.climb?'Escalando':'Corda de escalada disponível'):boss?bossObjective:
      c.index===campaignStages.length-1&&!c.bunkerEntered&&(c.frontline||!neutralized)?(c.bunkerOpen?'Entre no bunker':'Abra o bunker · '+c.panels.filter(Boolean).length+'/2 travas'):
      task?.acao??(c.clear?'Siga para o próximo setor':'Guardas no setor: '+neutralized);
    set('missionStatus',(s.finalTest?'Teste · ':'')+(c.bunkerEntered?campaignLength:c.index+1)+'/'+campaignLength+' · '+(roomName||(c.bunkerEntered?campaignBunkerName():stage.name))+' · '+objective);
    return;
  }
  if(s.match){
    const {mode,score,kills}=s.match;
    set('hHits',kills);set('lHits','Seus abates');
    set('missionStatus',TEAM_MODES[mode].name+' · Azul '+score.a+' × '+score.e+' Vermelho');
    return;
  }
  const flag=s.flag;
  set('missionStatus',flag?(flag.carrying?'2/2 · Leve a bandeira à base azul':flag.returnIn>0?'Bandeira caída · retorna em '+Math.ceil(flag.returnIn)+' s':'1/2 · Capture a bandeira inimiga'):'Treino livre · '+MAPS[curMap].name);
}
function saveRecord(recordKey,value,mission,done){
  let best=null;
  if(!s.finalTest)try{best=localStorage.getItem(recordKey);}catch(e){}
  const record=!s.finalTest&&done&&(best===null||(mission?value<+best:value>+best));
  if(record){best=value;try{localStorage.setItem(recordKey,value);}catch(e){}}
  return {best,record};
}
function finish(){
  hud();
  const x=stats(),mission=!!(s.flag||s.campaign),match=s.match,done=mission?s.won:!!match||s.hp>0;
  const recordKey=s.flag?'campo-bandeira:'+s.map+':'+s.mode:
    match?'campo-equipes:'+match.mode+':'+s.map+':'+s.mode:key();
  const elapsed=Math.round(s.run*1000),value=mission?elapsed:match?Math.max(0,match.points-2*s.fk):x.score;
  const {best,record}=s.campaign?s.campaign.victory.record:saveRecord(recordKey,value,mission,done);
  let heading=s.campaign?(s.finalTest?'Teste concluído! ':campaignProfile.nome+' concluída! ')+campaignBossTitle()+' derrotado em '+fmtT(elapsed/1000)+'.':
    mission?(s.won?'Missão cumprida! Bandeira extraída em '+fmtT(elapsed/1000)+'.':'Tempo esgotado. A bandeira não foi extraída.'):'Treino encerrado.';
  if(match){
    const {a,e}=match.score,title=a>e?'Vitória':a<e?'Derrota':'Empate';
    heading=title+' · Azul '+a+' × '+e+' Vermelho\nSeus abates: '+match.kills+' · Mortes: '+match.deaths+(match.flags?' · Capturas: '+match.captures:'');
  }
  $('result').textContent=heading+`\n${s.hits} headshots em ${s.shots} tiros · ${s.body} acertos no corpo\nAmigos abatidos: ${s.fk} · Precisão de headshot: ${x.acc==null?'–':x.acc.toFixed(0)+'%'}`;
  $('best').textContent=best===null?'':(record?'Novo recorde! ':'Recorde · ')+(mission?fmtT(+best/1000):best+(match?' pontos':' headshots'));
  s=null;touchLayer.hidden=true;clearKeys();$('pick').hidden=true;$('menu').hidden=false;$('resume').hidden=true;
  if(endVictoryButton)endVictoryButton.hidden=true;
  cv.classList.remove('play');document.body.classList.remove('playing');
  syncSoundscape();
  preview();
  releaseLock();
}
const look=(dx,dy)=>{
  cam.yaw+=dx;cam.pitch=clamp(cam.pitch+dy,-1.3,1.3);
};
addEventListener('mousemove',e=>{
  if(!s||s.paused||s.pick||s.mobile)return;
  const k=.0022*$('sens').value/gun.z;
  look(e.movementX*k,-e.movementY*k);
});
cv.addEventListener('contextmenu',e=>e.preventDefault());
cv.addEventListener('mousedown',e=>{
  e.preventDefault();
  if(!s||s.paused)return;
  if(!locked){requestLock();if(hadLock)return;}
  if(e.button===2)toggleScope();
  if(e.button===0){gun.fire=true;trigger();}
});
addEventListener('mouseup',e=>{if(e.button===0)gun.fire=false;});
cv.addEventListener('wheel',e=>{
  e.preventDefault();
  if(s&&!s.paused&&(gun.scope||gun.rescope))gun.zoom=e.deltaY<0?8:4;
},{passive:false});
const ammo=()=>s.ammo[s.arm]??=ARMS[s.arm].mag;
function reload(){
  const a=ARMS[s.arm];
  if(!a.mag||gun.reload>0||ammo()>=a.mag)return;
  gun.reload=a.rl;gun.burst=0;gun.scope=gun.rescope=false;gun.fire=false;
}
function toggleScope(){
  if(s.campaign?.victory||s.campaign?.climb||bs()!=='sniper'||gun.reload>0)return;
  if(gun.cool>0&&!gun.scope)gun.rescope=!gun.rescope;else gun.scope=!gun.scope;
}
function trigger(){
  if(s.campaign?.victory||s.campaign?.climb||s.hp<=0||gun.cool>0||gun.burst>0||gun.reload>0)return;
  gun.burst=ARMS[s.arm].burst||0;
  shoot();
}
function touchRelease(e){
  if(touchState.move?.id===e.pointerId){
    touchState.move=null;touchState.x=touchState.y=0;joystick.hidden=true;
  }
  if(touchState.look?.id===e.pointerId)touchState.look=null;
}
touchLayer.addEventListener('pointerdown',e=>{
  if(!s?.mobile||s.paused||s.pick||e.target!==touchLayer)return;
  const rect=touchLayer.getBoundingClientRect(),point={id:e.pointerId,x:e.clientX,y:e.clientY};
  if(e.clientX-rect.left<rect.width/2){
    if(touchState.move)return;
    touchState.move=point;joystick.hidden=false;
    joystick.style.left=(e.clientX-rect.left-48)+'px';joystick.style.top=(e.clientY-rect.top-48)+'px';
    joystick.firstElementChild.style.transform='';
  }else{
    if(touchState.look)return;
    touchState.look=point;
  }
  touchLayer.setPointerCapture(e.pointerId);
});
touchLayer.addEventListener('pointermove',e=>{
  if(touchState.move?.id===e.pointerId){
    const dx=e.clientX-touchState.move.x,dy=e.clientY-touchState.move.y,scale=1/Math.max(44,Math.hypot(dx,dy));
    touchState.x=Math.abs(dx)<5?0:dx*scale;touchState.y=Math.abs(dy)<5?0:dy*scale;
    joystick.firstElementChild.style.transform='translate('+touchState.x*42+'px,'+touchState.y*42+'px)';
  }else if(touchState.look?.id===e.pointerId){
    const p=touchState.look,k=.0045*$('sens').value/gun.z;
    look((e.clientX-p.x)*k,-(e.clientY-p.y)*k);p.x=e.clientX;p.y=e.clientY;
  }
});
for(const event of ['pointerup','pointercancel','lostpointercapture'])touchLayer.addEventListener(event,touchRelease);
const touchActions={
  pause:()=>pause(),take:()=>interact(),reload:()=>reload(),grenade:()=>{if(gun.gcd<=0)throwG();},
  jump:()=>{keys.Space=true;},crouch:()=>toggleCrouch(),
  scope:toggleScope,sniper:()=>equip(quickSniper),
  weapon:()=>showPick(),secondary:()=>equip(s.arm===s.sec?s.prim:s.sec),fire:()=>{gun.fire=true;trigger();}
};
for(const button of touchLayer.querySelectorAll('button')){
  const action=button.dataset.action;
  button.addEventListener('pointerdown',e=>{
    if(!s?.mobile||s.paused||s.pick||s.hp<=0||s.campaign?.climb&&action!=='pause'||s.campaign?.victory&&!['pause','take','jump','crouch'].includes(action))return;
    e.preventDefault();button.setPointerCapture(e.pointerId);touchActions[action]();
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(event,()=>{
    if(action==='jump')delete keys.Space;
    if(action==='fire')gun.fire=false;
  });
}
function shoot(){
  const a=ARMS[s.arm],sniper=bs()==='sniper',shotgun=bs()==='shotgun';
  if(gun.reload>0)return;
  if(a.mag){if(ammo()<=0){reload();return;}s.ammo[s.arm]--;}
  const spread=(sniper?(gun.scope?0:a.spread):a.spread*(shotgun?1:.3))+a.spread*gun.moving*(shotgun?.3:.6)+(gun.jy>0?a.spread*.6:0)+gun.bloom;
  if(!sniper&&!shotgun&&!a.melee)gun.bloom=Math.min(a.spread*1.5,gun.bloom+a.spread*.22);
  if(gun.burst>0)gun.burst--;
  s.shots++;s.hide=false;if(!a.melee)s.noise=3;gun.cool=a.burst&&!gun.burst?a.bcd:a.cool;gun.kick=1;gun.flash=.05;sound(a.melee?'body':sniper?'sniper':shotgun?'shotgun':'shot');
  const n=a.pellets||1;let head=false,kill=false,body=false,fk=false,turretDestroyed=false,structureHit=false;
  for(let i=0;i<n&&!s.campaign?.victory;i++){
    const h=cast(spread,clamp((a.rng||40)*2.5,45,170));
    if(a.melee&&h.d>2.3)h.part='miss';
    if(!a.melee&&s.campaign?.bunkerEffects)hitBunkerProp(h,s.campaign.bunkerEffects);
    if(a.boom){explode(h.p,5,170);continue;}
    let factor=a.rng&&h.d>a.rng?Math.max(.45,1-(h.d-a.rng)/(a.rng*2.5)):1;
    if(h.part==='head'&&shotgun&&h.d>=a.rng*1.4){h.part='body';factor*=2.5;}
    if(h.part==='structure'&&!a.melee&&!structureHit){
      if(strikeStructure(h,a.dmg*factor))campaignCollisions();
      structureHit=true;
    }else if(h.part==='turret'&&!a.melee){
      turretDestroyed=damageTurret(h.turret,a.dmg*factor)||turretDestroyed;
    }else if(h.part==='head'){
      if(h.z.team==='a'){s.fk++;fk=true;}else{head=true;s.hits++;s.reac+=h.z.age;}
      if(h.z.boss)dmgNpc(h.z,a.dmg*2.5*factor,'a',true);else defeatNpc(h.z,'a',true);
    }else if(h.part==='body'){
      body=true;const z=h.z;dmgNpc(z,a.dmg*factor,'a',true);
      if(z.team==='e')z.lk=[EYE[0],EYE[2]];
      if(z.dead){if(z.team==='a'){s.fk++;fk=true;}else kill=true;}
    }
    const c=h.part==='miss'?[.95,.85,.6]:[1,.7,.15];
    for(let j=0;j<((h.part==='miss'?5:10)/(n>1?3:1)|0);j++)sparks.push({p:h.p.slice(),v:[rand(-1.5,1.5),rand(-.5,2),rand(-1.5,1.5)],life:rand(.15,.35),c});
  }
  if(body)s.body++;
  if(turretDestroyed)showTurretDestroyed();
  else if(fk){s.flash={txt:'FOGO AMIGO!',col:'#4da3ff',life:.6};sound('hurt');}
  else if(head){s.flash={txt:'HEADSHOT',col:'#ffb020',life:.45};sound('head');}
  else if(kill){s.flash={txt:'ABATIDO',col:'#ff7a59',life:.45};sound('body');}
  else if(body){s.flash={txt:'Corpo',col:'#fff',life:.45};sound('body');}
  const sc=gun.scope;if(s.recoil){const k=a.recoil/(sc?1.6:1);look(rand(-.005,.005),k);gun.rec+=k;}if(sniper&&sc){gun.scope=false;gun.rescope=true;}
  if(a.mag&&ammo()<=0)reload();
}
function toggleCrouch(){s.crouchToggled=!s.crouchToggled;}
const crouching=()=>!!(s?.crouchToggled||keys.KeyC);
const MOVE=['Space','KeyW','KeyA','KeyS','KeyD','KeyC','ShiftLeft','ShiftRight','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'];
addEventListener('keydown',e=>{
  if(!s||s.paused)return;
  if(e.key==='Escape')return pause();
  if(s.pick){if(e.code==='KeyT'&&!e.repeat&&s.hp>0)closePick();return;}
  if(e.code==='ControlLeft'||e.code==='ControlRight'){
    e.preventDefault();
    if(!e.repeat&&s.hp>0)toggleCrouch();
    return;
  }
  if(MOVE.includes(e.code)){e.preventDefault();keys[e.code]=true;}
  if(e.code==='KeyH'&&!e.repeat)s.hide=!s.hide;
  if(e.code==='KeyE'&&!e.repeat)interact();
  if(s.campaign?.victory||s.campaign?.climb)return;
  if(e.code==='KeyR'&&!e.repeat&&s.hp>0)reload();
  if(e.code==='Digit1')equip(s.prim);
  if(e.code==='Digit2')equip(s.sec);
  if(e.code==='Digit3')equip('knife');
  if(e.code==='Digit4')equip(quickSniper);
  if(e.code==='KeyT'&&!e.repeat)showPick();
  if(e.code==='KeyG'&&s.hp>0&&gun.gcd<=0)throwG();
});
addEventListener('keyup',e=>{delete keys[e.code];});
addEventListener('blur',clearKeys);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&s&&!s.paused)pause();});

function topAt(x,z,p,f){
  let ground=groundAt(x,z);
  if(ground<riverSurface-swimDepth&&waterDepthAt(x,z)>swimDepth)ground=riverSurface-swimDepth;
  for(const b of nearbySolids(x,z)){
    const top=b[1]+b[4]/2;
    if(top<=f+.45&&top>ground&&overlaps(b,x,z,p))ground=top;
  }
  return ground;
}
function blockP(x,z,f){
  if(campaignOutdoors()){
    if(!insideCampaignCrests(x,z))return true;
    const here=groundAt(EYE[0],EYE[2]),there=groundAt(x,z);
    if(there>f+.45||f<here+.18&&!canWalkTerrain(EYE[0],EYE[2],x,z))return true;
  }
  return nearbySolids(x,z).some(b=>b[1]+b[4]/2>f+.45&&b[1]-b[4]/2<f+gun.h+.12&&overlaps(b,x,z,.35));
}
function ceilingAt(x,z,head){
  let ceiling=Infinity;
  for(const b of nearbySolids(x,z)){
    const bottom=b[1]-b[4]/2;
    if(bottom>=head-.03&&bottom<ceiling&&overlaps(b,x,z,.27))ceiling=bottom;
  }
  return ceiling;
}
function walk(dt){
  const on=(...c)=>c.some(k=>keys[k])?1:0;
  const fw=clamp(on('KeyW','ArrowUp')-on('KeyS','ArrowDown')-touchState.y,-1,1);
  const sd=clamp(on('KeyD')-on('KeyA')+touchState.x,-1,1);
  look((on('ArrowRight')-on('ArrowLeft'))*1.8*dt/gun.z,0);
  const water=waterDepthAt(EYE[0],EYE[2]),swimming=water>swimDepth&&gun.fy<riverSurface-.55;
  const crouch=!swimming&&(crouching()||s.hide);
  const run=(on('ShiftLeft','ShiftRight')||Math.hypot(touchState.x,touchState.y)>.92)&&!crouch&&!gun.scope&&!swimming;
  const ceiling=ceilingAt(EYE[0],EYE[2],gun.fy+gun.h+.12);
  const height=swimming?1.65:s.hide?.95:crouch?1.15:1.65;
  gun.h=Math.min(gun.h+(height-gun.h)*Math.min(1,dt*12),ceiling-gun.fy-.12);
  let gr=topAt(EYE[0],EYE[2],.2,gun.fy);
  if(keys.Space&&!crouch&&!swimming&&gun.fy<=gr+.01&&gun.vy<=0)gun.vy=7.8;
  if(gun.vy>0||gun.fy>gr+.001){
    gun.vy-=12*dt;gun.fy+=gun.vy*dt;
    if(gun.fy+gun.h+.12>ceiling){gun.fy=ceiling-gun.h-.12;gun.vy=0;}
    if(gun.fy<=gr&&gun.vy<=0){gun.fy=gr;gun.vy=0;}
  }else gun.fy=gr;
  gun.jy=Math.max(0,gun.fy-gr);EYE[1]=gun.h+gun.fy;
  let moved=0;
  if(fw||sd){
    const pace=water>0?waterSpeed(riverSurface-gun.fy):1;
    const v=(s.hide&&!swimming?1.5:crouch||gun.scope?2:run?9.4:4.4)*pace*dt/Math.max(1,Math.hypot(fw,sd));
    const sy=Math.sin(cam.yaw),cy=Math.cos(cam.yaw);
    const dx=(sy*fw+cy*sd)*v,dz=(-cy*fw+sy*sd)*v;
    // um eixo de cada vez, para deslizar nas paredes
    if(!blockP(EYE[0]+dx,EYE[2],gun.fy)){EYE[0]+=dx;moved=1;}
    if(!blockP(EYE[0],EYE[2]+dz,gun.fy)){EYE[2]+=dz;moved=1;}
  }
  if(!s.campaign?.frontline||s.campaign.bunkerEntered){
    EYE[0]=clamp(EYE[0],bnd[0]+.5,bnd[1]-.5);EYE[2]=clamp(EYE[2],bnd[2]+.5,bnd[3]-.5);
  }
  if(moved&&campaignOutdoors()){
    gr=topAt(EYE[0],EYE[2],.2,gun.fy);
    if(gun.fy<gr){gun.fy=gr;gun.vy=0;}
    gun.jy=Math.max(0,gun.fy-gr);EYE[1]=gun.fy+gun.h;
  }
  gun.moving=moved?(run?1:crouch||gun.scope?.25:.55):0;
  if(moved)gun.bob+=dt*(run?13:9);
}
function hurtPlayer(n,attacker=null){
  if(s.hp<=0||s.campaign?.victory)return;
  s.hp=Math.max(0,s.hp-n);s.hurt=.4;s.since=0;sound('hurt');look(rand(-.04,.04),-.03);
  if(s.hp>0)return;
  dropFlag();
  if(s.match){
    const match=s.match;
    match.deaths++;
    if(match.mode==='dm'&&attacker==='e')match.score.e++;
    Object.assign(match.player,{x:EYE[0],z:EYE[2],dead:true});dropTeamFlag(match.player);
  }
}
// linha de visão entre um ponto e os olhos do jogador
function los(p){return seg(p,EYE);}
function seg(a,b){
  const v=vs(b,a),l=Math.hypot(...v);
  return l<=.2||raySolids(v.map(x=>x/l),a,l-.2)>=l-.2;
}
const vision=t=>(t.bossProfile?.alcance??(t.type==='sniper'?75:t.type==='knife'?34:t.frontline?51:46))*(gun.h<1.4?.6:1)*(s.hide?(gun.moving?.6:.3):1)*(gun.moving>.8?1.3:1);
function defeatNpc(t,attacker,byPlayer){
  if(t.dead)return;
  t.face=facing(t);t.hp=0;t.dead=1e-3;
  if(t.boss&&(s.campaign?.bunkerEntered||s.campaign?.frontline)&&s.hp>0)s.campaign.victory={time:0,arrived:0};
  if(!s.match)return;
  if(attacker&&attacker!==t.team){
    if(s.match.mode==='dm')s.match.score[attacker]++;
    if(byPlayer){s.match.kills++;s.match.points++;}
  }
  dropTeamFlag(t);
}
function dmgNpc(o,n,attacker=null,byPlayer=false){
  if(o.dead||s.campaign?.victory)return;
  if(o.boss&&attacker){
    n*=!byPlayer?.15:o.vulnerable>0?1.26:o.bossProfile.armadura;
    if(byPlayer)o.lk=[EYE[0],EYE[2]];
  }
  o.hp-=n;o.hurt=.12;if(o.team==='e')o.aware=5;
  if(o.hp<=0)defeatNpc(o,attacker,byPlayer);
}
// escolhe o alvo: o soldado só enxerga o que está no alcance, na linha de visão e (se desatento) no cone de visão
function pick(t,dt){
  const m=muzzle(t),c=[];
  if(t.team==='e'&&!bunkerDarkAt(EYE[0],EYE[2])){const dx=EYE[0]-t.x,dz=EYE[2]-t.z,dist=Math.hypot(dx,dz);
    const range=concealedByBrush(playerBrush())?(gun.moving>0?6.6:4.8):vision(t);
    if(dist<range&&(t.type==='sniper'||t.aware>0||Math.abs(angd(Math.atan2(dx,dz),t.yaw))<1.15)&&los(m))c.push({x:EYE[0],y:EYE[1],z:EYE[2],ref:null,d:dist});}
  for(const o of s.zs){if(!o||o.dead||o.team===t.team)continue;const dist=Math.hypot(o.x-t.x,o.z-t.z);
    const y=1.4*(o.size||1)+o.dy;
    if(dist<45&&seg(m,[o.x,y,o.z]))c.push({x:o.x,y,z:o.z,ref:o,d:dist});}
  c.sort((a,b)=>a.d-b.d);const f=t.boss?c.find(target=>!target.ref)??c[0]:c[0];
  if(f)t.spot=Math.min(1,t.spot+dt/(f.ref?.2:.45));else t.spot=Math.max(0,t.spot-dt);
  t.tg=f&&t.spot>=1?f:null;t.los=!!t.tg;
  if(t.tg){t.aware=5;t.lk=[t.tg.x,t.tg.z];if(t.type==='sniper')t.yaw=Math.atan2(t.tg.x-t.x,t.tg.z-t.z);}
}
function alertPatrol(t){
  if(!t.frontline||t.team!=='e'||!t.tg||t.tg.ref||t.age<(t.nextCall??0))return;
  t.nextCall=t.age+2.4;
  for(const guard of s.zs){
    if(guard===t||guard.dead||guard.team!==t.team||guard.tg||Math.hypot(guard.x-t.x,guard.z-t.z)>25)continue;
    guard.aware=Math.max(guard.aware,3.5);guard.lk=[t.tg.x,t.tg.z];
  }
}
function npcShot(t,dmg,chance,pellets=1){
  const precision=precisionBoss(t);
  if(t.boss&&!precision&&!commandBoss(t))t.shotSide*=-1;
  const m=muzzle(t),T=t.tg,P=!T.ref,dist=Math.hypot(T.x-m[0],T.y-m[1],T.z-m[2]);
  if(t.boss&&!seg(m,[T.x,T.y,T.z]))return;
  t.flash=.07;sound(t.type==='shotgun'?'shotgun':precision||t.type==='sniper'?'sniper':'shot',P?clamp(1.2-dist/45,.2,.7):.15);
  const mv=P?gun.moving*.45+(gun.jy>0?.25:0)+(gun.h<1.4?.15:0):.3;
  const p=clamp(chance*(1-mv)*(P?s.diff.acc:.8)*clamp(1.15-dist/70,.4,1),.04,.95);
  let hit=false;
  for(let i=0;i<pellets;i++){
    const ok=Math.random()<p;if(ok)hit=true;const j=ok?.12:.9;
    fxs.push({a:m,b:[T.x+rand(-j,j),T.y+rand(-j,j)-.1,T.z+rand(-j,j)],life:.09,col:precision?[.65,.9,1]:t.type==='sniper'?[1,.9,.5]:[1,.8,.3],w:precision||t.type==='sniper'?.05:.025});
  }
  if(hit&&dmg>0){if(P)hurtPlayer(dmg*s.diff.dmg,t.team);else dmgNpc(T.ref,dmg*1.3,t.team);}
}
function wander(t){
  if(t.patrol){
    t.patrolIndex=((t.patrolIndex??-1)+1)%t.patrol.length;
    t.wp=t.patrol[t.patrolIndex];t.wT=13;
    return;
  }
  const {home}=t,index=t.team==='e'?1:0,zones=MAPS[curMap].zones;
  const [bx,bz]=zones[index],[ox,oz]=zones[1-index];
  const peers=s.zs.filter(o=>o&&o!==t&&!o.dead&&o.wp);
  const options=s.nav.nodes.filter(node=>{
    const {x,z}=node,homeDistance=Math.hypot(x-home.x,z-home.z);
    return node.region===home.region&&homeDistance>=5&&homeDistance<=15&&Math.hypot(x-t.x,z-t.z)>4&&
      (!t.boss||s.campaign?.frontline?.outdoorBoss||inBunkerArena(x,z))&&
      (s.campaign?inCombatArea(x,z):Math.hypot(x-bx,z-bz)<Math.hypot(x-ox,z-oz)+7);
  });
  const distinct=options.filter(node=>peers.every(o=>Math.hypot(node.x-o.wp[0],node.z-o.wp[1])>4.5));
  const next=chooseRandom(distinct.length?distinct:options)||home;
  t.wp=[next.x,next.z];t.goal=null;t.wT=rand(12,24);
}
function patrolStep(t,goal){
  if(goal!==t.goal){
    t.goal=goal;t.route=routeTo(t.x,t.z,goal[0],goal[1]);t.routeIndex=0;
  }
  let next=t.route[t.routeIndex];
  while(next&&Math.hypot(t.x-next.x,t.z-next.z)<.42)next=t.route[++t.routeIndex];
  return next?[next.x,next.z]:goal;
}
function sniperAI(t,dt){
  const d=s.diff;
  if(t.hurt>0&&(t.state==='aim'||t.state==='peek')){t.state='hide';t.sT=rand(2,3)*d.hide;}
  const goal=t.state==='hide'?0:1;
  t.pk+=Math.sign(goal-t.pk)*Math.min(Math.abs(goal-t.pk),dt*3);
  t.walk=Math.abs(goal-t.pk)>.01;
  t.x=t.hx+(t.px-t.hx)*t.pk;t.z=t.hz+(t.pz-t.hz)*t.pk;t.dy=groundAt(t.x,t.z)-.85*(1-t.pk);
  t.sT-=dt;t.los=false;t.tg=null;
  if(t.state==='hide'){
    if(t.sT<=0){if(t.cv&&hidden(t.x,t.z,t.dy))hideSpot(t,t.cv);t.state='peek';t.age=0;}
  }else if(t.state==='peek'){
    if(t.pk>=.99){t.state='aim';t.sT=d.aim;}
  }else if(t.state==='aim'){
    pick(t,dt);
    if(t.sT<=0){if(t.los)npcShot(t,42,.9);t.state='after';t.sT=.6;}
  }else if(t.state==='after'){
    if(t.sT<=0){t.state='hide';t.sT=rand(2.5,4.5)*d.hide;}
  }
}
function npcAI(t,dt){
  const ty=t.type,d=s.diff,profile=t.bossProfile;
  const enraged=t.boss&&t.hp<t.maxHp/2;
  if(t.boss)t.vulnerable=Math.max(0,t.vulnerable-dt);
  t.flash-=dt;t.cd-=dt;t.hurt=Math.max(0,t.hurt-dt);t.walk=false;t.aware=Math.max(0,t.aware-dt);
  if(ty==='sniper'){if(t.state!=='hide')t.age+=dt;if(t.state!=='aim')t.spot=0;return sniperAI(t,dt);}
  t.age+=dt;pick(t,dt);alertPatrol(t);
  if(t.team==='e'&&s.noise>0&&!t.aware&&Math.hypot(EYE[0]-t.x,EYE[2]-t.z)<t.hearing){
    const near=s.nav.nearest(EYE[0]+rand(-4,4),EYE[2]+rand(-4,4));
    t.aware=rand(1.8,3.4);t.lk=near?[near.x,near.z]:[EYE[0],EYE[2]];
  }
  const tg=t.carry?null:t.tg;let gx,gz;
  if(t.reposition&&(t.cd<=.27||Math.hypot(t.x-t.reposition[0],t.z-t.reposition[1])<.7))t.reposition=null;
  const relocating=t.reposition;
  if(relocating){[gx,gz]=patrolStep(t,relocating);}
  else if(tg){gx=tg.x;gz=tg.z;t.goal=null;}
  else if(s.match){
    const goal=teamBotGoal(t);
    if(!t.goalPoint||Math.hypot(goal[0]-t.goalPoint[0],goal[1]-t.goalPoint[1])>1.8){
      const node=s.nav.nearest(...goal,true);
      t.goalPoint=goal;
      t.teamGoal=node?[node.x,node.z]:goal;
    }
    [gx,gz]=patrolStep(t,t.teamGoal);
  }else if(t.aware>0&&t.lk){[gx,gz]=patrolStep(t,t.lk);}
  else if(t.station){[gx,gz]=patrolStep(t,t.station);}
  else{
    if((t.wT-=dt)<=0||Math.hypot(t.wp[0]-t.x,t.wp[1]-t.z)<.8)wander(t);
    [gx,gz]=patrolStep(t,t.wp);
  }
  const dx=gx-t.x,dz=gz-t.z,dist=Math.hypot(dx,dz)||1,ang=Math.atan2(dx,dz);
  const heading=dist<.2&&!tg?t.stationYaw??ang:ang;
  t.yaw=tg&&!relocating?heading:t.yaw+angd(heading,t.yaw)*Math.min(1,dt*4);
  if(tg&&!relocating){
    if(t.aim>0){t.aim-=dt;if(t.aim<=0){if(ty==='shotgun'){npcShot(t,34*clamp(1.1-dist/10,0,1),.9,5);t.cd=rand(1.5,2.3);}else{t.burst=t.boss?(enraged?profile.rajadaFinal:profile.rajada):d.burst;t.bt=0;}}}
    else if(t.burst>0){t.bt-=dt;if(t.bt<=0){
      npcShot(t,t.boss?profile.dano:6,t.boss?profile.acerto:.55);t.burst--;t.bt=t.boss?(profile.intervalo??.095)*(enraged?.82:1):.13;
      if(t.burst<=0){
        t.cd=t.boss?profile.recarga*(enraged?.9:1):rand(1.4,2.3);
        if(t.boss)t.vulnerable=profile.exposicao;
        if(profile?.postos){
          t.postIndex=((t.postIndex??-1)+1)%profile.postos.length;
          t.reposition=profile.postos[t.postIndex];
        }
      }
    }}
    else if(t.cd<=0){
      if(ty==='rifle'&&dist<(profile?.alcance??38))t.aim=t.boss?profile.aviso*(enraged?.82:1):.35;
      else if(ty==='shotgun'&&dist<9.5)t.aim=.5;
      else if(ty==='knife'&&dist<1.5){t.cd=.8;t.flash=.07;sound('hurt');if(tg.ref)dmgNpc(tg.ref,30,t.team);else hurtPlayer(16*d.dmg,t.team);}
    }
  }else{if(t.boss&&t.burst)t.cd=.72;t.aim=0;t.burst=0;}
  if(t.aim>0){t.gait*=Math.exp(-dt*16);return;}
  const pace=waterDepthAt(t.x,t.z)>0?waterSpeed(riverSurface-t.dy):1;
  const sp=NPC[ty].sp*d.sp*(relocating?1.62:tg||t.carry?1.28:t.aware>0?1.13:.4)*pace;
  let want=tg&&!relocating?(ty==='rifle'?(dist>15?1:dist<9?-1:0):(dist>(ty==='knife'?1.2:3.2)?1:0)):(dist>.42?1:0);
  if(t.burst>0)want=0;
  const st=tg&&!relocating?Math.sin(t.age*(ty==='rifle'?1.1:2.3)+t.ph)*(ty==='rifle'?.8:dist<6?.3:.9):0;
  const vx=(dx/dist*want-dz/dist*st)*sp,vz=(dz/dist*want+dx/dist*st)*sp,ox=t.x,oz=t.z;
  const nx=t.x+vx*dt,nz=t.z+vz*dt;
  const radius=t.boss?.85:.45;
  if(inCombatArea(nx,t.z)&&(!t.boss||s.campaign?.frontline?.outdoorBoss||inBunkerArena(nx,t.z))&&
    canWalkTerrain(t.x,t.z,nx,t.z)&&!collides(nx,t.z,radius))t.x=nx;
  if(inCombatArea(t.x,nz)&&(!t.boss||s.campaign?.frontline?.outdoorBoss||inBunkerArena(t.x,nz))&&
    canWalkTerrain(t.x,t.z,t.x,nz)&&!collides(t.x,nz,radius))t.z=nz;
  const moved=Math.hypot(t.x-ox,t.z-oz);
  t.walk=moved>dt*.3;
  t.step+=moved*(tg?5.0:6.6);
  t.gait+=(clamp(moved/Math.max(.001,dt*3.9),0,1)-t.gait)*Math.min(1,dt*12);
  if(want&&moved<sp*dt*.4){
    t.stk+=dt;
    if(t.stk>.6&&!tg){t.stk=0;t.aware=0;if(t.station)t.goal=null;else wander(t);}
  }else t.stk=0;
}
function turretMuzzle(t){
  return [t.x+Math.sin(t.yaw)*.79,t.y+1.24,t.z+Math.cos(t.yaw)*.79];
}
function updateTurret(t,dt){
  if(t.hp<=0||s.hp<=0)return;
  const profile=turretRules();
  t.flash=Math.max(0,t.flash-dt);t.hit=Math.max(0,(t.hit??0)-dt);t.cool-=dt;
  const dx=EYE[0]-t.x,dz=EYE[2]-t.z,distance=Math.hypot(dx,dz);
  const angle=Math.atan2(dx,dz),turn=angd(angle,t.yaw);
  if(distance>=profile.alcance||Math.abs(angd(angle,t.bearing))>1.76||!seg([t.x,t.y+1.24,t.z],EYE)){
    t.lock=0;
    if(t.rounds){t.rounds=0;t.cool=profile.recarga;}
    return;
  }
  t.yaw+=clamp(turn,-dt*3.9,dt*3.9);
  t.lock=Math.abs(turn)<.30?t.lock+dt:0;
  const origin=turretMuzzle(t);
  if(t.cool>0||t.lock<profile.aviso||!seg(origin,EYE))return;
  if(!t.rounds)t.rounds=profile.rajada;
  t.rounds--;t.flash=.073;
  t.cool=t.rounds?profile.intervalo:profile.recarga;
  fxs.push({a:origin,b:[EYE[0]+rand(-.16,.16),EYE[1]-.23,EYE[2]+rand(-.24,.24)],life:.10,col:[1,.73,.31],w:.035});
  sound('shot',clamp(1.05-distance/62,.24,.68));
  hurtPlayer(profile.dano*s.diff.dmg*(gun.moving>.8?.8:1));
}
function showTurretDestroyed(){
  s.flash={txt:'METRALHADORA DESTRUÍDA',col:baseColor,life:1.25};
}
function damageTurret(t,damage){
  if(t.hp<=0)return false;
  t.hp=Math.max(0,t.hp-damage);
  if(t.hp>0){t.hit=.12;return false;}
  t.flash=t.lock=t.rounds=0;
  const p=[t.x,t.y+1.03,t.z];
  booms.push({p,R:1.1,life:.34});sound('electric',.7);
  for(let i=0;i<21;i++)sparks.push({p:p.slice(),v:[rand(-3,3),rand(.5,4.1),rand(-3,3)],life:rand(.22,.62),c:[1,.62,.23]});
  return true;
}
function explode(p,R,dm){
  booms.push({p:p.slice(),R,life:.45});sound('shotgun',1);s.noise=3;
  for(let i=0;i<30;i++)sparks.push({p:p.slice(),v:[rand(-5,5),rand(0,6),rand(-5,5)],life:rand(.3,.7),c:[1,.55,.1]});
  blastStructures(p,R,dm);
  let turretDestroyed=false;
  for(const turret of activeTurrets()){
    const target=[turret.x,turret.y+1,turret.z],distance=Math.hypot(...vs(target,p));
    if(distance<R&&seg(p,target))turretDestroyed=damageTurret(turret,dm*1.8*(1-distance/R))||turretDestroyed;
  }
  for(const z of s.zs){if(!z||z.dead)continue;const d=Math.hypot(z.x-p[0],.9+z.dy-p[1],z.z-p[2]);
    if(d<R){
      dmgNpc(z,dm*(1-d/R),'a',true);
      if(z.team==='e')z.lk=[EYE[0],EYE[2]];
      if(z.dead){
        if(z.team==='a'){s.fk++;s.flash={txt:'FOGO AMIGO!',col:'#4da3ff',life:.6};}
        else s.flash={txt:'ABATIDO',col:'#ff7a59',life:.45};
      }
    }
  }
  if(turretDestroyed)showTurretDestroyed();
  const d=Math.hypot(EYE[0]-p[0],EYE[1]-p[1],EYE[2]-p[2]);if(d<R&&s.hp>0)hurtPlayer(dm*.5*(1-d/R));
}
function throwG(){const {f}=basis();gun.gcd=2.5;grens.push({p:[EYE[0]+f[0]*.5,EYE[1]-.15+f[1]*.5,EYE[2]+f[2]*.5],v:[f[0]*15,f[1]*15+3,f[2]*15],t:2});}
const inBox=(x,y,z)=>nearbySolids(x,z).find(b=>overlaps(b,x,z,0)&&y<b[1]+b[4]/2&&y>b[1]-b[4]/2);
function tossBunkerDebris(effects,p,direction,type,count){
  const paper=type==='paper',folder=type==='folder';
  for(let i=0;i<count;i++){
    const width=paper?rand(.18,.33):folder?rand(.27,.39):rand(.04,.15),shade=rand(.86,1.05);
    const color=(paper?[.83,.80,.68]:folder?[.64,.50,.31]:[.25,.28,.27]).map(v=>v*shade);
    effects.debris.push({
      p:[p[0],p[1]+i*.006,p[2]],
      v:[direction[0]*1.6+rand(-2,2),rand(.95,paper?3.1:2.85),direction[2]*1.6+rand(-2,2)],
      size:[width,paper?.009:folder?.026:.038,width*(paper?1.34:folder?1.2:.75)],
      color,paper,angle:rand(0,Math.PI*2),tilt:rand(-1,1),spin:rand(-8,8),
      layer:rand(.011,.032),settled:false
    });
  }
  if(effects.debris.length>150)effects.debris.splice(0,effects.debris.length-150);
}
function loosenBunkerPaper(effects,prop,p,direction){
  effects.hit.add(prop);
  const file=prop.type==='file',map=prop.size[0]>1||prop.size[2]>1;
  tossBunkerDebris(effects,p,direction,'paper',file?7:map?9:5);
  if(file)tossBunkerDebris(effects,p,direction,'folder',2);
}
function nudgeBunkerChair(prop,effects,distance){
  const chair=effects.chairs.get(prop),box=chair.box;
  const [x,y,z,w,h,d]=box;
  const heading=Math.atan2(z-EYE[2],x-EYE[0]);
  for(const angle of [heading,heading+.82,heading-.82,heading+1.5,heading-1.5]){
    let endX=x,endZ=z;
    for(let step=.105;step<=distance+.005;step+=.105){
      const nx=x+Math.cos(angle)*step,nz=z+Math.sin(angle)*step;
      if(nearbySolids(nx,nz).some(b=>b!==box&&Math.abs(y-b[1])<(h+b[4])/2-.018&&
        Math.abs(nx-b[0])<(w+b[3])/2+.026&&Math.abs(nz-b[2])<(d+b[5])/2+.026))break;
      endX=nx;endZ=nz;
    }
    if(Math.hypot(endX-x,endZ-z)<.16)continue;
    chair.slide={x,z,endX,endZ,time:0};
    effects.moved.add(prop);
    box[0]=endX;box[2]=endZ;indexSolids();box[0]=x;box[2]=z;
    return;
  }
}
function bunkerBlastDamage(origin,radius,amount){
  const damageAt=point=>{
    const distance=Math.hypot(...vs(point,origin));
    return distance<radius&&seg(origin,point)?amount*(1-distance/radius):0;
  };
  const self=damageAt([EYE[0],gun.fy+gun.h*.62,EYE[2]]);
  if(self>0)hurtPlayer(self);
  for(const t of s.zs){
    if(t.dead)continue;
    const damage=damageAt([t.x,t.dy+.92,t.z]);
    if(damage>0)dmgNpc(t,damage,'a',true);
  }
}
function hitBunkerProp(hit,effects){
  const {target}=hit;
  if(!target&&hit.part!=='miss')return;
  if(target&&effects.hit.has(target))return;
  if(target?.type==='chair'){nudgeBunkerChair(target,effects,.86);return;}
  const direction=vn(vs(EYE,hit.p));
  const impact=va(hit.p,vk(direction,.085));
  const lamp=target?.type==='lamp',server=target?.type==='server';
  const electronic=lamp||bunkerElectronic(target?.type);
  if(electronic){
    effects.hit.add(target);
    const light=bunkerLightByTarget.get(target);
    if(light){
      effects.lightRemaining.set(light.zone,effects.lightRemaining.get(light.zone)-1);
      effects.lightRevision++;
    }
    const count=server?30:lamp?12:18;
    booms.push({p:impact,R:server?1.35:lamp?.55:.87,life:.45});
    sound('electric',server?.9:lamp?.49:.65);
    for(let i=0;i<count;i++){
      sparks.push({p:impact.slice(),v:[rand(-4.6,4.6),rand(-.6,5.1),rand(-4.6,4.6)],
        life:rand(.24,.82),c:i%4===0?[.50,.81,1]:[1,.63,.18]});
    }
    for(let i=0;i<(server?7:lamp?2:4);i++){
      const p=[impact[0]+rand(-.23,.23),impact[1]+rand(.02,.25),impact[2]+rand(-.23,.23)];
      const life=rand(.9,2.2);
      effects.smoke.push({p,life,duration:life,size:rand(.22,.42)});
    }
    if(!lamp)effects.scorch.push({x:impact[0]+direction[0]*.53,z:impact[2]+direction[2]*.53,size:server?1.56:.9,angle:rand(0,6.28)});
    tossBunkerDebris(effects,impact,direction,'fragment',server?9:lamp?5:6);
    bunkerBlastDamage(impact,server?3.45:lamp?1.6:2.65,server?42:lamp?9:29);
  }else if(target)loosenBunkerPaper(effects,target,impact,direction);

  const radius=lamp?.65:electronic?2.0:target?.61:1.04;
  for(const prop of bunkerTargets){
    if((prop.type!=='paper'&&prop.type!=='file')||effects.hit.has(prop))continue;
    const p=[prop.center[0],prop.center[1]+prop.size[1]/2+.03,prop.center[2]];
    if(Math.hypot(...vs(p,impact))>radius||!seg(impact,p))continue;
    loosenBunkerPaper(effects,prop,p,direction);
  }
}
function updateBunkerDebris(effects,dt){
  for(const prop of effects.moved){
    const chair=effects.chairs.get(prop),slide=chair.slide;
    if(!slide)continue;
    slide.time+=dt;
    const t=clamp(slide.time/.24,0,1),ease=1-(1-t)**3;
    chair.box[0]=slide.x+(slide.endX-slide.x)*ease;
    chair.box[2]=slide.z+(slide.endZ-slide.z)*ease;
    if(t===1)chair.slide=null;
  }
  for(const bit of effects.debris){
    if(bit.settled)continue;
    const {p,v,paper,layer}=bit,base=bunkerLevel.floor+layer+bit.size[1]/2;
    const drag=Math.exp(-dt*(paper?1.35:.65));
    v[0]*=drag;v[2]*=drag;v[1]-=(paper?5.6:11)*dt;
    const x=p[0]+v[0]*dt,z=p[2]+v[2]*dt;
    if(inBox(x,p[1],p[2]))v[0]*=-.29;else p[0]=x;
    if(inBox(p[0],p[1],z))v[2]*=-.29;else p[2]=z;
    const y=p[1]+v[1]*dt,obstacle=inBox(p[0],y,p[2]);
    if(y<=base){
      p[1]=base;bit.settled=true;bit.tilt=0;
      continue;
    }
    if(obstacle){
      const down=v[1]<0;
      p[1]=obstacle[1]+(down?1:-1)*(obstacle[4]/2+.017);
      v[1]*=-.28;
      if(down&&v[1]<.22&&Math.hypot(v[0],v[2])<.30){
        bit.settled=true;bit.tilt=0;
      }
    }else p[1]=y;
    bit.angle+=bit.spin*dt*.64;
    bit.tilt+=bit.spin*dt;
  }
  for(let i=effects.smoke.length-1;i>=0;i--){
    const smoke=effects.smoke[i];smoke.life-=dt;
    if(smoke.life<=0)effects.smoke.splice(i,1);
    else smoke.p[1]+=dt*.49;
  }
}
function projUpdate(dt){
  gun.gcd-=dt;
  if(s.campaign?.bunkerEffects)updateBunkerDebris(s.campaign.bunkerEffects,dt);
  for(let i=booms.length-1;i>=0;i--){booms[i].life-=dt;if(booms[i].life<=0)booms.splice(i,1);}
  for(let i=grens.length-1;i>=0;i--){const g=grens[i],p=g.p,v=g.v;g.t-=dt;v[1]-=12*dt;
    const floor=groundAt(p[0],p[2])+.08;
    let ny=p[1]+v[1]*dt;const bx=inBox(p[0],ny,p[2]);
    if(bx){ny=bx[1]+(v[1]<0?1:-1)*(bx[4]/2+.005);v[1]*=-.35;v[0]*=.7;v[2]*=.7;}
    else if(ny<floor){ny=floor;v[1]*=-.35;v[0]*=.7;v[2]*=.7;}
    p[1]=ny;const nx=p[0]+v[0]*dt,nz=p[2]+v[2]*dt;
    if(inBox(nx,p[1],p[2]))v[0]*=-.4;else p[0]=nx;
    if(inBox(p[0],p[1],nz))v[2]*=-.4;else p[2]=nz;
    if(g.t<=0){grens.splice(i,1);explode(p,5,150);}}
}
function update(dt){
  if(s.campaign?.victory){updateVictory(dt);return;}
  if(s.campaign?.climb){updateClimb(dt);return;}
  if(s.hp<=0){
    if(s.flag||s.match){
      s.left=Math.max(0,s.left-dt);s.run=s.dur-s.left;
      if(s.match)updateTeamMode(dt);else updateFlag(dt);
    }else if(s.campaign)s.run+=dt;
    s.dying+=dt;
    if(s.dying>1.2&&!s.pick)showPick();
    gun.h+=(.25-gun.h)*Math.min(1,dt*5);
    gun.jy=gun.vy=0;
    if(!s.campaign?.bunkerEntered)gun.fy=topAt(EYE[0],EYE[2],.2,gun.fy);
    EYE[1]=gun.fy+gun.h;s.hurt=.5;return;
  }
  s.hurt=Math.max(0,s.hurt-dt);s.noise=Math.max(0,s.noise-dt);
  s.since+=dt;if(s.since>6)s.hp=Math.min(100,s.hp+2*dt);
  if(!s.campaign){dt=Math.min(dt,s.left);s.left-=dt;}
  s.run+=dt;
  gun.cool-=dt;gun.flash-=dt;gun.bloom*=Math.exp(-dt*5);projUpdate(dt);
  if(gun.reload>0){
    gun.reload=Math.max(0,gun.reload-dt);
    if(!gun.reload)s.ammo[s.arm]=ARMS[s.arm].mag;
  }
  if((gun.burst>0||gun.fire&&ARMS[s.arm].auto&&(locked||s.mobile))&&gun.cool<=0&&s.hp>0&&!gun.reload)shoot();
  if(s.campaign?.victory){updateVictory(dt);return;}
  if(gun.rescope&&gun.cool<=.12){gun.rescope=false;gun.scope=true;}
  {const rr=gun.rec*(1-Math.exp(-dt*4));gun.rec-=rr;cam.pitch=clamp(cam.pitch-rr,-1.3,1.3);}
  gun.kick*=Math.exp(-dt*(bs()==='sniper'?7:bs()==='shotgun'?9:14));
  gun.z+=((gun.scope?gun.zoom:1)-gun.z)*Math.min(1,dt*18);
  walk(dt);
  for(let zi=0;zi<s.zs.length;zi++){
    const t=s.zs[zi];
    if(t.dead){t.dead+=dt;if(!s.campaign&&t.dead>10)spawn(zi,t.type,t.team);continue;}
    if(s.campaign?.frontline&&!s.campaign.bunkerEntered&&Math.hypot(t.x-EYE[0],t.z-EYE[2])>105)continue;
    npcAI(t,dt);
    if(t.type==='sniper')continue;
    // afasta soldados que ficariam um em cima do outro
    for(const o of s.zs){
      if(o===t||o.dead||o.type==='sniper')continue;
      const ox=t.x-o.x,oz=t.z-o.z,od=Math.hypot(ox,oz)||1e-3;
      if(od<.9){const k=(.9-od)/2,nx=t.x+ox/od*k,nz=t.z+oz/od*k;
        if(inCombatArea(nx,nz)&&(!t.boss||s.campaign?.frontline?.outdoorBoss||inBunkerArena(nx,nz))&&
          canWalkTerrain(t.x,t.z,nx,nz)&&!collides(nx,nz,t.boss?.85:.45)){t.x=nx;t.z=nz;}}
    }
    t.dy=botGroundAt(t.x,t.z);
  }
  updateParticles(dt);
  if(s.flash){s.flash.life-=dt;if(s.flash.life<=0)s.flash=null;}
  if(s.campaign)updateCampaign(dt);else if(s.match)updateTeamMode(dt);else updateFlag(dt);
}
function updateParticles(dt){
  for(let i=fxs.length-1;i>=0;i--){fxs[i].life-=dt;if(fxs[i].life<=0)fxs.splice(i,1);}
  for(let i=sparks.length-1;i>=0;i--){const q=sparks[i];q.life-=dt;q.v[1]-=6*dt;q.p=q.p.map((v,j)=>v+q.v[j]*dt);if(q.life<=0)sparks.splice(i,1);}
}
function resize(){
  const r=cv.getBoundingClientRect(),d=Math.min(1.5,window.devicePixelRatio||1);
  W=r.width||1;H=r.height||1;
  fx.width=Math.round(W*d);fx.height=Math.round(H*d);g.setTransform(d,0,0,d,0,0);
  resizeWorldCanvas();
  redraw=true;
}
function resizeWorldCanvas(){
  const density=Math.min(1.2,window.devicePixelRatio||1)*renderScale;
  cv.width=Math.max(1,Math.round(W*density));cv.height=Math.max(1,Math.round(H*density));
  if(gl&&!graphicsLost)gl.viewport(0,0,cv.width,cv.height);
}
function adaptGraphics(elapsed){
  slowFrames=elapsed>.034?slowFrames+1:Math.max(0,slowFrames-2);
  fastFrames=elapsed<.019?fastFrames+1:0;
  if(slowFrames>=12&&renderScale>.64){
    renderScale=Math.max(.64,renderScale-.12);slowFrames=0;resizeWorldCanvas();
  }else if(fastFrames>=180&&renderScale<1){
    renderScale=Math.min(1,renderScale+.06);fastFrames=0;resizeWorldCanvas();
  }
}
function setGameControlsDisabled(disabled){
  $('start').disabled=$('resume').disabled=disabled;
  if(finalTestButton)finalTestButton.disabled=disabled;
}
cv.addEventListener('webglcontextlost',e=>{
  e.preventDefault();graphicsLost=true;
  if(s)pause();
  $('result').textContent='O navegador interrompeu o WebGL. Aguardando a recuperação dos gráficos.';
  setGameControlsDisabled(true);
});
cv.addEventListener('webglcontextrestored',()=>{
  try{
    graphicsLost=false;boundMesh=null;worldBatches=null;WL=null;
    initGL();resize();setGameControlsDisabled(false);
    $('result').textContent=s?'Gráficos recuperados. Você pode continuar a partida.':'';
  }catch(e){
    graphicsLost=true;$('result').textContent='O navegador não conseguiu recuperar os gráficos 3D.';console.error(e);
  }
});
addEventListener('resize',resize);
function drawBunkerDebris(effects){
  const facingX=Math.sin(cam.yaw),facingZ=-Math.cos(cam.yaw);
  for(const prop of effects.moved){
    const [x,,z]=effects.chairs.get(prop).box;
    if(Math.hypot(x-EYE[0],z-EYE[2])>29)continue;
    const dx=x-prop.center[0],dz=z-prop.center[2];
    for(const [px,y,pz,w,h,d,color,style] of prop.parts)put(bunkerFixtureMesh(style),chain(T(px+dx,y,pz+dz),S(w,h,d)),color,style);
  }
  for(const bit of effects.debris){
    const dx=bit.p[0]-EYE[0],dz=bit.p[2]-EYE[2],distance=dx*dx+dz*dz;
    if(distance>34*34||distance>9&&dx*facingX+dz*facingZ<-.5)continue;
    const model=bit.model||chain(T(...bit.p),Ry(bit.angle),Rx(bit.tilt),S(...bit.size));
    if(bit.settled)bit.model=model;
    put(cube,model,bit.color);
  }
}
function drawFx(){
  gl.enable(gl.BLEND);gl.depthMask(false);
  fxs.forEach(f=>bone(I(),f.a,f.b,f.w,f.col,{glow:1,a:clamp(f.life/.09,.2,1),fog:0}));
  // laser vermelho do sniper enquanto ele mira em você
  s.zs.forEach(t=>{if(t.dead||t.type!=='sniper'||t.state!=='aim'||!t.los||t.tg.ref)return;
    const m=muzzle(t),v=vs(EYE,m),l=Math.hypot(...v),e=va(m,vk(v,(l-.5)/l));
    bone(I(),m,e,.014,[1,.1,.1],{glow:1,a:.6,fog:0});});
  booms.forEach(b=>{const r=b.R*(.3+.7*(1-b.life/.45));put(ball,chain(T(...b.p),S(r,r,r)),[1,.6,.15],{glow:1,a:b.life/.45*.8,fog:0});});
  for(const cloud of s.campaign?.bunkerEffects?.smoke||emptyCell){
    if(Math.hypot(cloud.p[0]-EYE[0],cloud.p[2]-EYE[2])>36)continue;
    const strength=cloud.life/cloud.duration,size=cloud.size*(2.2-strength);
    put(foliage,chain(T(...cloud.p),S(size,size*1.13,size)),[.115,.105,.10],{a:strength*.27,glow:.16});
  }
  gl.depthMask(true);gl.disable(gl.BLEND);
}
function drawFlagSites(){
  if(s?.match){drawTeamSites();return;}
  if(curMap==='campaign'){
    drawCampaignSites();
    return;
  }
  const flag=s?.flag;
  if(s&&!flag)return;
  const [[baseX,baseZ],[enemyX,enemyZ]]=MAPS[curMap].zones;
  const blue=[.25,.71,1];
  const ring={glow:.8};
  put(cyl,chain(T(baseX,.054,baseZ),S(extractionRadius*2,.06,extractionRadius*2)),[.09,.18,.22],{pat:1});
  for(let i=0;i<12;i++){
    const angle=i*Math.PI/6;
    put(cube,chain(T(baseX+Math.sin(angle)*2.22,.1,baseZ+Math.cos(angle)*2.22),Ry(angle),S(.73,.055,.11)),blue,ring);
  }
  if(flag?.carrying)return;
  drawFlag(flag?.x??enemyX,flag?.z??enemyZ);
}
function drawFlag(x,z,gold=[1,.62,.19],lift=0,base=0){
  const steel=[.46,.5,.46],shine=s?.campaign?.bunkerEntered?0:1,ring={glow:.8*shine};
  if(!lift)put(cyl,chain(T(x,base+.06,z),S(1.25,.11,1.25)),[.28,.25,.17],{pat:1});
  const y=base+lift;
  put(cyl,chain(T(x,y+1.43,z),S(.065,2.85,.065)),steel);
  put(foliage,chain(T(x,y+2.89,z),S(.075,.075,.075)),gold,ring);
  for(let i=0;i<7;i++){
    const t=i*.16,wave=clock*5-t*5,amp=t*.23;
    put(cube,chain(T(x+t+.09,y+2.47-t*.1,z+Math.sin(wave)*amp),Ry(Math.cos(wave)*amp),S(.18,.63,.045)),i===5?gold.map(v=>v*.60):gold,{pat:6,glow:.3*shine});
  }
}
function drawFrontlineTurrets(turrets){
  for(const t of turrets){
    if(flagDistance(t.x,t.z)>120)continue;
    const dead=t.hp<=0,dark=dead?[.14,.115,.095]:t.hit>0?[.69,.38,.26]:[.24,.26,.22];
    const frame=chain(T(t.x,t.y,t.z),Ry(t.yaw));
    const draw=(x,y,z,w,h,d,color,mesh=modelMeshes.bevel,rotation=IDENTITY,opts={pat:20})=>{
      put(mesh,chain(frame,T(x,y,z),rotation,S(w,h,d)),color,opts);
    };
    draw(0,.09,0,.94,.18,.91,[.37,.30,.22],modelMeshes.bevel,IDENTITY,{pat:6});
    draw(0,.52,0,.26,.88,.27,dark);
    for(const side of [-1,1])draw(side*.32,.36,.09,.11,.68,.17,dark,modelMeshes.bevel, Rx(side*.22));
    draw(0,dead?.83:1.15,.04,.47,.31,.56,dark,modelMeshes.bevel,dead?Rx(.48):IDENTITY);
    draw(0,dead?.72:1.27,.46,.14,.66,.14,dark,modelMeshes.tube,Rx(dead?1.05:Math.PI/2));
    draw(-.34,.91,.03,.23,.25,.36,dark);
    if(!dead)draw(0,1.13,.34,.16,.08,.017,t.lock>.18?[1,.38,.16]:[.63,.51,.25],modelMeshes.bevel,IDENTITY,{glow:.58});
    if(t.flash>0)draw(0,1.26,.91,.24,.17,.22,[1,.74,.22],foliage,IDENTITY,{glow:1});
  }
}
function drawCampaignSites(){
  const c=s?.campaign;
  drawFrontlineTurrets(activeTurrets());
  if(c?.frontline&&!c.bunkerEntered)for(const [root,state] of c.frontline.structures){
    if(root[7]==='roof'||flagDistance(root[0],root[2])>45)continue;
    for(const {axis,p,remaining} of state.chips.values()){
      const size=.07+(1-remaining/state.strength)*.10;
      box(...p,axis===0?.022:size,.035,axis===2?.022:size,[.26,.18,.14]);
    }
  }
  if(campaignProfile.frenteContinua)return;
  if(c?.bunkerEntered){
    if(c.victory)for(const {x,z} of victoryLamps){
      const y=bunkerLevel.floor;
      box(x,y+.075,z,.66,.15,.62,[.27,.23,.17],{pat:4});
      box(x,y+.65,z,.10,1.15,.10,[.25,.24,.18],{pat:20});
      box(x,y+1.25,z,.48,.25,.36,[.52,.38,.21],{pat:4});
      box(x,y+1.385,z,.41,.065,.31,[1,.76,.42],{glow:1});
    }
    return;
  }
  const open=openCampaign(campaignProfile);
  const climb=c&&campaignStages[c.index].escalada;
  if(climb&&flagDistance(...climb.inicio)<100){
    const [x0,z0]=climb.inicio,[x1,z1]=climb.fim;
    let from=[x0,groundAt(x0,z0)+.25,z0];
    box(x0,from[1]+.34,z0,.12,1.1,.12,[.62,.36,.14],{pat:4});
    for(let i=1;i<=14;i++){
      const a=i/14,x=x0+(x1-x0)*a,z=z0+(z1-z0)*a,to=[x,groundAt(x,z)+.2,z];
      bone(IDENTITY,from,to,.067,[.87,.55,.19],{pat:17});from=to;
    }
    box(x1,from[1]+.24,z1,.16,.86,.16,[.62,.36,.14],{pat:4});
  }
  const task=c&&campaignStages[c.index].tarefa;
  if(task){
    const [x,z]=task.ponto,y=groundAt(x,z);
    const caseColor=[.30,.27,.19],steel=[.22,.24,.20];
    const indicator=c.taskDone?[.36,.79,.47]:[1,.66,.25];
    box(x,y+.38,z,1.12,.76,.86,caseColor,{pat:6});
    if(task.tipo==='documentos'){
      if(!c.taskDone){
        box(x,y+.79,z,.53,.047,.36,[.78,.69,.48]);
        box(x+.05,y+.819,z-.035,.32,.024,.25,[.89,.82,.57]);
      }
    }else{
      box(x,y+1,z,.73,.46,.52,steel,{pat:20});
      box(x-.07,y+1.03,z+.269,.35,.15,.035,indicator,{glow:.9});
      if(task.tipo==='painel'){
        for(const dx of [-.17,0,.17])box(x+dx,y+.91,z+.28,.075,.07,.05,caseColor);
      }else{
        box(x+.26,y+1.53,z,.035,.85,.035,steel);
        if(task.tipo==='baliza')box(x+.26,y+1.99,z,.12,.12,.12,indicator,{glow:.9});
        else for(const offset of [-.18,.18])box(x+.26,y+1.84,z+offset,.54,.033,.033,steel);
      }
    }
  }
  if(Math.abs(EYE[2]-bunkerDoor[2])<115){
    if(!c?.bunkerOpen){
      box(...bunkerDoor.slice(0,7),{pat:4});
      for(const y of [1.2,3.1])box(bunkerDoor[0],y,bunkerDoor[2]+.65,bunkerDoor[3],.29,.16,[.59,.43,.24],{pat:9});
    }
    for(const [i,[x,z]] of bunkerPanels.entries()){
      const color=c?.panels[i]?[.35,.82,.54]:[1,.52,.21];
      const floor=open?groundAt(x,z):0;
      box(x,floor+.70,z,1.27,1.40,.70,[.23,.25,.24],{pat:9});
      box(x,floor+1.14,z+.36,.71,.32,.06,color,{glow:1});
    }
  }
}
const teamTint={a:[.25,.64,1],e:[.95,.31,.22],n:[.76,.74,.58]};
function drawTeamSites(){
  const {flags,zones}=s.match;
  if(flags)for(const team of teams){
    const flag=flags[team];
    if(flag.holder!==s.match.player)drawFlag(...teamFlagPoint(flag),teamTint[team],flag.holder?.65:0);
  }
  if(zones){
    gl.enable(gl.BLEND);gl.depthMask(false);
    for(const zone of zones){
      const color=teamTint[zone.owner||'n'];
      put(cyl,chain(T(zone.x,.055,zone.z),S(zone.r*2,.04,zone.r*2)),color,{glow:.7,a:.21});
      if(zone.progress){
        const width=zone.r*2*Math.abs(zone.progress);
        put(cyl,chain(T(zone.x,.082,zone.z),S(width,.025,width)),teamTint[zone.progress>0?'a':'e'],{glow:1,a:.27});
      }
    }
    gl.depthMask(true);gl.disable(gl.BLEND);
  }
}
function minimapCoords(x,z,width,height,area=bnd){
  return [(x-area[0])/(area[1]-area[0])*width,(z-area[2])/(area[3]-area[2])*height];
}
function buildMinimap(area){
  const image=document.createElement('canvas');
  const scale=260/Math.max(area[1]-area[0],area[3]-area[2]);
  image.width=Math.round((area[1]-area[0])*scale);
  image.height=Math.round((area[3]-area[2])*scale);
  const ctx=image.getContext('2d'),{width,height}=image;
  ctx.fillStyle='#202b25';ctx.fillRect(0,0,width,height);
  if(s?.campaign?.bunkerEntered){
    for(const {bounds:[left,right,back,front],color} of bunkerRooms){
      const [x,z]=minimapCoords(left,back,width,height,area);
      const [endX,endZ]=minimapCoords(right,front,width,height,area);
      ctx.fillStyle='rgb('+color.map(v=>Math.round(v*154)).join(',')+')';
      ctx.fillRect(x,z,endX-x,endZ-z);
    }
    const [x,z]=minimapCoords(-1.25,bunkerLevel.hallTop,width,height,area);
    ctx.fillStyle='#455451';
    ctx.fillRect(x,z,4.5*scale,(bunkerLevel.top-bunkerLevel.hallTop)*scale);
  }
  if(campaignOutdoors()){
    const relief=ctx.createImageData(width,height);
    let at=0;
    for(let row=0;row<height;row++)for(let col=0;col<width;col++){
      const x=area[0]+(area[1]-area[0])*col/width,z=area[2]+(area[3]-area[2])*row/height;
      const altitude=campaignTerrainAt(x,z),depth=waterDepthAt(x,z);
      const tint=Math.max(0,altitude)*5;
      if(depth>0){
        relief.data[at++]=72-depth*9;relief.data[at++]=116-depth*8;relief.data[at++]=119-depth*5;
      }else if(campaignProfile.neve){
        relief.data[at++]=49+tint*.54;relief.data[at++]=61+tint*.64;relief.data[at++]=76+tint*.78;
      }else if(campaignProfile.deserto){
        relief.data[at++]=58+tint;relief.data[at++]=44+tint*.83;relief.data[at++]=28+tint*.65;
      }else{
        relief.data[at++]=30+tint;relief.data[at++]=40+tint;relief.data[at++]=33+tint*.8;
      }
      relief.data[at++]=255;
    }
    ctx.putImageData(relief,0,0);
  }
  ctx.strokeStyle='#ffffff13';
  for(let i=1;i<8;i++){
    ctx.beginPath();ctx.moveTo(i*width/8,0);ctx.lineTo(i*width/8,height);ctx.moveTo(0,i*height/8);ctx.lineTo(width,i*height/8);ctx.stroke();
  }
  ctx.fillStyle='#3d5933';
  for(const [x,z,rx,rz] of activeBrushes()){
    if(x+rx<area[0]||x-rx>area[1]||z+rz<area[2]||z-rz>area[3])continue;
    const [px,pz]=minimapCoords(x,z,width,height,area);
    ctx.beginPath();ctx.ellipse(px,pz,rx*scale,rz*scale,0,0,Math.PI*2);ctx.fill();
  }
  for(const [x,y,z,w,h,d,,kind] of solids){
    if(y-h/2>groundAt(x,z)+.35||kind==='floor'||kind==='ceiling'||kind==='bridgeRail'||kind==='watch'||kind==='rock'||kind==='chair')continue;
    const [left,top]=minimapCoords(x-w/2,z-d/2,width,height,area);
    const [right,bottom]=minimapCoords(x+w/2,z+d/2,width,height,area);
    ctx.fillStyle=kind==='G'?'#d88457':kind==='T'?'#829964':kind==='bridge'?'#b79366':kind==='step'?'#495f62':h>2?'#89968a':'#59665a';
    ctx.fillRect(left,top,Math.max(1,right-left),Math.max(1,bottom-top));
  }
  if(campaignHasRiver()){
    const {x,z,entrance,landing,width:w,depth:d,stairWidth}=campaignStages[0].watchtower;
    const [left,top]=minimapCoords(x-w/2,z-d/2,width,height,area);
    const [right,bottom]=minimapCoords(x+w/2,z+d/2,width,height,area);
    const [stepX,stepTop]=minimapCoords(x-stairWidth/2,landing,width,height,area);
    ctx.fillStyle='#b79366';ctx.fillRect(left,top,right-left,bottom-top);
    ctx.fillStyle='#876b4d';ctx.fillRect(stepX,stepTop,stairWidth*scale,(entrance-landing)*scale);
  }
  return image;
}
function drawMinimap(flag){
  if(W<520)return;
  const c=s.campaign,stage=c&&(c.bunkerEntered?bunkerLevel:campaignStages[c.index]);
  const area=c?.bunkerEntered?[-37,39,bunkerLevel.bottom-2,bunkerLevel.top+2]:stage?[-70,70,stage.bottom-4,stage.top+4]:bnd;
  if(!mapImage)mapImage=buildMinimap(area);
  const size=stage?(W<850?133:172):(W<850?102:142),factor=size/Math.max(mapImage.width,mapImage.height);
  const width=mapImage.width*factor,height=mapImage.height*factor;
  const left=W-width-17,top=19;
  g.fillStyle='#0e1713e8';g.fillRect(left-5,top-5,width+10,height+29);
  g.drawImage(mapImage,left,top,width,height);
  const point=(x,z)=>{const p=minimapCoords(x,z,width,height,area);return [left+clamp(p[0],0,width),top+clamp(p[1],0,height)];};
  const dotAt=(x,z,r,color)=>{
    const [px,py]=point(x,z);g.fillStyle=color;g.beginPath();g.arc(px,py,r,0,Math.PI*2);g.fill();
  };
  if(stage){
    const saved=c.frontline?.checkpoint;
    dotAt(...(!c.bunkerEntered&&saved?.index===c.index?saved.position:stage.checkpoint),3.2,baseColor);
    if(!c.victory)for(const t of activeTurrets())if(t.hp>0&&flagDistance(t.x,t.z)<43)dotAt(t.x,t.z,3.1,'#ff9251');
    if(c.victory){
      for(const t of s.zs)if(t.team==='a'&&!t.dead)dotAt(t.x,t.z,2.6,baseColor);
    }else if(c.frontline?.outdoorBoss){
      const boss=c.frontline.boss;
      dotAt(boss.x,boss.z,4,flagColor);
    }else if(pendingClimb()){
      dotAt(...stage.escalada.inicio,4.3,flagColor);
    }else if(c.clear&&stage.exit!==undefined){
      dotAt(stage.exit,stage.bottom,4.3,flagColor);
    }else if(pendingSectorTask()){
      dotAt(...stage.tarefa.ponto,4.3,flagColor);
    }else if(c.index===campaignStages.length-1&&!c.bunkerEntered){
      if(c.bunkerOpen)dotAt(bunkerDoor[0],bunkerDoor[2],4.3,flagColor);
      else for(const [i,panel] of bunkerPanels.entries())if(!c.panels[i])dotAt(...panel,3.6,flagColor);
    }else{
      const pingAll=campaignRemaining()<=2;
      for(const t of s.zs)if(t.team==='e'&&!t.dead&&!bunkerDarkAt(t.x,t.z)&&(!t.boss||EYE[2]<bunkerLevel.arenaFront)&&(pingAll||flagDistance(t.x,t.z)<40))dotAt(t.x,t.z,2.2,'#f27b63');
    }
  }else if(s.match){
    if(s.match.flags)for(const team of teams)dotAt(...teamFlagPoint(s.match.flags[team]),4.5,team==='a'?baseColor:'#f58d70');
    if(s.match.zones)for(const zone of s.match.zones)dotAt(zone.x,zone.z,4,zone.owner==='a'?baseColor:zone.owner==='e'?'#f58d70':flagColor);
  }else{
    const [baseX,baseZ]=MAPS[curMap].zones[0];
    dotAt(baseX,baseZ,4.5,baseColor);
    if(!flag.carrying)dotAt(flag.x,flag.z,4.5,flagColor);
  }
  const [x,y]=point(EYE[0],EYE[2]);
  g.save();g.translate(x,y);g.rotate(cam.yaw);
  g.beginPath();g.moveTo(0,-5);g.lineTo(4,4);g.lineTo(0,2);g.lineTo(-4,4);g.closePath();g.fillStyle='#fff';g.fill();g.restore();
  g.fillStyle='#e9ede5';g.textAlign='left';g.font='600 10px system-ui';
  const name=c?.bunkerEntered?campaignBunkerName():stage?.name??MAPS[curMap].name;
  g.fillText(name,left,top+height+15,width);
}
function drawObjective(text){
  const flag=s.flag,[x,z]=flag.carrying?MAPS[curMap].zones[0]:[flag.x,flag.z];
  const color=flag.carrying?baseColor:flagColor;
  marker(text,x,z,flag.carrying?'EXTRAÇÃO':flag.returnIn>0?'RECUPERAR BANDEIRA':'BANDEIRA',color);
  if(canTakeFlag())text('[ E ]  PEGAR BANDEIRA',W/2,H/2+76,color,'800 15px system-ui');
  drawMinimap(flag);
}
function marker(text,x,z,title,color){
  const angle=angd(Math.atan2(x-EYE[0],EYE[2]-z),cam.yaw);
  const label=title+'  ·  '+Math.ceil(flagDistance(x,z))+' m';
  g.font='700 12px system-ui';
  const width=g.measureText(label).width+50,left=(W-width)/2;
  g.fillStyle='#101914e6';g.fillRect(left,15,width,30);
  g.fillStyle=color;g.fillRect(left,44,width,1);
  g.save();g.translate(left+16,30);g.rotate(angle);
  g.beginPath();g.moveTo(0,-6);g.lineTo(5,4);g.lineTo(0,2);g.lineTo(-5,4);g.closePath();g.fill();g.restore();
  text(label,W/2+8,34,color,'700 12px system-ui');
}
function drawCampaignObjective(text){
  const c=s.campaign,stage=c.bunkerEntered?bunkerLevel:campaignStages[c.index],remaining=campaignRemaining();
  if(c.victory){
    const {time,arrived,squad}=c.victory,large=time<4;
    const y=large?H*.24:26;
    text('VITÓRIA',W/2,y,'#ffcc73',large?'900 48px system-ui':'850 20px system-ui');
    const status=!arrived?campaignBossTitle()+' derrotado · Aliados a caminho':arrived<squad.length?(c.frontline?'Aliados chegando':'Aliados chegando ao salão'):campaignProfile.nome+' concluída';
    text(status,W/2,y+(large?31:23),'#fff0cd','700 13px system-ui');
    drawMinimap();
    return;
  }
  if(c.frontline?.outdoorBoss){
    const boss=c.frontline.boss,distance=flagDistance(boss.x,boss.z);
    marker(text,boss.x,boss.z,campaignBossName().toUpperCase(),flagColor);
    if(c.frontline.turrets.some(t=>t.lock>.16))text('METRALHADORA MIRANDO · BUSQUE COBERTURA',W/2,65,'#ffc077','800 12px system-ui');
    if(distance<47){
      const w=Math.min(260,W*.50),x=(W-w)/2;
      g.fillStyle='#151b15';g.fillRect(x-2,85,w+4,10);
      g.fillStyle='#dc784a';g.fillRect(x,87,w*clamp(boss.hp/boss.maxHp,0,1),6);
      text(boss.aim>0?'CORONEL PREPARANDO RAJADA':boss.vulnerable>0?'BLINDAGEM EXPOSTA':'BLINDAGEM ATIVA',W/2,113,'#ffc68d','750 12px system-ui');
    }
    if(c.notice>0){
      text(stage.name.toUpperCase(),W/2,H*.22,'#fff0cc','800 20px system-ui');
      text(c.frontline.checkpointNotice>0?'PONTO DE CONTROLE SALVO':stage.brief,W/2,H*.22+23,'#fff0cc',W<600?'650 11px system-ui':'650 13px system-ui');
    }
    drawMinimap();
    return;
  }
  const boss=s.zs.find(t=>t.boss&&!t.dead);
  const task=pendingSectorTask(remaining),climb=pendingClimb();
  if(activeTurrets().some(t=>t.lock>.16))text('METRALHADORA MIRANDO · BUSQUE COBERTURA',W/2,65,'#ffc077','800 12px system-ui');
  if(descendingBunker()){
    marker(text,...bunkerLevel.hallEntry,'DESÇA A ESCADARIA',baseColor);
  }else if(climb){
    if(c.climb)text('ESCALANDO A ENCOSTA',W/2,34,'#f3bc60','750 13px system-ui');
    else{
      marker(text,...climb.inicio,'CORDA DA ESCALADA',flagColor);
      if(flagDistance(...climb.inicio)<2.7)text(s.mobile?'Toque em Interagir':'[ E ]  ESCALAR',W/2,H/2+76,flagColor,'800 15px system-ui');
    }
  }else if(c.clear&&stage.exit!==undefined){
    marker(text,stage.exit,stage.bottom,'PRÓXIMO SETOR',baseColor);
  }else if(task){
    marker(text,...task.ponto,task.acao.toUpperCase(),flagColor);
    if(canUseSectorTask(task))text(s.mobile?'Toque em Interagir':'[ E ]  '+task.acao.toUpperCase(),W/2,H/2+76,flagColor,'800 15px system-ui');
  }else if(c.index===campaignStages.length-1&&!c.bunkerOpen&&!c.bunkerEntered){
    const [x,z]=bunkerPanels.filter((_,i)=>!c.panels[i]).sort((a,b)=>flagDistance(...a)-flagDistance(...b))[0];
    marker(text,x,z,'PAINEL DO BUNKER',flagColor);
    if(flagDistance(x,z)<2.3)text(s.mobile?'Toque em Interagir':'[ E ]  ACIONAR PAINEL',W/2,H/2+76,flagColor,'800 15px system-ui');
  }else if(c.bunkerOpen&&!c.bunkerEntered){
    marker(text,bunkerDoor[0],bunkerDoor[2],'ENTRADA DO BUNKER',baseColor);
  }else if(c.bunkerEntered&&boss){
    text((EYE[2]>=bunkerLevel.arenaFront?'ENCONTRE O SALÃO DO ':'DERROTE O ')+campaignBossTitle().toUpperCase(),W/2,34,'#f3bc60','750 13px system-ui');
  }else if(remaining<=2){
    let closest=null,distance=Infinity;
    for(const t of s.zs)if(t.team==='e'&&!t.dead){
      const d=flagDistance(t.x,t.z);
      if(d<distance){closest=t;distance=d;}
    }
    if(closest)marker(text,closest.x,closest.z,'INIMIGO RESTANTE','#f58d70');
  }else if(!c.bunkerEntered)text('ELIMINE A GUARDA DO SETOR',W/2,34,'#f3bc60','750 13px system-ui');
  const chapter=c.bunkerEntered?campaignLength-1:c.index;
  for(let i=0;i<campaignLength;i++){
    g.fillStyle=i<chapter?'#77d6ff':i===chapter?'#f3bc60':'#cad4c555';
    g.fillRect(W/2-campaignLength*12+i*24,49,21,3);
  }
  if(boss&&EYE[2]<bunkerLevel.arenaFront){
    const w=Math.min(260,W*.50),x=(W-w)/2;
    text(campaignBossName().toUpperCase(),W/2,84,'#ffc68d','800 14px system-ui');
    g.fillStyle='#121916e0';g.fillRect(x-2,90,w+4,10);
    g.fillStyle='#d76d40';g.fillRect(x,92,w*clamp(boss.hp/boss.maxHp,0,1),6);
    if(boss.aim>0)text(precisionBoss(boss)?'TIRO DE PRECISÃO · BUSQUE COBERTURA':'RAJADA DUPLA · BUSQUE COBERTURA',W/2,117,'#ffc68d','750 12px system-ui');
    else text(boss.vulnerable>0?(precisionBoss(boss)?'RIFLE EM RECARGA':'ARMAS SUPERAQUECIDAS'):'BLINDAGEM ATIVA',W/2,117,'#ffc68d','750 12px system-ui');
  }
  if(c.notice>0){
    const label=c.wave&&!c.bunkerEntered?'Reforços inimigos · Onda '+(c.wave+1):'FASE '+(chapter+1)+'  /  '+(c.bunkerEntered?campaignBunkerName():stage.name).toUpperCase();
    text(label,W/2,H*.24,'#f3f0e6',W<600?'750 15px system-ui':'800 22px system-ui');
    if(!c.bunkerEntered&&c.frontline?.checkpointNotice>0)text('PONTO DE CONTROLE SALVO',W/2,H*.24+25,'#ffeed0','700 13px system-ui');
    else if(!c.bunkerEntered&&!c.wave&&stage.brief)text(stage.brief,W/2,H*.24+25,'#ffeed0',W<600?'650 11px system-ui':'650 14px system-ui');
  }
  drawMinimap();
}
function drawTeamObjective(text){
  const {mode,flags,zones,notice,player}=s.match;
  const info=TEAM_MODES[mode];
  if(flags){
    const target=player.carry?flags.a.home:teamFlagPoint(flags.e);
    marker(text,...target,player.carry?'VOLTE À BASE AZUL':'BANDEIRA VERMELHA',player.carry?baseColor:'#f58d70');
  }else text('META · '+info.goal+' '+info.unit,W/2,34,flagColor,'750 13px system-ui');
  if(zones)zones.forEach((zone,i)=>{
    const x=W/2+(i-1)*31;
    const color=zone.owner==='a'?baseColor:zone.owner==='e'?'#f58d70':flagColor;
    text(zone.name,x,57,color,'800 14px system-ui');
    g.fillStyle=color;g.fillRect(x-10,60,20*Math.abs(zone.progress),2);
  });
  if(notice)text(notice.message,W/2,108,notice.color,W<650?'750 13px system-ui':'750 16px system-ui');
  drawMinimap();
}
function drawHudText(label,x,y,color,font,align='center'){
  g.font=font;g.textAlign=align;g.lineWidth=3;g.strokeStyle='#000b';g.strokeText(label,x,y);
  g.fillStyle=color;g.fillText(label,x,y);
}
function drawAmmoStatus(showZoom=false){
  const a=ARMS[s.arm],rounds=a.mag?' · '+(gun.reload?'Recarregando':ammo()+'/'+a.mag):'';
  drawHudText(a.name+rounds+(showZoom?' · '+gun.zoom+'x':''),W-16,H-18,'#fff','700 16px system-ui','right');
}
function drawHealthStatus(){
  const width=Math.min(260,W*.5),x=W/2-width/2,y=H-48,health=clamp(s.hp/100,0,1);
  g.fillStyle='#000b';g.fillRect(x-2,y-2,width+4,18);
  g.fillStyle=health>.5?'#4cd964':health>.25?'#ffb020':'#ff3b30';g.fillRect(x,y,width*health,14);
  drawHudText('Vida '+Math.ceil(s.hp),W/2,y-6,'#fff','700 13px system-ui');
  return y;
}
function drawSnowfall(){
  g.fillStyle='#e1f2fc98';
  for(let i=0;i<86;i++){
    const speed=(i%5+1)*.007,offset=clock*speed;
    const x=W*((i*.619+offset*1.7)%1),y=H*((i*.417+offset)%1);
    const size=.8+i%4*.32;
    g.fillRect(x,y,size*1.6,size);
  }
}
function draw(){
  g.clearRect(0,0,W,H);
  if(!gl)return;
  const underground=!!s?.campaign?.bunkerEntered;
  const dark=underground&&bunkerDarkAt(EYE[0],EYE[2]);
  const atmosphere=underground?[0,0,0]:MAPS[curMap].atmosphere||defaultAtmosphere;
  gl.clearColor(...atmosphere,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  gl.uniform3fv(U.uEye,EYE);
  gl.uniform1f(U.uTime,clock);
  gl.uniform3fv(U.uAtmosphere,atmosphere);gl.uniform1f(U.uUnderground,underground?1:0);
  const snow=campaignOutdoors()&&campaignProfile.neve;
  gl.uniform1f(U.uBiome,snow?2:campaignOutdoors()&&campaignProfile.deserto?1:0);
  const VP=mul(persp(fovY(),W/H,.15,170),view());gl.uniformMatrix4fv(U.uVP,false,VP);
  if(!underground){
    gl.depthMask(false);put(ball,chain(T(...EYE),S(100,100,100)),[1,1,1],{pat:3,fog:0});gl.depthMask(true);
  }else updateBunkerLightMap(s.campaign.bunkerEffects);
  if(campaignOutdoors()&&(Math.abs(EYE[0])>terrainRight-45||EYE[2]>terrainMaxZ-45||EYE[2]<terrainMinZ+45)){
    box(EYE[0],terrainFloor-.505,EYE[2],350,1,350,campaignStages[s?.campaign?.index??0].ground,{pat:5,soil:.85});
  }
  drawWorld();
  if(underground)drawBunkerDebris(s.campaign.bunkerEffects);
  drawFlagSites();
  if(s){
    const {f}=basis();
    for(const t of s.zs){
      const dx=t.x-EYE[0],dz=t.z-EYE[2],dist=Math.hypot(dx,dz);
      if(dist>120||dist>5&&dx*f[0]+dz*f[2]<dist*.27)continue;
      drawShadow(t);drawBot(t);
    }
    grens.forEach(q=>box(...q.p,.14,.14,.14,[.2,.3,.15]));
    sparks.forEach(q=>{const size=q.scale??.05;box(...q.p,size,size,size,q.c,q.scale?{}:{glow:1});});drawFx();
  }
  const victory=s?.campaign?.victory,climb=s?.campaign?.climb;
  if(!victory&&!climb)drawGun();
  if(snow)drawSnowfall();
  if(!s)return;
  const cx=W/2,cy=H/2,sniper=bs()==='sniper';
  const sa=sniper?clamp((gun.z-1)/(gun.zoom-1)*1.8,0,1):0;
  if(victory||climb||dark){
    g.fillStyle='#bfd3cf';g.fillRect(cx-.75,cy-.75,1.5,1.5);
  }else if(sniper&&sa>.02){
    g.globalAlpha=sa;const R=Math.min(W,H)*.46;
    g.fillStyle='#000';g.beginPath();g.rect(0,0,W,H);g.arc(cx,cy,R,0,Math.PI*2,true);g.fill();
    const sh=g.createRadialGradient(cx,cy,R*.75,cx,cy,R);sh.addColorStop(0,'#0000');sh.addColorStop(1,'#000d');
    g.fillStyle=sh;g.beginPath();g.arc(cx,cy,R,0,Math.PI*2);g.fill();
    g.strokeStyle='#000';g.fillStyle='#000';
    [[1,0],[-1,0],[0,1],[0,-1]].forEach(([a,b])=>{
      g.lineWidth=1;g.beginPath();g.moveTo(cx,cy);g.lineTo(cx+a*R,cy+b*R);g.stroke();
      g.lineWidth=4;g.beginPath();g.moveTo(cx+a*R*.55,cy+b*R*.55);g.lineTo(cx+a*R,cy+b*R);g.stroke();
      for(let i=1;i<5;i++){g.beginPath();g.arc(cx+a*R*.1*i,cy+b*R*.1*i,2,0,7);g.fill();}
    });
    g.fillStyle='#f33';g.beginPath();g.arc(cx,cy,1.8,0,7);g.fill();g.globalAlpha=1;
  }else if(!sniper){
    const gap=4+gun.kick*7+gun.moving*8;
    const lines=(w,c)=>{g.strokeStyle=c;g.lineWidth=w;g.beginPath();
      [[1,0],[-1,0],[0,1],[0,-1]].forEach(([a,b])=>{g.moveTo(cx+a*gap,cy+b*gap);g.lineTo(cx+a*(gap+6),cy+b*(gap+6));});g.stroke();};
    lines(4,'#000a');lines(2,'#5dffb0');
  }else{g.fillStyle='#fff9';g.beginPath();g.arc(cx,cy,1.5,0,7);g.fill();}
  if(!climb&&!victory&&sniper&&gun.cool>0&&!gun.scope){g.strokeStyle='#ffb020';g.lineWidth=2;g.beginPath();g.arc(cx,cy,16,-1.5708,-1.5708+6.2832*(1-gun.cool/1.25));g.stroke();}
  const text=drawHudText;
  if(s.flash){
    text(s.flash.txt,cx,cy-30-(.45-s.flash.life)*30,s.flash.col,'700 16px system-ui');
    g.strokeStyle=s.flash.col;g.lineWidth=2;g.beginPath();
    [[1,1],[-1,1],[1,-1],[-1,-1]].forEach(([a,b])=>{g.moveTo(cx+a*7,cy+b*7);g.lineTo(cx+a*14,cy+b*14);});g.stroke();
  }
  if(!victory&&!climb)drawAmmoStatus(sniper&&gun.scope);
  const interaction=s.flag?'  ·  E pegar bandeira':s.campaign&&!s.campaign.frontline?.outdoorBoss?'  ·  E interagir':'';
  const quickSlot=s.mobile||victory?'':'  ·  4 sniper';
  if(W>720)text('WASD mover  ·  SHIFT correr'+interaction+quickSlot+'  ·  ESC pausar',16,H-18,'#fffc','12px system-ui','left');
  if(s.hurt>0){
    const rg=g.createRadialGradient(cx,cy,Math.min(W,H)*.25,cx,cy,Math.hypot(W,H)*.55);
    rg.addColorStop(0,'rgba(200,0,0,0)');rg.addColorStop(1,'rgba(200,0,0,'+Math.min(.6,s.hurt*1.6)+')');
    g.fillStyle=rg;g.fillRect(0,0,W,H);
  }
  for(const zb of s.zs){
  if(s.campaign?.frontline?.outdoorBoss&&zb.team==='e')continue;
  if(!victory&&!zb.dead&&!dark&&!bunkerDarkAt(zb.x,zb.z)){
    const wy=(headY()+headR()+.25)*(zb.size||1)+zb.dy,cw=VP[3]*zb.x+VP[7]*wy+VP[11]*zb.z+VP[15];
    if(cw>.2){
      const sx=((VP[0]*zb.x+VP[4]*wy+VP[8]*zb.z+VP[12])/cw*.5+.5)*W,sy=(1-((VP[1]*zb.x+VP[5]*wy+VP[9]*zb.z+VP[13])/cw*.5+.5))*H;
      if(sx<0||sx>W||sy<0||sy>H||hidden(zb.x,zb.z,zb.dy))continue;
      const zw=clamp(.8*H/2/(Math.tan(fovY()/2)*cw),30,140),zf=clamp(zb.hp/(zb.maxHp||100),0,1);
      g.fillStyle='#000b';g.fillRect(sx-zw/2-1,sy-4,zw+2,8);
      g.fillStyle=zb.team==='a'?'#4da3ff':'#ff4d3d';g.fillRect(sx-zw/2,sy-3,zw*zf,6);
      text(zb.team==='a'?'AMIGO':zb.boss?campaignBossTitle().toUpperCase():NPC[zb.type].name,sx,sy-9,zb.team==='a'?'#9cd0ff':'#fff','700 11px system-ui');
      if(zb.team==='e'&&zb.spot>0)text(zb.spot>=1?'!':'?',sx,sy-24,zb.spot>=1?'#ff3b30':'#ffd400','700 18px system-ui');
    }
  }
  }
  if(s.zs.some(t=>t&&!t.dead&&t.type==='sniper'&&t.state==='aim'&&t.los&&!t.tg.ref))text('⚠ SNIPER MIRANDO EM VOCÊ',cx,64,'#ff3b30','700 18px system-ui');
  const py=drawHealthStatus();
  const brush=playerBrush();
  const depth=waterDepthAt(EYE[0],EYE[2]),immersion=depth>0?riverSurface-gun.fy:0;
  if(brush){
    const status=concealedByBrush(brush)?'OCULTO NO MATAGAL':s.noise>0?'POSIÇÃO DENUNCIADA':'AGACHE PARA SE OCULTAR';
    text(status,cx,py-24,s.noise>0?'#f4ad73':'#d3ed93','750 13px system-ui');
  }
  else if(immersion>.1&&s.hp>0)text(immersion>.95&&depth>swimDepth?'NADANDO':'NA ÁGUA',cx,py-24,'#a2e2ed','750 13px system-ui');
  else if(s.hide)text('ESCONDIDO',cx,92,'#7dd3fc','700 14px system-ui');
  else if(s.hp>0&&crouching())text('AGACHADO',cx,py-24,'#7dd3fc','700 13px system-ui');
  if(s.hp<=0)text('VOCÊ MORREU',cx,cy,'#ff3b30','700 42px system-ui');
  if(s.campaign){if(victory||!dark)drawCampaignObjective(text);}else if(s.match)drawTeamObjective(text);else if(s.flag)drawObjective(text);
  if(!locked&&!s.mobile&&!s.paused&&!s.pick)text('Clique no cenário para mirar',cx,s.campaign?70:s.flag?61:30,'#ffb020','700 14px system-ui');
}
function preview(){
  if(isCampaignPage)selectCampaign(campaignChoice.value);
  setMap(selectedMap());
  const [x,y,z,yaw,pitch]=MAPS[curMap].preview;
  EYE.splice(0,3,x,y,z);cam.yaw=yaw;cam.pitch=pitch;gun.z=1;resize();
}
function briefing(){
  if(isCampaignPage){
    const selected=campaignCatalog[campaignChoice.value];
    $('briefTitle').textContent=selected.nome;
    $('briefText').textContent=selected.briefing;
    $('start').textContent='Iniciar campanha';
    return;
  }
  const mode=gameTypeSelect.value,mission=mode==='flag',map=MAPS[selectedMap()];
  const game=TEAM_MODES[mode];
  if(game){
    $('briefTitle').textContent=game.name;$('briefText').textContent=game.brief+' '+map.brief;
    $('start').textContent='Iniciar partida';
    return;
  }
  $('briefTitle').textContent=mission?'Operação Bandeira':'Treino livre';
  $('briefText').textContent=(mission?'Capture a bandeira inimiga com E e volte à base azul antes que o tempo acabe. ':'Pratique a mira e tente bater seu recorde de headshots. ')+map.brief;
  $('start').textContent=mission?'Iniciar missão':'Iniciar treino';
}
if(isCampaignPage){
  for(const [id,{nome}] of Object.entries(campaignCatalog))campaignChoice.add(new Option(nome,id));
  campaignChoice.onchange=()=>{briefing();if(!s&&gl&&!graphicsLost)preview();};
}else{
  for(const id of gameData.mapas.ordem)if(id!=='campaign')mapSelect.add(new Option(MAPS[id].name,id));
  gameTypeSelect.add(new Option('Bandeira solo','flag'));
  for(const [id,{name}] of Object.entries(TEAM_MODES))gameTypeSelect.add(new Option(name,id));
  gameTypeSelect.add(new Option('Treino livre','training'));
  mapSelect.onchange=()=>{briefing();if(!s&&gl)preview();};
  gameTypeSelect.onchange=briefing;
}
briefing();
let last=performance.now();
function loop(now){
  const elapsed=(now-last)/1000,dt=Math.min(elapsed,.05);last=now;
  if(!graphicsLost){
    try{
      const active=s&&!s.paused&&!s.pick;
      if(active){
        adaptGraphics(elapsed);clock+=dt;update(dt);hud();tickSoundscape();
        if(!s.campaign&&(s.won||s.left<=0))finish();
      }
      if(active||redraw){draw();redraw=false;}
    }catch(e){
      console.error(e);
      if(s)pause();
      $('result').textContent='A partida foi pausada após um erro. Tente continuar ou iniciar outra partida.';
      redraw=false;
    }
  }
  requestAnimationFrame(loop);
}
try{if(!gl)throw new Error('sem WebGL');initGL();preview();setGameControlsDisabled(false);requestAnimationFrame(loop);}
catch(e){$('result').textContent='Este navegador não conseguiu iniciar os gráficos 3D (WebGL).';setGameControlsDisabled(true);console.error(e);}
for(const id of ['music','ambience','sound'])$(id).onchange=syncSoundscape;
$('start').onclick=()=>start();
if(finalTestButton)finalTestButton.onclick=()=>start(true);
$('infoBtn').onclick=()=>{$('info').hidden=!$('info').hidden;};$('pickX').onclick=()=>closePick();$('gear').onclick=()=>{$('cfg').hidden=!$('cfg').hidden;};
for(const category of weaponCategories){
  const title=document.createElement('p');title.className='ct';
  title.textContent=category.nome+(category.secundaria?' · arma 2':' · arma 1');
  $('pickBtns').appendChild(title);
  const buttons=document.createElement('div');buttons.className='pg';
  for(const {id,nome,icone} of category.armas){
    const button=document.createElement('button');button.className='wb';button.type='button';
    const image=document.createElement('img');image.src=`imagens/icones/${icone}.svg`;image.alt='';
    const label=document.createElement('span');label.textContent=nome;
    button.append(image,label);buttons.appendChild(button);button.onclick=()=>choose(id);
    if(!category.secundaria)$('weapon').add(new Option(nome,id));
  }
  $('pickBtns').appendChild(buttons);
}
$('weapon').value='ak47';
$('platform').value=matchMedia('(pointer: coarse)').matches?'touch':'desktop';
$('resume').onclick=go;
if(endVictoryButton)endVictoryButton.onclick=()=>{
  if(!s?.campaign?.victory)return;
  if(!s.campaign.victory.squad)enterVictory();
  finish();
};
$('sens').oninput=e=>$('sensV').textContent=(+e.target.value).toFixed(2);
$('fov').oninput=e=>{$('fovV').textContent=e.target.value;redraw=true;};
