// src/modules/Research.js
import React, { useContext } from 'react';
import { GameContext } from '../GameContext';
import ResourceDisplay from '../components/ResourceDisplay';
import BuildingItem from "../components/BuildingItem";

const Research = () => {
    const { gameState, researchData, startResearch, formatNumber } = useContext(GameContext);
    const { currentResearchId, researchProgress, completed } = gameState.research;

    return (
        <div style={{ border: '2px solid green', padding: '10px', margin: '10px' }}>
            <h2>Module: Recherche</h2>
            <ResourceDisplay resourceId="science" />
            <BuildingItem buildingId="lab" /> {/* Allow building lab from here */}

            {/* Current Research */}
            {currentResearchId && researchData[currentResearchId] && (
                <div style={{ margin: '10px 0', padding: '5px', background: '#e0ffe0' }}>
                    Researching: {researchData[currentResearchId].name}
                    <progress value={researchProgress} max={researchData[currentResearchId].cost.science}></progress>
                    ({formatNumber(researchProgress)} / {formatNumber(researchData[currentResearchId].cost.science)} Science)
                </div>
            )}

            {/* Available Research */}
            <h3>Available Research</h3>
            {Object.values(researchData).map(item => {
                if (completed.includes(item.id)) return null; // Already completed

                // Check prerequisites
                const prereqsMet = !item.requiresTech || item.requiresTech.every(reqId => completed.includes(reqId));
                if (!prereqsMet) return null; // Prereqs not met

                // Check resource cost affordability (non-science part)
                let canAffordCost = true;
                if (item.cost) {
                    for (const res in item.cost) {
                        // Check if resource is discovered if it's not science
                        if (res !== 'science' && gameState[res] && typeof gameState[res].discovered !== 'undefined' && !gameState[res].discovered) {
                            canAffordCost = false; // Cannot research if required resource not discovered
                            break;
                        }
                        if (res !== 'science' && gameState[res]?.current < item.cost[res]) {
                            canAffordCost = false;
                            break;
                        }
                    }
                }

                const costString = Object.entries(item.cost)
                    .map(([res, amount]) => `${formatNumber(amount)} ${res}`)
                    .join(', ');

                return (
                    <div key={item.id} style={{ padding: '5px', margin: '5px 0', border: '1px solid #ccc' }}>
                        <strong>{item.name}</strong>
                        <p style={{fontSize: '0.9em'}}>{item.description}</p>
                        <button
                            onClick={() => startResearch(item.id)}
                            disabled={!!currentResearchId || !canAffordCost}
                        >
                            Start ({costString})
                        </button>
                        {!canAffordCost && <small style={{color: 'red', marginLeft: '10px'}}> Cannot afford non-science cost or required resource not discovered</small>}
                    </div>
                );
            })}

            {/* Completed Research */}
            <h3>Completed Research</h3>
            <ul>
                {completed.map(id => <li key={id}>{researchData[id]?.name || id}</li>)}
            </ul>
        </div>
    );
};
export default Research;