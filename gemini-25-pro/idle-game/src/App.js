// src/App.js
import React from 'react';
import { GameProvider } from './GameContext';
import EnergyMatter from './modules/EnergyMatter';
import Research from './modules/Research';
import Exploration from './modules/Exploration';
import Industry from './modules/Industry';
import Prestige from './modules/Prestige';
import './App.css'; // Optional: for basic body styling

function App() {
  return (
      <GameProvider>
        <div className="App">
          <h1>🚀 Idle Space Explorer (React Prototype) 🌌</h1>
          <div style={{ display: 'flex', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 45%', minWidth: '300px'}}>
              <EnergyMatter />
              <Research />
            </div>
            <div style={{ flex: '1 1 45%', minWidth: '300px'}}>
              <Exploration />
              <Industry />
              <Prestige />
            </div>
          </div>
        </div>
      </GameProvider>
  );
}

export default App;

// Optional: src/App.css basic styling
// body { font-family: sans-serif; padding: 10px; }
// button { margin: 5px; padding: 8px 12px; cursor: pointer; }
// button:disabled { cursor: not-allowed; opacity: 0.6; }