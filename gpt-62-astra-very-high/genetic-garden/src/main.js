import * as T from 'three';
import { Landscape } from './landscape.js';
import { random, initialMeadow, species, flowers, genes, properties, createPlant, ground, maturity, senescence, phase, advance, reproduce, clamp, LIMIT, livingSegment } from './life.js';
import { icons, kits, toolIcon, drawBarcode, botanical, compass, drawMap, Ambience } from './fieldkit.js';

const $=id=>document.getElementById(id);
const saveKey='herbier.meadow.v1';
const format=(n,d=0)=>Number(n).toLocaleString('fr-FR',{maximumFractionDigits:d});
const ofSpecies=k=>(k==='alder'?'d’':'de ')+species[k].name.toLowerCase();
const speeds=[1,8,64,512];
const player={x:0,z:16,yaw:0,pitch:-.065};
let world;
try{
  const data=JSON.parse(localStorage.getItem(saveKey));
  if(data?.version===1 && Array.isArray(data.plants) && data.plants.length<=LIMIT && Number.isFinite(data.days)){
    const plants=data.plants.map(p=>{
      if(!species[p.family] || !genes.every(([k])=>p.dna[k]?.length===2&&p.dna[k].every(v=>Number.isFinite(v)&&v>=0&&v<=1)) ||
        ![p.age,p.seed,p.x,p.z,p.id].every(Number.isFinite))throw Error();
      return {...p,form:properties(p.family,p.dna)};
    });
    world={plants,nextId:data.nextId,days:data.days,nextBirth:data.nextBirth};
    if(data.player && ['x','z','yaw','pitch'].every(k=>Number.isFinite(data.player[k]))) Object.assign(player,data.player);
  }
}catch{}
world??=initialMeadow();
let paused=false,speed=0,tool=0,seedType='daisy',pollen=null,pollenNode=null,chosen=world.plants.find(p=>p.id===1)||world.plants[0],nodeId=null;
let landscape, mode='',geneTab='traits',toastTimer,lastSave=0,elapsed=0,drawingId='',currentCandidate=null;
let cameraMoving=false,drag=null,explored=false,lockWanted=false,ignoreUntil=0,clockMinutes=-1,dayNumber=-1;
const held=new Set(),ambience=new Ambience(),rng=random((Date.now()^world.nextId)>>>0);
const pointer=new T.Vector2(),raycaster=new T.Raycaster(),v1=new T.Vector3(),v2=new T.Vector3(),v3=new T.Vector3(),v4=new T.Vector3();
const dialog=$('dialog'),canvas=$('world');
const selectedNode=()=>chosen?.branches?.find(b=>b.id===nodeId&&!b.cut);
const byId=id=>world.plants.find(p=>p.id===id);
const locked=()=>document.pointerLockElement===canvas;

