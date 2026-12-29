// await __gridDepth.part();
// await __gridDepth.assembly();
const root=new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/,'');await import(`${root}tests/e2e/phase2-assembly.js?`+Date.now());
const H=window.__ui2,{store}=H,B=await import(`${root}tests/phase1/builders.ts`),io=await import(`${root}packages/io/src/index.ts`),THREE=await import(`${root}node_modules/three/build/three.module.js`);
const M=window.__gridDepth={},state=()=>store.getState(),v=()=>store.viewer,must=(x,why)=>{if(!x)throw Error(why);};
async function setup(){H.ready();store.setOptions({modelGrid:true});if(state().recovery)store.discardRecovery();await H.project({});const d=B.build(B.sketch('s',{kind:'datum',name:'plane:top'},B.circle('c',0,0,20)),B.extrude('e','s','boss',{type:'midPlane',depth:'20'}));await H.writeAt('空間網格.3dbx',await io.writePartFile(d));await H.open('空間網格.3dbx');await H.settle();v().setView('iso');await H.wait(120);}
async function pixels(){const blob=await v().snapshot();must(blob?.size>0,'real WebGL PNG');const im=await createImageBitmap(blob),c=document.createElement('canvas');c.width=im.width;c.height=im.height;const ctx=c.getContext('2d');ctx.drawImage(im,0,0);im.close();return{width:c.width,height:c.height,data:ctx.getImageData(0,0,c.width,c.height).data};}
function difference(a,b,p){const r=H.rect(),x=(p[0]-r.left)*a.width/r.width,y=(p[1]-r.top)*a.height/r.height;let change=0;for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++){const ix=Math.round(x)+dx,iy=Math.round(y)+dy;if(ix<0||iy<0||ix>=a.width||iy>=a.height)continue;const k=(iy*a.width+ix)*4;for(let c=0;c<3;c++)change=Math.max(change,Math.abs(a.data[k+c]-b.data[k+c]));}return change;}
/** Points of the drawn grid lines on screen: well inside the model's picture (in front of its surface or behind it), or well outside it. */
function samples(meshes){
 const front=[],behind=[],outside=[],r=H.rect(),caster=new THREE.Raycaster();
 const hit=(x,y)=>{const ray=v().rayAt(x,y);caster.set(ray.origin,ray.direction);return{ray,at:caster.intersectObjects(meshes,false).find(h=>!v().clip.some(plane=>plane.distanceToPoint(h.point)<0))};};
 for(const child of v().gridGroup.children){if(child.material.opacity<.2)continue;const p=child.geometry.getAttribute('position').array;for(let i=0;i<p.length;i+=6)for(let k=1;k<40;k++){
  const t=k/40,world=[0,1,2].map(j=>p[i+j]*(1-t)+p[i+3+j]*t),screen=v().screenPoint(world);
  if(screen[0]<r.left+30||screen[0]>r.right-150||screen[1]<r.top+90||screen[1]>r.bottom-120)continue;
  const around=[[-5,0],[5,0],[0,-5],[0,5]].map(([dx,dy])=>hit(screen[0]+dx,screen[1]+dy).at),{ray,at}=hit(...screen);
  if(!at&&around.every(a=>!a)){outside.push({screen,world});continue;}
  if(!at||around.some(a=>!a))continue; // on the outline
  const delta=new THREE.Vector3(...world).sub(ray.origin).dot(ray.direction)-at.distance;if(Math.abs(delta)<2)continue;
  (delta<0?front:behind).push({screen,world});}}
 return{front,behind,outside};
}
async function onOff(){v().setGridVisible(true);const on=await pixels();v().setGridVisible(false);const off=await pixels();v().setGridVisible(true);return{on,off};}
/** The model hides every grid line, also those nearer the eye than its surface; beside the model the grid is there. */
async function hidden(meshes,label){
 v().setGridVisible(true);const{on,off}=await onOff(),g=samples(meshes),shown=s=>difference(on,off,s.screen)>2;
 must(g.front.length>5&&g.outside.length>20,label+': grid in front of and beside the model '+JSON.stringify({front:g.front.length,behind:g.behind.length,outside:g.outside.length}));
 const through=[...g.front,...g.behind].filter(shown);must(through.length===0,label+': grid shows through the model at '+through.length+' points '+JSON.stringify(through[0]));
 const beside=g.outside.filter(shown).length;must(beside/g.outside.length>.9,label+': grid drawn beside the model '+beside+'/'+g.outside.length);
 return{front:g.front.length,behind:g.behind.length,beside,frontSamples:g.front};
}
M.part=async()=>{
 await setup();const doc=state().doc,volume=state().result.mass.volume;must(Math.abs(volume-Math.PI*400*20)<1e-5,'actual native symmetric cylinder');
 const solid=await hidden([v().body],'opaque');must(solid.behind>5,'grid behind the model too');await window.__shot?.('grid-depth-opaque');must(solid.frontSamples.slice(0,5).every(s=>v().elementsAt(...s.screen).face>=0),'grid does not capture model picking');
 v().setSection({normal:[0,1,0],offset:-2});await H.wait(100);must(v().cap?.planes.length>0,'actual stencil cap present');const section=await hidden([v().body],'section');await window.__shot?.('grid-depth-section');v().setSection(null);
 v().setDisplayMode('transparent');await H.wait(100);const glass=await onOff(),g=samples([v().body]),seen=[...g.front,...g.behind].filter(s=>difference(glass.on,glass.off,s.screen)>2).length;must(seen>=5,'grid visible through transparent faces '+seen);await window.__shot?.('grid-depth-transparent');v().setDisplayMode('shadedEdges');
 const at=()=>[v().camera.left,v().camera.right,v().camera.top,v().camera.bottom,...v().controls.target.toArray()];v().setGridVisible(false);v().fitAll();await H.wait(60);const a=at();v().setGridVisible(true);v().fitAll();await H.wait(60);const b=at();must(a.every((x,i)=>Number.isFinite(x)&&Math.abs(x-b[i])<1e-8),'grid excluded from fit');must(state().doc===doc&&Math.abs(state().result.mass.volume-volume)<1e-8,'rendering does not modify geometry');
 return{pass:true,opaque:[solid.front,solid.behind,solid.beside],section:[section.front,section.behind,section.beside],throughGlass:seen};
};
M.assembly=async()=>{
 await setup();await H.action('檔案','新組合件');if(state().folderRequest)await H.modalButton('選擇資料夾…');const c=await H.insert('空間網格.3dbx');await H.loaded();v().setView('iso');await H.wait(120);const meshes=[...v().instances.values()].map(i=>i.body),solid=await hidden(meshes,'assembly');v().setSection({normal:[0,1,0],offset:-2});await H.wait(100);const section=await hidden(meshes,'assembly section');await window.__shot?.('assembly-grid-depth-section');v().setSection(null);must(Math.abs(store.assembly.buildOf(c.id).mass.volume-Math.PI*400*20)<1e-5,'assembly native material unchanged');await H.save('空間網格組合.3dba');return{pass:true,opaque:[solid.front,solid.behind,solid.beside],section:[section.front,section.behind,section.beside]};
};
