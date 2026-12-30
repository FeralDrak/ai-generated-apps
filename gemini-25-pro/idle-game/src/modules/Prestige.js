// src/modules/Prestige.js
import React, { useContext } from 'react';
import { GameContext } from '../GameContext';

const Prestige = () => {
    const { gameState, performPrestige, formatNumber } = useContext(GameContext);
    const { canPrestige, prestigeRequirement, legacyPoints } = gameState;

    return (
        <div style={{ border: '2px solid gold', padding: '10px', margin: '10px' }}>
            <h2>Module: Héritage & Transcendance</h2>
            <p>Points d'Héritage: {formatNumber(legacyPoints.current)}</p>
            <p>Bonus Production Actuel: x{formatNumber(legacyPoints.productionBonus)}</p>
            <p>Condition pour transcender: Atteindre {formatNumber(prestigeRequirement)} Énergie.</p>

            {canPrestige ? (
                <button onClick={performPrestige} style={{backgroundColor: 'gold', padding: '10px', border: '1px solid black'}}>
                    TRANSCENDER ! (Réinitialise la progression pour des bonus permanents)
                </button>
            ) : (
                <p>Condition non remplie.</p>
            )}

            {/* Add section here later to spend Legacy Points on permanent upgrades */}
            {legacyPoints.current > 0 && (
                <div style={{marginTop: '15px'}}>
                    <h4>Améliorations d'Héritage (Exemple)</h4>
                    {/* <button>Acheter +5% Bonus Global (Coût: 5 LP)</button> */}
                    <p>(Implémentation des achats à faire)</p>
                </div>
            )}
        </div>
    );
};
export default Prestige;