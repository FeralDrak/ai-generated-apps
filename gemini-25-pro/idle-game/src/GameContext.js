// src/GameContext.js
import React, { createContext, useState, useEffect, useCallback, useRef } from 'react';
import { buildings, calculateCost } from './data/buildings';
import { researchItems } from './data/research';

export const GameContext = createContext();

const TICK_INTERVAL = 100; // ms -> 10 times per second

// Initial State
const getInitialState = () => ({
    // Resources
    energy: { current: 10, capacity: 100, perSecond: 0 },
    matter: { current: 20, capacity: 100, perSecond: 0 },
    science: { current: 0, capacity: 50, perSecond: 0 },
    rareMetal: { current: 0, capacity: 50, perSecond: 0, discovered: false },
    component: { current: 0, capacity: 50, perSecond: 0, discovered: false }, // Components imply rare metals discovered
    legacyPoints: { current: 0, productionBonus: 1 }, // Prestige currency and its effect

    // Buildings Counts
    buildings: {
        solarPanel: 0,
        extractor: 0,
        battery: 0,
        silo: 0,
        lab: 0,
        refinery: 0,
        componentFactory: 0,
        // No count needed for manual/action types
    },

    // Research State
    research: {
        completed: [], // Array of research IDs
        currentResearchId: null,
        researchProgress: 0, // Store accumulated science points for current research
    },

    // Simple flags for what's unlocked globally
    unlockedBuildings: [],
    unlockedFeatures: [], // e.g., 'exploration', 'industry'

    // Prestige
    canPrestige: false,
    prestigeRequirement: 10000, // Example: 10k Energy total produced (or current for simplicity now)
});


