import test from 'node:test';
import assert from 'node:assert/strict';
import { random, genome, copyGenome, genes, cross, branches, createPlant, reproduce, initialMeadow, advance, maturity, livingSegment, LIMIT } from '../src/life.js';

test('Chaque caractère reçoit un allèle de chaque parent',()=>{
  const rng=random(82),a=genome(rng),b=genome(rng);
  for(let i=0;i<100;i++){
    const child=cross(a,b,rng);
    for(const [k] of genes){assert.ok(a[k].includes(child[k][0]));assert.ok(b[k].includes(child[k][1]));}
  }
});
test('Copie indépendante et mutation locale à un seul allèle',()=>{
  const rng=random(34),dna=genome(rng),copy=copyGenome(dna,rng,0),mutated=copyGenome(dna,rng,1);
  assert.deepEqual(copy,dna);
  for(const [k] of genes)assert.notEqual(copy[k],dna[k]);
  assert.equal(genes.flatMap(([k])=>dna[k].filter((v,i)=>v!==mutated[k][i])).length,1);
});
test('Les tronçons restent attachés à leur parent pendant toute la pousse',()=>{
  const p=createPlant(1,'alder',2,4,random(844));
  const nodes=branches(p);
  const mutations=nodes.filter(n=>n.parent!==null&&JSON.stringify(n.dna)!==JSON.stringify(nodes[n.parent].dna));
  assert.ok(mutations.length>0 && mutations.length<nodes.length/2);
  for(const fraction of [0,.13,.27,.50,.72,.88,1]){
    for(const n of nodes){
      const live=livingSegment(p,n,fraction);
      if(n.parent!==null)assert.deepEqual(live.start,livingSegment(p,nodes[n.parent],fraction).end);
      if(fraction===1)assert.deepEqual(live.end,n.end);
      if(fraction===0)assert.equal(live.scale,0);
    }
  }
});
test('Une taille conserve la généalogie et les génomes des branches voisines',()=>{
  const p=createPlant(1,'alder',0,0,random(65)),before=branches(p),removed=before.find(n=>n.depth===1);
  p.cuts.push(removed.id);
  const after=branches(p);
  for(const n of after){
    assert.deepEqual(n.dna,before[n.id].dna);assert.deepEqual(n.end,before[n.id].end);
    assert.equal(n.cut,n.id===removed.id||(n.parent!==null&&after[n.parent].cut));
  }
});
test('Le pollen de deux tronçons transmet leurs allèles, avec filiation et génération',()=>{
  const rng=random(483),a=createPlant(1,'alder',0,0,rng),b=createPlant(2,'alder',2,0,rng);
  const w={plants:[a,b],nextId:3};
  const t1=branches(a).find(n=>n.depth===4),t2=branches(b).find(n=>n.depth===4);
  a.age=a.form.life*.45;b.age=b.form.life*.45;
  const child=reproduce(w,a,b,rng,1,1,t1.id,t2.id);
  assert.deepEqual(child.parents,[1,2]);assert.deepEqual(child.parentNodes,[t1.id,t2.id]);assert.equal(child.generation,2);
  for(const [k] of genes){assert.ok(t1.dna[k].includes(child.dna[k][0]));assert.ok(t2.dna[k].includes(child.dna[k][1]));}
  assert.equal(reproduce(w,a,a,rng,0,0),null);
  assert.equal(reproduce(w,a,child,rng,0,0),null);
});
test('La prairie se renouvelle sur quatre-vingts jours, y compris après rechargement',()=>{
  const initial=initialMeadow(),w=JSON.parse(JSON.stringify(initial)),rng=random(8912);
  assert.deepEqual(w,initial);
  let born=0,dead=0;
  for(let i=0;i<800;i++)advance(w,.1,rng,(p,e)=>{if(e==='birth')born++;else dead++;});
  assert.ok(born>0&&dead>0);
  assert.equal(w.plants.length,initial.plants.length+born-dead);assert.ok(w.plants.length<=LIMIT);
  assert.equal(new Set(w.plants.map(p=>p.id)).size,w.plants.length);
  assert.ok(w.plants.some(p=>p.generation>2));
  assert.ok(w.plants.every(p=>Math.abs(p.x)<=50&&Math.abs(p.z)<=50));
});
test('L’arrosage accélère la croissance d’une plantule',()=>{
  const rng=random(109),a=createPlant(1,'daisy',0,0,rng,{age:0}),b={...a,id:2,water:2.5};
  advance({plants:[a,b],days:0,nextBirth:2},.5,rng,()=>{});
  assert.ok(maturity(b)>maturity(a));assert.equal(b.water,2);
});