function save(){
  try{
    const plants=world.plants.map(({form,branches,heads,...p})=>p);
    localStorage.setItem(saveKey,JSON.stringify({version:1,days:world.days,nextBirth:world.nextBirth,nextId:world.nextId,plants,player}));
  }catch{}
}
function toast(message){
  $('toast').textContent=message;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,3400);
}
function freeMouse(){lockWanted=false;if(locked())document.exitPointerLock();held.clear();}
function capture(){
  if(!lockWanted || locked() || matchMedia('(pointer:coarse)').matches || dialog.open)return;
  try{canvas.requestPointerLock()?.catch(()=>{});}catch{}
}
function select(p,node=null){
  chosen=p;nodeId=node;drawingId='';$('specimen').hidden=!p;
  if(p)refreshCard();
}
function refreshCard(){
  if(!chosen||$('specimen').hidden)return;
  const p=chosen,n=selectedNode(),s=species[p.family];
  $('plant-name').textContent=n?'Tronçon '+(n.id+1):s.name;
  $('latin').textContent=(n?s.name+' · ':'')+s.latin;
  $('plate-mark').textContent=s.latin[0]+'. '+s.latin.split(' ')[1];
  $('stage').textContent=n?(n.depth===0?'Tronc':'Branche'):(p.water>0&&maturity(p)<1?'Croissance arrosée':phase(p));
  const m=maturity(p);
  const height=n?Math.hypot(...n.end.map((v,i)=>v-n.start[i]))*livingSegment(p,n,m).scale:
    p.family==='alder'?Math.max(0,...p.branches.filter(b=>!b.cut).map(b=>livingSegment(p,b,m).end[1])):p.form.height*m;
  $('height').previousElementSibling.textContent=n?'Longueur':'Hauteur';
  $('height').textContent=height>1.5?format(height,1)+' m':format(height*100)+' cm';
  $('age').textContent=format(p.age,1)+' j';$('generation').textContent='Gén. '+p.generation;
  const key=p.id+'-'+nodeId+'-'+innerWidth;
  if(key!==drawingId){botanical($('drawing'),p,n);drawBarcode($('barcode'),n?.dna||p.dna);drawingId=key;}
}
function updateTime(){
  const total=Math.floor((world.days+9.7/24)*1440),mins=total%1440,day=Math.floor(total/1440)+1;
  if(clockMinutes!==mins){
    $('hours').textContent=String(Math.floor(mins/60)).padStart(2,'0')+' h '+String(mins%60).padStart(2,'0');
    $('sun-icon').innerHTML=mins>360&&mins<1200?icons.sun:icons.moon;clockMinutes=mins;
  }
  if(dayNumber!==day){$('day').textContent='Jour '+String(day).padStart(2,'0');dayNumber=day;}
  return clamp(.22+1.04*Math.max(0,Math.sin((mins/1440-.22)*Math.PI*2)),.22,1);
}
function changePause(){
  paused=!paused;$('pause').innerHTML=paused?icons.play:icons.pause;
  const label=paused?'Reprendre (P)':'Mettre en pause (P)';$('pause').title=label;$('pause').setAttribute('aria-label',label);
}
function changeSpeed(){speed=(speed+1)%speeds.length;$('speed').textContent='×'+speeds[speed];}
function hint(){
  const a=$('action-hint');
  const messages=[explored?'':'Cliquer pour explorer · ZQSD pour marcher',pollen?'Pollen '+ofSpecies(pollen.family)+' · toucher un autre individu':'Prélever le pollen sur une plante adulte',
    'Semer · '+species[seedType].name+'  ·  cliquer sur le sol','Arroser une plante pour soutenir sa croissance','Viser une fleur ou un tronçon à tailler'];
  a.textContent=messages[tool];a.hidden=!messages[tool];
}
function setTool(i,fromButton=false){
  const again=tool===i;tool=i;
  if(again && tool===1 && pollen){pollen=null;pollenNode=null;toast('Pinceau nettoyé. Un nouveau prélèvement est possible.');}
  [...$('belt').children].forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
  hint();
  if(i===2&&(fromButton||again))showDialog('seeds');
}
function pointOf(p,node){
  const scale=maturity(p),g=ground(p.x,p.z);
  if(node){const live=livingSegment(p,node,scale);return v1.fromArray(live.start).lerp(v2.fromArray(live.end),.5).add(v3.set(p.x,g,p.z));}
  const at=p.family==='alder'?[0,Math.min(2,p.form.height*.2),0]:(p.heads?.[0]||[0,p.form.height,0]);
  return v1.set(p.x+at[0]*scale,g+at[1]*scale,p.z+at[2]*scale);
}
function makeRay(cx,cy){
  pointer.set(cx/innerWidth*2-1,-cy/innerHeight*2+1);
  raycaster.setFromCamera(pointer,landscape.camera);return raycaster.ray;
}
function pick(cx,cy){
  const ray=makeRay(cx,cy);
  let best=null,score=Infinity;
  for(const p of world.plants){
    const dist=Math.hypot(p.x-player.x,p.z-player.z);
    if(dist>(p.family==='alder'?25:13))continue;
    const m=maturity(p),y=ground(p.x,p.z);
    if(p.family==='alder'){
      for(const b of p.branches||[]){
        if(b.cut)continue;
        const live=livingSegment(p,b,m);if(live.scale<.015)continue;
        v1.fromArray(live.start).add(v3.set(p.x,y,p.z));v2.fromArray(live.end).add(v3);
        const d=ray.distanceSqToSegment(v1,v2,v4,v3),depth=v4.distanceTo(ray.origin);
        const width=b.radius*live.scale+depth*.010+.045;
        if(depth>.15 && d<width*width){
          const rank=depth*.040+Math.sqrt(d)/width*.33;
          if(rank<score){score=rank;best={p,node:b.id};}
        }
      }
    }else{
      for(const h of p.heads||[[0,p.form.height,0]]){
        v1.set(p.x,y,p.z);v2.fromArray(h).multiplyScalar(m).add(v1);
        const d=ray.distanceSqToSegment(v1,v2,v4,v3),depth=v4.distanceTo(ray.origin);
        const width=.075*m+depth*.016+.036;
        if(depth>.12 && d<width*width){
          const rank=depth*.04+Math.sqrt(d)/width*.33;
          if(rank<score){score=rank;best={p,node:null};}
        }
      }
    }
  }
  return best;
}
function groundHit(cx,cy){
  const ray=makeRay(cx,cy);
  for(let d=.12;d<16;d+=.12){
    ray.at(d,v1);
    if(v1.y<=ground(v1.x,v1.z))return Math.max(Math.abs(v1.x),Math.abs(v1.z))<49.75?v1.clone():null;
  }
  return null;
}
function use(cx,cy){
  const hit=pick(cx,cy),p=hit?.p;
  if(tool===2){
    const at=groundHit(cx,cy);
    if(!at)return toast('Vise le sol du pré, à quelques pas de toi.');
    if(world.plants.length>=LIMIT)return toast('Le pré est plein. Une place se libérera à la fin d’un cycle.');
    if(world.plants.some(t=>Math.hypot(t.x-at.x,t.z-at.z)<.28))return toast('Choisis un peu de terre libre entre les tiges.');
    const child=createPlant(world.nextId++,seedType,at.x,at.z,rng,{age:0});world.plants.push(child);landscape.change(child,'birth');
    landscape.flush();landscape.updateState();select(child);return toast('Graine '+ofSpecies(seedType)+' semée.');
  }
  if(!p)return toast(tool===0?'Approche-toi d’une plante et vise une fleur ou une branche.':'Vise une plante à portée de ton outil.');
  select(p,hit.node);
  if(tool===0)return;
  if(tool===1){
    if(maturity(p)<.96||senescence(p)>.85)return toast('Le pollen se récolte sur une plante adulte en période fertile.');
    if(!pollen){pollen=p;pollenNode=hit.node;hint();return toast('Pollen prélevé sur le spécimen n° '+p.id+'.');}
    if(!byId(pollen.id)){pollen=null;hint();return toast('Le donneur a terminé son cycle. Prélève du pollen frais.');}
    if(p===pollen)return toast('Choisis un deuxième individu de la même espèce.');
    if(p.family!==pollen.family)return toast('Ce pollen est compatible avec '+species[pollen.family].latin+'.');
    const angle=rng()*6.283,child=reproduce(world,pollen,p,rng,p.x+Math.cos(angle)*.48,p.z+Math.sin(angle)*.48,pollenNode,hit.node);
    if(!child)return toast('Le croisement ne peut pas germer ici pour le moment.');
    landscape.change(child,'birth');landscape.flush();landscape.updateState();pollen=null;pollenNode=null;hint();select(child);
    return toast('Croisement réussi · un descendant de génération '+child.generation+' germe.');
  }
  if(tool===3){p.water=2.5;refreshCard();return toast('Sol humidifié pour 2,5 jours · croissance des jeunes pousses accélérée.');}
  if(tool===4){
    if(p.family==='alder' && hit.node===0)return toast('Choisis une branche au-dessus de la première fourche.');
    if(p.family==='alder'){
      p.cuts.push(hit.node);landscape.change(p,'prune');landscape.flush();select(p);toast('Branche taillée à la fourche.');
    }else{
      world.plants.splice(world.plants.indexOf(p),1);landscape.change(p,'death');landscape.flush();select(null);toast('Fleur coupée. Une place se libère dans le pré.');
    }
  }
}

