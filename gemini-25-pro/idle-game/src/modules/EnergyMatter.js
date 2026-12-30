// src/modules/EnergyMatter.js
import React, { useContext } from 'react';
import { GameContext } from '../GameContext';
import ResourceDisplay from '../components/ResourceDisplay';
import BuildingItem from '../components/BuildingItem';

const EnergyMatter = () => {
    const { manualClick } = useContext(GameContext);
    return (
        <div style={{ border: '2px solid blue', padding: '10px', margin: '10px' }}>
            <h2>Module: Énergie & Matière</h2>
            <ResourceDisplay resourceId="energy" />
            <ResourceDisplay resourceId="matter" />
            {/* Manual Clicks */}
            <button onClick={() => manualClick('manualEnergy')}>+1 Energy</button>
            <button onClick={() => manualClick('manualMatter')}>+1 Matter</button>
            <hr/>
            {/* Buildings */}
            <BuildingItem buildingId="solarPanel" />
            <BuildingItem buildingId="extractor" />
            <BuildingItem buildingId="battery" />
            <BuildingItem buildingId="silo" />
        </div>
    );
};
export default EnergyMatter;