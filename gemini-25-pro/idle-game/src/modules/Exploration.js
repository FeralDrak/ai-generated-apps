// src/modules/Exploration.js
import React, { useContext } from 'react';
import { GameContext } from '../GameContext';
import ResourceDisplay from '../components/ResourceDisplay';

const Exploration = () => {
    const { gameState, discoverResource, buildingsData } = useContext(GameContext);

    // Check if exploration is unlocked
    const explorationUnlocked = gameState.research.completed.includes('unlockExploration');
    if (!explorationUnlocked) {
        return (
            <div style={{ border: '2px solid orange', padding: '10px', margin: '10px', color: '#aaa' }}>
                <h2>Module: Exploration (Locked)</h2>
                <p>Requires 'Propulsion Basique' research.</p>
            </div>
        )
    }

    // Check probe cost affordability
    const probeCost = buildingsData.probe.baseCost;
    let canAffordProbe = true;
    for (const res in probeCost) {
        if(gameState[res]?.current < probeCost[res]) {
            canAffordProbe = false;
            break;
        }
    }
    const costString = Object.entries(probeCost)
        .map(([res, amount]) => `${amount} ${res}`)
        .join(', ');


    return (
        <div style={{ border: '2px solid orange', padding: '10px', margin: '10px' }}>
            <h2>Module: Exploration</h2>
            <p>Launch probes to find new resources.</p>
            <ResourceDisplay resourceId="rareMetal" />
            {/* Add other discoverable resources here */}

            {!gameState.rareMetal.discovered && (
                <button onClick={() => discoverResource('rareMetal')} disabled={!canAffordProbe}>
                    Explore Asteroids (Cost: {costString})
                </button>
            )}
            {gameState.rareMetal.discovered && <p>✅ Rare Metals Discovered!</p>}

            {/* Add buttons for discovering other resources like helium3 etc. */}

            {!canAffordProbe && <p style={{color: 'red'}}>Cannot afford probe cost.</p>}
        </div>
    );
};
export default Exploration;