function ancestry(p,n){
  if(n){
    const parent=p.branches[n.parent],source=parent?.dna||p.dna;
    const differences=genes.filter(([k])=>n.dna[k].some((v,i)=>v!==source[k][i]));
    const direct=p.branches.filter(b=>b.parent===n.id&&!b.cut&&livingSegment(p,b).scale>.01);
    const comparison=differences.flatMap(([k,name])=>n.dna[k].map((v,i)=>v===source[k][i]?'':row(name+' · allèle '+(i?'B':'A'),
      format(source[k][i]*100,1)+' → '+format(v*100,1)))).join('');
    return '<p>'+(!parent?'Ce tronc porte le génome de la graine.':'Ce tronçon a copié l’ADN du tronçon '+(parent.id+1)+'.')+' '+
      (differences.length?'Une mutation est apparue lors de la copie.':'Les vingt allèles correspondent à ceux de son origine.')+'</p>'+
      (comparison?'<dl>'+comparison+'</dl>':'')+'<div class="tree-links">'+
      (parent?'<button data-node="'+parent.id+'">Examiner le tronçon parent '+(parent.id+1)+'</button>':'')+
      direct.map(b=>'<button data-node="'+b.id+'">Examiner le tronçon enfant '+(b.id+1)+'</button>').join('')+'<button data-individual>Examiner l’aulne entier</button></div>';
  }
  const parents=p.parents||[],children=world.plants.filter(t=>t.parents.includes(p.id));
  return '<p>'+(parents.length?'Ce spécimen a hérité d’un allèle de chacun de ses deux parents pour chaque caractère.':
    'Ce spécimen fondateur est issu d’une graine de la prairie.')+'</p><dl>'+
    row('Génération',p.generation)+row('Parents',parents.length?parents.map((id,i)=>'n° '+id+(p.parentNodes?.[i]!=null?' (tronçon '+(p.parentNodes[i]+1)+')':'')).join(' et '):'Fondateur')+
    row('Descendants vivants',children.length)+'</dl>'+
    (p.family==='alder'?'<div class="tree-links"><button data-node="0">Explorer les tronçons depuis le tronc</button></div>':'');
}
function row(a,b){return '<div class="help-row"><dt>'+a+'</dt><dd>'+b+'</dd></div>';}
function genomePage(){
  if(!chosen)return;
  const n=selectedNode(),p=chosen,dna=n?.dna||p.dna,s=species[p.family],tree=p.family==='alder';
  $('dialog-kicker').textContent='Carnet génétique · spécimen n° '+p.id;
  let html='<h2>'+(n?'Tronçon '+(n.id+1):s.name)+'</h2><em>'+s.latin+'</em><div class="dialog-tabs" role="tablist">'+
    ['traits','filiation'].map((k,i)=>'<button role="tab" data-tab="'+k+'" aria-selected="'+(geneTab===k)+'">'+['Caractères','Filiation'][i]+'</button>').join('')+'</div>';
  if(geneTab==='filiation')html+=ancestry(p,n);
  else{
    const phenotype=properties(p.family,dna),pattern=['Uni','Halo basal','Nervures'][phenotype.pattern];
    html+='<div class="detail-label">'+(tree?'Diamètre à la base · '+format((n?.radius||phenotype.width)*200,1)+' cm':
      phenotype.petals+' pétales · '+pattern+' · teinte '+format(phenotype.hue)+'°')+'</div><p class="gene-legend">Chaque paire réunit les deux allèles du caractère, exprimés de 0 à 100.</p>'+
      genes.filter(([k])=>!tree||!['petals','shape','pattern'].includes(k)).map(([k,name])=>'<div class="gene-row"><span>'+name+'</span>'+
      dna[k].map(v=>'<span class="allele"><i><b style="width:'+Math.round(v*100)+'%"></b></i>'+Math.round(v*100)+'</span>').join('')+'</div>').join('');
  }
  $('dialog-content').innerHTML=html;
}
function showDialog(which){
  freeMouse();mode=which;geneTab='traits';
  if(which==='genome' && !chosen)return;
  if(!dialog.open)dialog.showModal();
  if(which==='genome')genomePage();
  if(which==='help'){
    $('dialog-kicker').textContent='Guide de terrain';$('dialog-content').innerHTML='<h2>Commandes</h2><p>Clique dans le pré pour prendre la souris. Vise une plante ou un tronçon, puis clique pour utiliser ton outil.</p><dl>'+
      row('Se déplacer','<kbd>ZQSD</kbd> ou <kbd>WASD</kbd>')+row('Regarder','Souris ou glisser')+row('Marcher plus vite','<kbd>Maj</kbd>')+
      row('Choisir un outil','<kbd>1</kbd> à <kbd>5</kbd> ou molette')+row('Choisir une graine','<kbd>3</kbd> avec le semoir')+
      row('Pause / vitesse','<kbd>P</kbd> / <kbd>T</kbd>')+row('Fiche ADN / carte','<kbd>F</kbd> / <kbd>M</kbd>')+
      row('Libérer la souris','<kbd>Échap</kbd>')+'</dl><p class="detail-label">Sur écran tactile, glisse pour regarder, utilise les flèches pour marcher et touche une plante pour agir.</p>';
  }
  if(which==='seeds'){
    $('dialog-kicker').textContent='Outil de terrain · semoir';$('dialog-content').innerHTML='<h2>Choisir une graine</h2><p>Chaque graine porte son propre génome. Choisis une espèce puis touche le sol pour la semer.</p><div class="seed-list">'+
      [...flowers,'alder'].map(k=>'<button data-seed="'+k+'" aria-pressed="'+(seedType===k)+'">'+species[k].name+'</button>').join('')+'</div>';
  }
  if(which==='map'){
    $('dialog-kicker').textContent='Carte de terrain';$('dialog-content').innerHTML='<h2>Pré des Aulnes</h2><p>Un hectare · 100 × 100 mètres</p><canvas class="map-large" id="full-map" aria-label="Carte de la parcelle avec position du joueur"></canvas><div class="detail-label">Nord en haut · le triangle indique ta position.</div>';
    drawMap($('full-map'),world,player,true);
  }
}

