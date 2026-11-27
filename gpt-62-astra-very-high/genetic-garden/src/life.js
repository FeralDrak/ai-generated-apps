export function random(seed) {
  return () => {
    seed |= 0;
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const genes = [
  ['height', 'Hauteur'], ['width', 'Diamètre'], ['hue', 'Pigmentation'],
  ['petals', 'Nombre de pétales'], ['shape', 'Forme du pétale'], ['pattern', 'Motif floral'],
  ['curve', 'Courbure'], ['fork', 'Ramification'], ['leaf', 'Feuillage'], ['life', 'Longévité']
];
export const species = {
  daisy: { name: 'Marguerite', latin: 'Leucanthemum vulgare', group: 'Astéracées', size: 0.86, hue: 53, spread: 23, sat: 0.25, light: 0.94, petals: 18, life: 32 },
  poppy: { name: 'Coquelicot', latin: 'Papaver rhoeas', group: 'Papavéracées', size: 0.79, hue: 7, spread: 16, sat: 0.80, light: 0.56, petals: 5, life: 24 },
  corn: { name: 'Bleuet', latin: 'Centaurea cyanus', group: 'Astéracées', size: 0.68, hue: 241, spread: 30, sat: 0.52, light: 0.64, petals: 12, life: 30 },
  butter: { name: 'Bouton-d’or', latin: 'Ranunculus acris', group: 'Renonculacées', size: 0.46, hue: 47, spread: 14, sat: 0.96, light: 0.59, petals: 5, life: 26 },
  alder: { name: 'Aulne', latin: 'Alnus glutinosa', group: 'Bétulacées', size: 10.6, hue: 85, spread: 18, sat: 0.40, light: 0.38, life: 245 }
};
export const flowers = ['daisy', 'poppy', 'corn', 'butter'];
export const trait = (dna, key) => (dna[key][0] + dna[key][1]) / 2;
export const genome = rng => Object.fromEntries(genes.map(([key]) => [key, [rng(), rng()]]));
export function copyGenome(parent, rng, chance = 0.18) {
  const dna = Object.fromEntries(genes.map(([key]) => [key, [...parent[key]]]));
  if (rng() < chance) {
    const [key] = genes[Math.floor(rng() * genes.length)];
    const allele = rng() < 0.5 ? 0 : 1;
    dna[key][allele] = clamp(dna[key][allele] + (rng() < 0.5 ? -1 : 1) * (0.06 + rng() * 0.22), 0, 1);
  }
  return dna;
}
export const cross = (a, b, rng) => Object.fromEntries(genes.map(([key]) =>
  [key, [a[key][rng() < 0.5 ? 0 : 1], b[key][rng() < 0.5 ? 0 : 1]]]));

export function properties(family, dna) {
  const s = species[family];
  return {
    height: s.size * (0.61 + trait(dna, 'height') * 0.90),
    width: (family === 'alder' ? 0.33 : 0.008) * (0.52 + trait(dna, 'width')),
    hue: (360 + s.hue + (trait(dna, 'hue') - 0.5) * s.spread) % 360,
    petals: Math.max(3, Math.round((s.petals || 0) * (0.66 + trait(dna, 'petals') * 0.68))),
    pattern: Math.min(2, Math.floor(trait(dna, 'pattern') * 3)),
    life: s.life * (0.70 + trait(dna, 'life') * 0.6)
  };
}
export function ground(x, z) {
  return 0.46 * Math.sin(x * 0.094 + z * 0.04) + 0.64 * Math.sin(z * 0.106 - x * 0.028)
    + 0.21 * Math.sin(z * 0.21 + x * 0.16) + 0.006 * (16 - z);
}
export function maturity(p) {
  const f = p.age / p.form.life;
  return clamp(0.055 + Math.pow(clamp(f / 0.25, 0, 1), 0.8) * 0.945, 0.055, 1);
}
export const senescence = p => clamp((p.age / p.form.life - 0.76) / 0.24, 0, 1);
export const growthWindows = [[0,.48],[.13,.63],[.28,.77],[.44,.90],[.60,1]];
export function segmentScale(m,depth) {
  const [start,end]=growthWindows[depth],t=clamp((m-start)/(end-start),0,1);
  return t*t*(3-2*t);
}
export function livingSegment(p,node,m=maturity(p)){
  if(m===1)return {start:node.start,end:node.end,scale:1};
  const start=[0,0,0];
  for(let i=0;i<node.path.length;i++){
    const g=segmentScale(m,i);
    for(let j=0;j<3;j++)start[j]+=node.path[i][j]*g;
  }
  const amount=segmentScale(m,node.depth);
  return {start,end:node.end.map((v,i)=>start[i]+(v-node.start[i])*amount),scale:amount};
}
export const phase = p => senescence(p) > 0.02 ? 'Sénescence' : maturity(p) < 0.34 ? 'Germination' :
  maturity(p) < 0.96 ? 'Croissance' : p.family === 'alder' ? 'Arbre adulte' : 'Floraison';
export function createPlant(id, family, x, z, rng, settings = {}) {
  const dna = settings.dna || genome(rng);
  const form = properties(family, dna);
  return { id, family, x, z, dna, form, seed: Math.floor(rng() * 2 ** 31), generation: 1,
    parents: [], cuts: [], water: 0, age: (0.24 + rng() * 0.43) * form.life, ...settings };
}

// A segment ends at the next fork. Topology is generated in full before pruning
// so a cut cannot change the identity or genome of any surviving sibling.
export function branches(p) {
  const rng = random(p.seed);
  const list = [];
  function grow(parent, start, yaw, angle, length, depth) {
    const dna = parent ? copyGenome(parent.dna, rng) : copyGenome(p.dna, rng, 0);
    const dir = [Math.sin(angle) * Math.cos(yaw), Math.cos(angle), Math.sin(angle) * Math.sin(yaw)];
    const end = start.map((n, i) => n + dir[i] * length * (0.77 + 0.46 * trait(dna, 'height')));
    const id = list.length;
    const path=parent?[...parent.path,parent.end.map((v,i)=>v-parent.start[i])]:[];
    const branch = { id, parent: parent?.id ?? null, start, end, dna, depth, path,
      radius: p.form.width * 0.65 ** depth * (0.6 + trait(dna, 'width')), length,
      cut: (parent?.cut || p.cuts.includes(id)) === true };
    list.push(branch);
    if (depth >= 4) return;
    const n = depth < 2 ? 3 : 2 + (rng() < trait(dna, 'fork') * 0.84 ? 1 : 0);
    const rotation = rng() * 6.283;
    for (let i = 0; i < n; ++i) {
      const a = i === 0 ? angle * 0.70 + rng() * 0.17 :
        clamp(angle * 0.3 + 0.38 + rng() * 0.60 + trait(dna, 'curve') * 0.17, 0.2, 1.34);
      const heading = i === 0 ? yaw + (rng() - 0.5) : yaw + rotation + i * 6.283 / n + rng() * 0.48;
      grow(branch, end, heading, a, length * (0.64 + rng() * 0.19), depth + 1);
    }
  }
  grow(null, [0, 0, 0], rng() * 6.283, rng() * 0.11, p.form.height * 0.37, 0);
  return list;
}

export const LIMIT = 1550;
export const MAP_SEED = 719042;
export function initialMeadow() {
  const rng = random(MAP_SEED);
  const plants = [];
  const add = (family, x, z, settings) => plants.push(createPlant(plants.length + 1, family, x, z, rng, settings));
  add('daisy', 0.05, 12.6);
  const entranceFlower=plants[0];
  entranceFlower.dna.height=[.72,.79];
  entranceFlower.form=properties('daisy',entranceFlower.dna);
  entranceFlower.seed=15;
  const groves = [[-13,1],[13,-8],[-20,-19],[23,-26],[-37,-37],[1,-42],[36,8],[-26,25],[10,40],[-44,7],[40,-43],[33,31],[-36,45]];
  for (const [x, z] of groves) {
    add('alder',x,z);
    if (rng() > 0.26) add('alder', x + 3 + rng()*5, z - 3 - rng()*4);
  }
  for (let i = 0; i < 158; ++i) {
    const x = (rng() - 0.5) * 96, z = (rng() - 0.5) * 96;
    const family = flowers[Math.floor(rng()*4)];
    for (let j = 0, n = 3 + Math.floor(rng()*5); j < n; j++) {
      add(family, clamp(x + (rng() - 0.5)*7, -49.5,49.5), clamp(z + (rng() - 0.5)*7,-49.5,49.5));
    }
  }
  // Near the entrance, mixed drifts continue naturally into the larger meadow.
  for (const [family,x,z,n] of [['daisy',-1.6,11.8,13],['daisy',2.7,11.2,13],['poppy',-4.6,10,16],
    ['corn',4.1,8.7,16],['butter',-3.4,13.9,12],['poppy',3.5,3.8,14],['daisy',-4,2,19],['butter',1,4,20],['corn',-6.5,9,10]]) {
    for (let i=0;i<n;i++) add(family,x+(rng()-.5)*3.5,z+(rng()-.5)*3);
  }
  return {plants, nextId: plants.length + 1, days: 0, nextBirth: 0.10};
}

export function reproduce(world, a, b, rng, x, z, donorNode = null, receiverNode = null) {
  if (a.id === b.id || a.family !== b.family || world.plants.length >= LIMIT ||
    Math.min(maturity(a), maturity(b)) < 0.96 || Math.max(senescence(a),senescence(b)) > 0.85) return null;
  function reproductivePart(p, selected) {
    if (p.family!=='alder') return null;
    const nodes = p.branches || branches(p);
    if(selected!==null)return nodes.find(n=>n.id===selected&&!n.cut);
    const tips=nodes.filter(n=>!n.cut&&n.depth===4);
    return tips[Math.floor(rng()*tips.length)];
  }
  const source=reproductivePart(a,donorNode), recipient=reproductivePart(b,receiverNode);
  if(a.family==='alder' && (!source||!recipient))return null;
  const child = createPlant(world.nextId++, a.family, clamp(x,-49.5,49.5), clamp(z,-49.5,49.5), rng,
    {dna:cross(source?.dna||a.dna,recipient?.dna||b.dna,rng), age:0, parents:[a.id,b.id],
      parentNodes:[source?.id??null,recipient?.id??null],generation:1+Math.max(a.generation,b.generation)});
  world.plants.push(child);
  return child;
}
export function advance(world, days, rng, onChange) {
  world.days += days;
  for (let i=world.plants.length-1;i>=0;i--) {
    const p=world.plants[i];
    p.age += days * (p.water > 0 && maturity(p)<1 ? 1.8 : 1);
    p.water=Math.max(0,p.water-days);
    if (p.age >= p.form.life) {world.plants.splice(i,1); onChange(p,'death');}
  }
  if (world.days < world.nextBirth) return;
  world.nextBirth = world.days + 0.12;
  const adults=world.plants.filter(p=>maturity(p)>=0.96 && senescence(p)<0.8);
  const attempts = Math.ceil(adults.length * 0.009);
  for(let i=0;i<attempts && world.plants.length<LIMIT;i++) {
    const a = adults[Math.floor(rng()*adults.length)];
    const partners=adults.filter(b=>b!==a && b.family===a.family && Math.hypot(b.x-a.x,b.z-a.z)<(a.family==='alder'?36:12));
    if (!partners.length) continue;
    const b=partners[Math.floor(rng()*partners.length)];
    const range=a.family==='alder'?15:6;
    const x=a.x+(rng()-.5)*range, z=a.z+(rng()-.5)*range;
    const spacing=a.family==='alder'?7:0.57;
    if(world.plants.some(p=>(a.family!=='alder'||p.family==='alder') && Math.hypot(p.x-x,p.z-z)<spacing)) continue;
    const child=reproduce(world,a,b,rng,x,z);
    if(child) onChange(child,'birth');
  }
}
