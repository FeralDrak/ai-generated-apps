import React from 'react';
import PerlinNoiseGenerator from './components/PerlinNoiseGenerator'; // Ajustez le chemin si nécessaire
import './App.css'; // Votre CSS global

function App() {
  return (
      <div className="App">
        <header className="App-header">
          {/* Autre contenu */}
        </header>
        <main>
          <PerlinNoiseGenerator />
        </main>
      </div>
  );
}

export default App;