export const GameProvider = ({ children }) => {
    const [gameState, setGameState] = useState(getInitialState());
    const intervalRef = useRef(null);

    // --- Core Game Loop ---
    const gameTick = useCallback(() => {
        setGameState(prev => {
            const newState = JSON.parse(JSON.stringify(prev)); // Deep copy for mutation safety
            let production = { energy: 0, matter: 0, science: 0, rareMetal: 0, component: 0 };
            let consumption = { energy: 0, matter: 0, rareMetal: 0 };
            let storage = { energy: 100, matter: 100, science: 50, rareMetal: 50, component: 50 }; // Base storage

            // Apply Prestige Bonus
            const globalBonus = newState.legacyPoints.productionBonus || 1;

            // Calculate Base Production & Storage from Buildings
            for (const buildingId in newState.buildings) {
                const count = newState.buildings[buildingId];
                if (count > 0) {
                    const buildingData = buildings[buildingId];
                    if (buildingData.generates) {
                        for (const res in buildingData.generates) {
                            // Check for research multipliers
                            let multiplier = 1;
                            newState.research.completed.forEach(techId => {
                                const tech = researchItems[techId];
                                if (tech?.effects?.productionMultiplier?.[buildingId]) {
                                    multiplier *= tech.effects.productionMultiplier[buildingId];
                                }
                            });
                            production[res] = (production[res] || 0) + buildingData.generates[res] * count * multiplier * globalBonus;
                        }
                    }
                    if (buildingData.storage) {
                        for (const res in buildingData.storage) {
                            storage[res] = (storage[res] || 0) + buildingData.storage[res] * count;
                        }
                    }
                    if (buildingData.consumes) {
                        // Check if required input resource is available (or discovered)
                        const canRun = !buildingData.requiresResource || (newState[buildingData.requiresResource]?.current > 0 || newState[buildingData.requiresResource]?.discovered);

                        if(canRun) {
                            for (const res in buildingData.consumes) {
                                consumption[res] = (consumption[res] || 0) + buildingData.consumes[res] * count;
                            }
                            // Only generate if consuming
                            if (buildingData.generates) {
                                for (const res in buildingData.generates) {
                                    production[res] = (production[res] || 0) + buildingData.generates[res] * count * globalBonus; // Apply bonus here too? Debatable.
                                }
                            }
                        } else {
                            // Factory idle - maybe add visual feedback later
                        }
                    }
                }
            }

            // Update Resources based on Production, Consumption, and Capacity for this tick
            const tickRatio = TICK_INTERVAL / 1000; // Fraction of a second per tick
            for (const res in newState) {
                if (typeof newState[res] === 'object' && newState[res].hasOwnProperty('current')) {
                    const prod = (production[res] || 0) * tickRatio;
                    const cons = (consumption[res] || 0) * tickRatio;
                    const netChange = prod - cons;

                    // Check if consumption is possible
                    if (cons > 0 && newState[res].current < cons) {
                        // Not enough resource to consume, halt consumption (and linked production)
                        // This logic needs refinement for chained factories, but is ok for prototype
                        // For simplicity, we'll just let the resource go negative briefly and cap at 0 below.
                        // A better approach stops the consuming building.
                    }

                    newState[res].current += netChange;
                    newState[res].current = Math.max(0, newState[res].current); // Prevent negative resources
                    newState[res].capacity = storage[res] || newState[res].capacity; // Update capacity
                    newState[res].current = Math.min(newState[res].current, newState[res].capacity); // Cap at capacity
                    newState[res].perSecond = (production[res] || 0) - (consumption[res] || 0); // Update perSecond display
                }
            }

            // Update Research Progress
            if (newState.research.currentResearchId) {
                const researchData = researchItems[newState.research.currentResearchId];
                const scienceNeeded = researchData.cost.science; // Using science cost as 'time' proxy
                const scienceGenForResearch = (production.science || 0) * tickRatio; // Science generated this tick

                if (scienceGenForResearch > 0) {
                    newState.research.researchProgress += scienceGenForResearch;

                    if (newState.research.researchProgress >= scienceNeeded) {
                        // Research Complete!
                        newState.research.completed.push(newState.research.currentResearchId);

                        // Apply research effects instantly
                        const effects = researchData.effects;
                        if (effects?.unlocksBuilding) {
                            effects.unlocksBuilding.forEach(bId => {
                                if (!newState.unlockedBuildings.includes(bId)) newState.unlockedBuildings.push(bId);
                                // Special case: discovering component tech makes component resource visible
                                if (bId === 'componentFactory') newState.component.discovered = true;
                            });
                        }
                        if (effects?.unlocksFeature) {
                            effects.unlocksFeature.forEach(fId => {
                                if (!newState.unlockedFeatures.includes(fId)) newState.unlockedFeatures.push(fId);
                            });
                        }
                        // Production multipliers are handled dynamically in the production calculation section

                        newState.research.currentResearchId = null;
                        newState.research.researchProgress = 0;
                    }
                }
            }

            // Check Prestige Condition (simple example: reach energy threshold)
            newState.canPrestige = newState.energy.current >= newState.prestigeRequirement;


            return newState;
        });
    }, []); // No dependencies needed for useCallback if it only uses setGameState

    // Start/Stop Game Loop
    useEffect(() => {
        console.log("Starting game loop...");
        intervalRef.current = setInterval(gameTick, TICK_INTERVAL);
        return () => {
            console.log("Clearing game loop...");
            if (intervalRef.current) clearInterval(intervalRef.current);
        };
    }, [gameTick]); // Rerun effect if gameTick changes (it shouldn't with useCallback)


    // --- Action Functions ---

    const manualClick = useCallback((buildingId) => {
        setGameState(prev => {
            const buildingData = buildings[buildingId];
            if (!buildingData || buildingData.type !== 'manual') return prev;

            const newState = { ...prev };
            const resource = Object.keys(buildingData.generates)[0]; // Assumes one generated resource
            const amount = buildingData.generates[resource];

            if (newState[resource]) {
                newState[resource] = {
                    ...newState[resource],
                    current: Math.min(newState[resource].current + amount, newState[resource].capacity)
                }
            }
            return newState;
        });
    }, []);

    const buyBuilding = useCallback((buildingId) => {
        setGameState(prev => {
            const buildingData = buildings[buildingId];
            if (!buildingData || buildingData.type === 'manual') return prev;

            // Check if unlocked (via research or default)
            const isUnlocked = !buildingData.requiresTech || buildingData.requiresTech.every(techId => prev.research.completed.includes(techId));
            if (!isUnlocked) {
                console.warn(`Building ${buildingId} requires tech.`);
                return prev; // Not unlocked
            }
            // Check if required resource is discovered (for factories)
            if (buildingData.requiresResource && !prev[buildingData.requiresResource]?.discovered) {
                console.warn(`Building ${buildingId} requires resource ${buildingData.requiresResource} to be discovered.`);
                return prev;
            }


            const currentCount = prev.buildings[buildingId] || 0;
            const cost = calculateCost(buildingId, currentCount);
            const newState = JSON.parse(JSON.stringify(prev)); // Deep copy

            // Check affordability
            let canAfford = true;
            for (const resource in cost) {
                if (newState[resource].current < cost[resource]) {
                    canAfford = false;
                    break;
                }
            }

            if (canAfford) {
                // Deduct cost
                for (const resource in cost) {
                    newState[resource].current -= cost[resource];
                }
                // Add building or increase storage
                if (buildingData.type === 'storage') {
                    newState.buildings[buildingId] = currentCount + 1; // Count storage buildings too for cost scaling
                    // Capacity update is handled in gameTick
                } else if (buildingData.type === 'generator' || buildingData.type === 'factory') {
                    newState.buildings[buildingId] = currentCount + 1;
                }
                console.log(`Bought ${buildingId}. New count: ${newState.buildings[buildingId]}`);
            } else {
                console.log(`Cannot afford ${buildingId}`);
            }

            return newState;
        });
    }, []);

    const startResearch = useCallback((researchId) => {
        setGameState(prev => {
            if (prev.research.currentResearchId) return prev; // Already researching

            const researchData = researchItems[researchId];
            if (!researchData || prev.research.completed.includes(researchId)) return prev; // Doesn't exist or already done

            // Check prerequisites
            if (researchData.requiresTech && !researchData.requiresTech.every(reqId => prev.research.completed.includes(reqId))) {
                console.warn(`Research ${researchId} prerequisites not met.`);
                return prev;
            }
            // Check resource discovery prerequisites (e.g., need rare metals discovered to research component tech)
            if (researchData.cost) {
                for (const res in researchData.cost) {
                    if (res !== 'science' && buildings[researchData.requiresResource] && !prev[res]?.discovered) {
                        console.warn(`Research ${researchId} requires resource ${res} to be discovered.`);
                        return prev;
                    }
                }
            }


            // Check cost (non-science cost applied instantly)
            const newState = JSON.parse(JSON.stringify(prev));
            let canAfford = true;
            for (const resource in researchData.cost) {
                if (resource !== 'science' && newState[resource].current < researchData.cost[resource]) {
                    canAfford = false;
                    break;
                }
            }

            if (canAfford) {
                // Deduct non-science cost
                for (const resource in researchData.cost) {
                    if (resource !== 'science') {
                        newState[resource].current -= researchData.cost[resource];
                    }
                }
                // Set as current research
                newState.research.currentResearchId = researchId;
                newState.research.researchProgress = 0; // Reset progress for new research
                console.log(`Started research: ${researchId}`);
                return newState;
            } else {
                console.log(`Cannot afford to start research: ${researchId}`);
                return prev;
            }
        });
    }, []);

    const discoverResource = useCallback((resourceId) => {
        // Simplified Exploration: Directly mark a resource as discovered
        // A real system would involve probes, travel time, discovery chance etc.
        setGameState(prev => {
            // Cost check for the 'probe' action
            const probeCost = buildings.probe.baseCost;
            let canAffordProbe = true;
            for (const res in probeCost) {
                if(prev[res].current < probeCost[res]) {
                    canAffordProbe = false;
                    break;
                }
            }

            if (!canAffordProbe) {
                console.log("Cannot afford to launch probe.");
                return prev;
            }

            if (prev[resourceId] && !prev[resourceId].discovered) {
                console.log(`Discovering ${resourceId}...`);
                const newState = JSON.parse(JSON.stringify(prev));
                // Deduct probe cost
                for (const res in probeCost) {
                    newState[res].current -= probeCost[res];
                }
                // Mark as discovered
                newState[resourceId].discovered = true;
                return newState;
            }
            return prev; // Already discovered or invalid resourceId
        });
    }, []);

    const performPrestige = useCallback(() => {
        setGameState(prev => {
            if (!prev.canPrestige) return prev;

            // Calculate legacy points earned (simple example: log of energy)
            const pointsEarned = Math.floor(Math.log10(prev.energy.current + 1)); // +1 to avoid log(0)
            const newTotalLegacyPoints = prev.legacyPoints.current + pointsEarned;

            // Calculate new bonus (example: 10% per point)
            const newBonus = 1 + (newTotalLegacyPoints * 0.10);

            console.log(`PRESTIGE! Earned ${pointsEarned} Legacy Points. Total: ${newTotalLegacyPoints}. New Bonus: ${newBonus}x`);

            // Reset the game state, keeping legacy points and applying bonus
            const initialState = getInitialState();
            initialState.legacyPoints.current = newTotalLegacyPoints;
            initialState.legacyPoints.productionBonus = newBonus;

            // Maybe keep certain research? Or start with basic unlocks? Add later if needed.
            // initialState.research.completed = ['unlockLab']; // Example: keep lab unlocked

            return initialState;
        });
    }, []);


    // Provide state and actions to children
    const contextValue = {
        gameState,
        buildingsData: buildings, // Provide static data too
        researchData: researchItems,
        buyBuilding,
        startResearch,
        manualClick,
        discoverResource,
        performPrestige,
        calculateCost, // Pass helper function
        formatNumber: (num) => num.toLocaleString(undefined, { maximumFractionDigits: 1 }), // Basic number formatting
    };

    return (
        <GameContext.Provider value={contextValue}>
            {children}
        </GameContext.Provider>
    );
};