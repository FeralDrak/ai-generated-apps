// src/data/buildings.js
export const buildings = {
    // Module 1: Energy & Matter
    manualEnergy: { id: 'manualEnergy', name: 'Clic Manuel (Énergie)', baseCost: {}, generates: { energy: 1 }, type: 'manual' },
    manualMatter: { id: 'manualMatter', name: 'Clic Manuel (Matière)', baseCost: {}, generates: { matter: 1 }, type: 'manual' },
    solarPanel: { id: 'solarPanel', name: 'Panneau Solaire', baseCost: { matter: 10 }, generates: { energy: 0.5 }, type: 'generator', category: 'energyMatter' },
    extractor: { id: 'extractor', name: 'Extracteur de Surface', baseCost: { energy: 5, matter: 20 }, generates: { matter: 0.3 }, type: 'generator', category: 'energyMatter' },
    battery: { id: 'battery', name: 'Batterie', baseCost: { matter: 50, energy: 10 }, storage: { energy: 100 }, type: 'storage', category: 'energyMatter' },
    silo: { id: 'silo', name: 'Silo', baseCost: { matter: 80 }, storage: { matter: 100 }, type: 'storage', category: 'energyMatter' },

    // Module 2: Research
    lab: { id: 'lab', name: 'Laboratoire', baseCost: { matter: 100, energy: 20 }, generates: { science: 0.2 }, type: 'generator', category: 'research', requiresTech: ['unlockLab'] },

    // Module 3: Exploration (Simplified: just a cost to discover)
    probe: { id: 'probe', name: 'Sonde d\'Exploration', baseCost: { matter: 200, energy: 50 }, type: 'action', category: 'exploration', requiresTech: ['unlockExploration'] },

    // Module 4: Industry
    refinery: { id: 'refinery', name: 'Raffinerie', baseCost: { matter: 150, energy: 30 }, consumes: { matter: 0.5, energy: 0.2 }, generates: { rareMetal: 0.1 }, type: 'factory', category: 'industry', requiresTech: ['unlockRefinery'], requiresResource: 'matter' },
    componentFactory: { id: 'componentFactory', name: 'Usine de Composants', baseCost: { matter: 300, rareMetal: 50, energy: 70 }, consumes: { rareMetal: 0.2, energy: 0.5 }, generates: { component: 0.05 }, type: 'factory', category: 'industry', requiresTech: ['unlockComponents'], requiresResource: 'rareMetal' },

    // Module 5: Prestige (Placeholder for cost example if needed)
};

// Helper to calculate cost scaling (simple example)
export const calculateCost = (buildingId, count) => {
    const building = buildings[buildingId];
    if (!building || building.type === 'manual' || building.type === 'action') return building?.baseCost || {};
    const costMultiplier = Math.pow(1.15, count); // Chaque bâtiment coûte 15% de plus que le précédent
    const scaledCost = {};
    for (const resource in building.baseCost) {
        scaledCost[resource] = Math.ceil(building.baseCost[resource] * costMultiplier);
    }
    return scaledCost;
};