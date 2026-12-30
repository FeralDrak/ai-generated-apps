// src/modules/Industry.js
import React, { useContext } from 'react';
import { GameContext } from '../GameContext';
import ResourceDisplay from '../components/ResourceDisplay';
import BuildingItem from '../components/BuildingItem';

const Industry = () => {
    const { gameState } = useContext(GameContext);

    // Check if any industrial building tech is unlocked to show the module
    const industryUnlocked = ['unlockRefinery', 'unlockComponents'].some(techId => gameState.research.completed.includes(techId));

    if (!industryUnlocked) {
        return (
            <div style={{ border: '2px solid purple', padding: '10px', margin: '10px', color: '#aaa' }}>
                <h2>Module: Industry (Locked)</h2>
                <p>Requires relevant processing research (e.g., Raffinage).</p>
            </div>
        )
    }

    return (
        <div style={{ border: '2px solid purple', padding: '10px', margin: '10px' }}>
            <h2>Module: Industry</h2>
            <p>Refine raw materials and build complex components.</p>
            <ResourceDisplay resourceId="rareMetal" />
            <ResourceDisplay resourceId="component" />

            <BuildingItem buildingId="refinery" />
            <BuildingItem buildingId="componentFactory" />
            {/* Add more industrial buildings as needed */}
        </div>
    );
};
export default Industry;