function initUI(){
  $('brand-icon').innerHTML=icons.leaf;$('pause').innerHTML=icons.pause;$('sound').innerHTML=icons.muted;$('dna-icon').innerHTML=icons.dna;
  $('belt').innerHTML=kits.map((name,i)=>'<button class="tool" aria-pressed="'+(i===0)+'" title="'+name+' ('+(i+1)+')" aria-label="'+name+'"><small>'+(i+1)+'</small>'+toolIcon(i)+'<span>'+name+'</span></button>').join('');
  [...$('belt').children].forEach((b,i)=>b.onclick=()=>setTool(i,true));
  $('help').onclick=()=>showDialog('help');$('genome').onclick=()=>showDialog('genome');$('map-button').onclick=()=>showDialog('map');
  $('close-card').onclick=()=>{$('specimen').hidden=true;$('marker').hidden=true;};
  $('pause').onclick=changePause;$('speed').onclick=changeSpeed;
  $('sound').onclick=async()=>{try{const on=await ambience.toggle();$('sound').innerHTML=on?icons.sound:icons.muted;const name=on?'Couper les sons du pré':'Activer les sons du pré';$('sound').title=name;$('sound').setAttribute('aria-label',name);}catch{toast('Le son est indisponible dans ce navigateur.');}};
  $('close-dialog').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{mode='';held.clear();});
  dialog.addEventListener('click',e=>{
    if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();return;}
    const b=e.target.closest('button');if(!b)return;
    if(b.dataset.tab){geneTab=b.dataset.tab;genomePage();}
    if(b.dataset.node!==undefined){select(chosen,Number(b.dataset.node));genomePage();}
    if(b.hasAttribute('data-individual')){select(chosen);genomePage();}
    if(b.dataset.seed){seedType=b.dataset.seed;hint();dialog.close();toast('Semoir chargé · '+species[seedType].name);}
  });
  window.addEventListener('keydown',e=>{
    if(dialog.open||e.ctrlKey||e.altKey||e.metaKey)return;
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space'].includes(e.code))e.preventDefault();
    held.add(e.code);
    if(e.repeat)return;
    if(/^Digit[1-5]$/.test(e.code))setTool(Number(e.code.slice(5))-1);
    else if(e.code==='KeyH')showDialog('help');else if(e.code==='KeyM')showDialog('map');
    else if(e.code==='KeyP')changePause();else if(e.code==='KeyT')changeSpeed();
    else if(e.code==='KeyF'&&chosen)showDialog('genome');
    else if(e.code==='Escape')freeMouse();
  });
  window.addEventListener('keyup',e=>held.delete(e.code));
  window.addEventListener('blur',()=>{held.clear();drag=null;});
  window.addEventListener('pagehide',save);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){held.clear();save();}});
  canvas.addEventListener('wheel',e=>{e.preventDefault();setTool((tool+Math.sign(e.deltaY)+5)%5);},{passive:false});
  document.addEventListener('pointerlockchange',()=>{held.clear();drag=null;if(!locked()){lockWanted=false;ignoreUntil=performance.now()+220;}});
  const turn=(x,y)=>{player.yaw-=x*.00215;player.pitch=clamp(player.pitch-y*.00215,-1.31,1.31);cameraMoving=true;};
  document.addEventListener('mousemove',e=>{if(locked()&&!dialog.open)turn(e.movementX,e.movementY);});
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0||performance.now()<ignoreUntil)return;
    if(!explored){explored=true;hint();}
    if(locked()){use(innerWidth/2,innerHeight/2);return;}
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,moved:false};canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag||drag.id!==e.pointerId||locked())return;
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
    if(Math.hypot(e.clientX-drag.startX,e.clientY-drag.startY)>3)drag.moved=true;
    if(drag.moved)turn(dx,dy);drag.x=e.clientX;drag.y=e.clientY;
  });
  canvas.addEventListener('pointercancel',()=>{drag=null;});
  canvas.addEventListener('pointerup',e=>{
    if(!drag||drag.id!==e.pointerId)return;
    const moved=drag.moved;drag=null;
    if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId);
    if(!moved){
      const hit=pick(e.clientX,e.clientY);
      if(hit||tool!==0)use(e.clientX,e.clientY);
      if(e.pointerType==='mouse'){lockWanted=true;capture();}
    }
  });
  document.querySelectorAll('[data-move]').forEach(b=>{
    const key={forward:'KeyW',back:'KeyS',left:'KeyA',right:'KeyD'}[b.dataset.move];
    b.onpointerdown=e=>{e.preventDefault();b.setPointerCapture(e.pointerId);held.add(key);};
    b.onpointerup=b.onlostpointercapture=()=>held.delete(key);
  });
  window.addEventListener('resize',()=>{landscape.resize();compass($('bearing'),player.yaw);drawMap($('minimap'),world,player);drawingId='';refreshCard();if(mode==='map')drawMap($('full-map'),world,player,true);});
}
function move(dt){
  const down=(...keys)=>keys.some(k=>held.has(k));
  const forward=Number(down('KeyW','KeyZ','ArrowUp'))-Number(down('KeyS','ArrowDown'));
  const side=Number(down('KeyD','ArrowRight'))-Number(down('KeyA','KeyQ','ArrowLeft'));
  const length=Math.hypot(forward,side);
  if(length && !dialog.open){
    if(!explored){explored=true;hint();}
    const step=(down('ShiftLeft','ShiftRight')?6.8:3.55)*dt/length,c=Math.cos(player.yaw),s=Math.sin(player.yaw);
    player.x=clamp(player.x+(c*side-s*forward)*step,-49.8,49.8);player.z=clamp(player.z+(-s*side-c*forward)*step,-49.8,49.8);cameraMoving=true;
  }
  landscape.camera.position.set(player.x,ground(player.x,player.z)+1.57,player.z);
  landscape.camera.rotation.set(player.pitch,player.yaw,0,'YXZ');landscape.camera.updateMatrixWorld();
}
function marker(){
  const chosenHit=chosen&&!$('specimen').hidden?{p:chosen,node:nodeId}:null;
  const hit=(locked()?currentCandidate:null)||chosenHit,marker=$('marker');
  if(!hit || !landscape.slots.has(hit.p.id)){marker.hidden=true;return;}
  const n=hit.node!=null?hit.p.branches?.[hit.node]:null,worldPos=pointOf(hit.p,n);
  const distance=worldPos.distanceTo(landscape.camera.position);worldPos.project(landscape.camera);
  if(worldPos.z<0||worldPos.z>1||Math.abs(worldPos.x)>.93||Math.abs(worldPos.y)>.85||distance>23){marker.hidden=true;return;}
  marker.hidden=false;marker.style.left=((worldPos.x+1)*50)+'%';marker.style.top=((1-worldPos.y)*50)+'%';
  $('marker-label').textContent=n?'Tronçon '+(n.id+1):species[hit.p.family].name;
}
let previous=0,accum=0,hudAccum=0,pickAccum=0;
function frame(now){
  const dt=previous?Math.min((now-previous)/1000,.12):0;previous=now;
  if(!document.hidden){
    move(dt);accum+=dt;hudAccum+=dt;pickAccum+=dt;
    if(!paused){
      elapsed+=dt;advance(world,dt*speeds[speed]/600,rng,(p,event)=>{
        landscape.change(p,event);if(event==='death'&&chosen===p){select(null);if(mode==='genome')dialog.close();}
      });
    }
    if(accum>.22){landscape.flush();landscape.updateState();accum=0;}
    if(pickAccum>.12){currentCandidate=locked()?pick(innerWidth/2,innerHeight/2):null;pickAccum=0;}
    if(hudAccum>.33||previous===0){
      refreshCard();compass($('bearing'),player.yaw);drawMap($('minimap'),world,player);
      if(mode==='map')drawMap($('full-map'),world,player,true);hudAccum=0;cameraMoving=false;
    }else if(cameraMoving)compass($('bearing'),player.yaw);
    marker();landscape.render(elapsed,updateTime());
    if(now-lastSave>18000){save();lastSave=now;}
  }
  requestAnimationFrame(frame);
}
async function start(){
  await new Promise(r=>setTimeout(r,45));
  try{
    landscape=new Landscape(canvas,world);initUI();move(0);select(chosen);updateTime();hint();
    drawMap($('minimap'),world,player);compass($('bearing'),player.yaw);marker();landscape.render(0,1);
    $('loading').hidden=true;requestAnimationFrame(frame);
  }catch(e){
    console.error(e);$('loading').querySelector('span').textContent='La prairie nécessite WebGL 2. Active l’accélération graphique du navigateur puis recharge la page.';
  }
}
start();
