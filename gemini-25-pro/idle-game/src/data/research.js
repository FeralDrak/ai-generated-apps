// src/data/research.js
export const researchItems = {
    unlockLab: {
        id: 'unlockLab',
        name: 'Recherche Fondamentale',
        description: 'Permet la construction de Laboratoires pour générer des points de Science.',
        cost: { science: 10 },
        time: 10, // seconds
        effects: { unlocksBuilding: ['lab'] }
    },
    solarBoost1: {
        id: 'solarBoost1',
        name: 'Optimisation Photovoltaïque I',
        description: 'Augmente la production des Panneaux Solaires de 20%.',
        cost: { science: 25, energy: 50 },
        time: 15,
        requiresTech: ['unlockLab'],
        effects: { productionMultiplier: { solarPanel: 1.2 } }
    },
    unlockExploration: {
        id: 'unlockExploration',
        name: 'Propulsion Basique',
        description: 'Débloque la construction de Sondes d\'Exploration.',
        cost: { science: 50, matter: 100 },
        time: 20,
        requiresTech: ['unlockLab'],
        effects: { unlocksBuilding: ['probe'] }
    },
    unlockRefinery: {
        id: 'unlockRefinery',
        name: 'Raffinage de Métaux',
        description: 'Permet de construire des Raffineries pour traiter la matière brute en Métaux Rares (si découverts).',
        cost: { science: 100, energy: 200 },
        time: 30,
        requiresTech: ['unlockExploration'], // Need exploration before refining potential discoveries
        effects: { unlocksBuilding: ['refinery'] }
    },
    unlockComponents: {
        id: 'unlockComponents',
        name: 'Micro-électronique',
        description: 'Débloque l\'Usine de Composants pour fabriquer des pièces avancées.',
        cost: { science: 250, rareMetal: 50 }, // Requires rare metals!
        time: 45,
        requiresTech: ['unlockRefinery'],
        effects: { unlocksBuilding: ['componentFactory'] }
    },
    // Add more research...
};