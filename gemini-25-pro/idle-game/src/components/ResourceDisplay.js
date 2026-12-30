// src/components/ResourceDisplay.js
import React, { useContext } from 'react';
import { GameContext } from '../GameContext';

const ResourceDisplay = ({ resourceId }) => {
    const { gameState, formatNumber } = useContext(GameContext);
    const resource = gameState[resourceId];

    if (!resource || (!resource.discovered && typeof resource.discovered !== 'undefined')) {
        return null; // Don't display undiscovered resources
    }

    const name = resourceId.charAt(0).toUpperCase() + resourceId.slice(1).replace(/([A-Z])/g, ' $1'); // Format name

    return (
        <div style={{ margin: '5px 0', padding: '5px', border: '1px solid #ccc', borderRadius: '4px' }}>
            <strong>{name}:</strong> {formatNumber(resource.current)} / {formatNumber(resource.capacity)}
            <br />
            <small>({formatNumber(resource.perSecond)}/s)</small>
        </div>
    );
};

export default ResourceDisplay;