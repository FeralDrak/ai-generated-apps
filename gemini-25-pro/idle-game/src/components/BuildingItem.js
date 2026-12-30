// src/components/BuildingItem.js
import React, { useContext } from 'react';
import { GameContext } from '../GameContext';

const BuildingItem = ({ buildingId }) => {
    const { gameState, buildingsData, buyBuilding, calculateCost, formatNumber } = useContext(GameContext);
    const building = buildingsData[buildingId];
    const count = gameState.buildings[buildingId] || 0;
    const cost = calculateCost(buildingId, count);

    // Check affordability
    let canAfford = true;
    for (const resource in cost) {
        if (gameState[resource]?.current < cost[resource]) {
            canAfford = false;
            break;
        }
    }

    // Check unlock status
    const isUnlocked = !building.requiresTech || building.requiresTech.every(techId => gameState.research.completed.includes(techId));
    if (!isUnlocked) return null; // Don't render if not unlocked by tech

    // Check resource discovery status (for factories)
    if (building.requiresResource && !gameState[building.requiresResource]?.discovered) {
        return (
            <div style={{ padding: '10px', margin: '5px', border: '1px dashed #aaa', color: '#888' }}>
                <strong>{building.name}</strong> (Requires {building.requiresResource} discovery)
            </div>
        )
    }


    const costString = Object.entries(cost)
        .map(([res, amount]) => `${formatNumber(amount)} ${res}`)
        .join(', ');

    const productionString = building.generates
        ? Object.entries(building.generates).map(([res, amount]) => `+${formatNumber(amount)} ${res}/s`).join(', ')
        : '';
    const consumptionString = building.consumes
        ? Object.entries(building.consumes).map(([res, amount]) => `-${formatNumber(amount)} ${res}/s`).join(', ')
        : '';
    const storageString = building.storage
        ? Object.entries(building.storage).map(([res, amount]) => `+${formatNumber(amount)} ${res} capacity`).join(', ')
        : '';

    return (
        <div style={{ padding: '10px', margin: '5px', border: '1px solid #eee', background: '#f9f9f9' }}>
            <strong>{building.name}</strong> {building.type !== 'storage' && `(Owned: ${count})`}
            <p style={{ margin: '5px 0', fontSize: '0.9em' }}>
                {productionString} {consumptionString} {storageString}
            </p>
            <button onClick={() => buyBuilding(buildingId)} disabled={!canAfford}>
                Build (Cost: {costString || 'Free'})
            </button>
        </div>
    );
};

export default BuildingItem;