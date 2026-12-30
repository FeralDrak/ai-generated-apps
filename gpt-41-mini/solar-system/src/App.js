import React, { useState, useEffect } from 'react';

const ASTRES = [
  {
    name: 'Mercure',
    distance: 58,
    radius: 2.44,
    orbitPeriod: 88,
    color: '#bfb8a5',
    description:
        "Mercure est la planète la plus proche du Soleil. Sa surface est rocailleuse et très cratérisée.",
  },
  {
    name: 'Vénus',
    distance: 108,
    radius: 6.05,
    orbitPeriod: 225,
    color: '#e2c699',
    description:
        "Vénus est connue pour son épaisse atmosphère toxique et son effet de serre intense.",
  },
  {
    name: 'Terre',
    distance: 150,
    radius: 6.37,
    orbitPeriod: 365,
    color: '#4da6ff',
    description:
        "La Terre est la seule planète connue pour abriter la vie, avec de l'eau liquide à sa surface.",
  },
  {
    name: 'Mars',
    distance: 228,
    radius: 3.39,
    orbitPeriod: 687,
    color: '#d14a28',
    description:
        "Mars est la planète rouge, caractérisée par son sol riche en oxyde de fer.",
  },
  {
    name: 'Jupiter',
    distance: 778,
    radius: 69.9,
    orbitPeriod: 4333,
    color: '#d9b382',
    description:
        "Jupiter est la plus grande planète du système solaire, une géante gazeuse avec une grande tache rouge.",
  },
  {
    name: 'Saturne',
    distance: 1427,
    radius: 58.2,
    orbitPeriod: 10759,
    color: '#f5dfb1',
    description:
        "Saturne est célèbre pour ses anneaux spectaculaires composés de glace et de poussière.",
  },
  {
    name: 'Uranus',
    distance: 2871,
    radius: 25.4,
    orbitPeriod: 30687,
    color: '#7fffd4',
    description:
        "Uranus est une géante de glace avec une inclinaison axiale unique qui provoque des saisons extrêmes.",
  },
  {
    name: 'Neptune',
    distance: 4495,
    radius: 24.6,
    orbitPeriod: 60190,
    color: '#346cb0',
    description:
        "Neptune est la planète la plus éloignée, connue pour ses vents violents et sa couleur bleu intense.",
  },
];

const SCALE_DIST = 0.1; // Pour réduire les distances à l'écran
const SCALE_RADIUS = 4; // Pour agrandir les tailles des planètes

function App() {
  const [selectedPlanet, setSelectedPlanet] = useState(null);
  const [time, setTime] = useState(0);

  // Animation : incrément du temps pour l'orbite
  useEffect(() => {
    const interval = setInterval(() => {
      setTime((t) => t + 1);
    }, 40);
    return () => clearInterval(interval);
  }, []);

  const centerX = 400;
  const centerY = 400;

  return (
      <div style={styles.container}>
        <h1>Système Solaire</h1>
        <div style={{ position: 'relative', width: 800, height: 800, backgroundColor: '#000c1a', borderRadius: '50%' }}>
          {/* Soleil */}
          <div
              style={{
                ...styles.soleil,
                left: centerX - 30,
                top: centerY - 30,
                boxShadow: '0 0 30px 15px #ffdd33',
              }}
              title="Soleil"
              onClick={() => setSelectedPlanet(null)}
          >
            ☀
          </div>

          {/* Orbits */}
          {ASTRES.map((planet, idx) => (
              <div
                  key={planet.name + '-orbit'}
                  style={{
                    position: 'absolute',
                    border: '1px dashed #555',
                    borderRadius: '50%',
                    width: `${planet.distance * 2 * SCALE_DIST}px`,
                    height: `${planet.distance * 2 * SCALE_DIST}px`,
                    top: centerY - planet.distance * SCALE_DIST,
                    left: centerX - planet.distance * SCALE_DIST,
                    pointerEvents: 'none',
                  }}
                  aria-hidden="true"
              ></div>
          ))}

          {/* Planètes animées */}
          {ASTRES.map((planet) => {
            const distancePx = planet.distance * SCALE_DIST;
            // Calcul angle selon la période orbitale et le temps
            // L'angle tourne à vitesse inversement proportionnelle à la période
            const angle = ((time / planet.orbitPeriod) * 2 * Math.PI) % (2 * Math.PI);

            const x = centerX + distancePx * Math.cos(angle);
            const y = centerY + distancePx * Math.sin(angle);

            return (
                <div
                    key={planet.name}
                    style={{
                      ...styles.planete,
                      backgroundColor: planet.color,
                      width: planet.radius * SCALE_RADIUS * 2,
                      height: planet.radius * SCALE_RADIUS * 2,
                      borderRadius: '50%',
                      position: 'absolute',
                      left: x - planet.radius * SCALE_RADIUS,
                      top: y - planet.radius * SCALE_RADIUS,
                      cursor: 'pointer',
                      boxShadow: '0 0 8px 2px ' + planet.color,
                      transition: 'transform 0.3s',
                    }}
                    onClick={() => setSelectedPlanet(planet)}
                    title={planet.name}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setSelectedPlanet(planet);
                    }}
                ></div>
            );
          })}
        </div>

        {/* Infos planètes */}
        <div style={styles.info}>
          {selectedPlanet ? (
              <>
                <h2>{selectedPlanet.name}</h2>
                <p>{selectedPlanet.description}</p>
                <ul>
                  <li>
                    <b>Distance au Soleil :</b> {selectedPlanet.distance} millions de kilomètres
                  </li>
                  <li>
                    <b>Rayon :</b> {selectedPlanet.radius} milliers de kilomètres
                  </li>
                  <li>
                    <b>Période orbitale :</b> {selectedPlanet.orbitPeriod} jours terrestres
                  </li>
                  <li>
                    <b>Couleur :</b> <span style={{ color: selectedPlanet.color }}>{selectedPlanet.color}</span>
                  </li>
                </ul>
                <button onClick={() => setSelectedPlanet(null)} style={styles.btnClose}>
                  Fermer
                </button>
              </>
          ) : (
              <p>Clique sur une planète pour voir ses infos.</p>
          )}
        </div>

        <footer style={{ marginTop: 20, fontSize: 12, color: '#888' }}>
          Ressources : Données simplifiées, animation React + CSS.
        </footer>
      </div>
  );
}

const styles = {
  container: {
    fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
    color: 'white',
    maxWidth: 900,
    margin: '0 auto',
    padding: 20,
    userSelect: 'none',
  },
  soleil: {
    position: 'absolute',
    width: 60,
    height: 60,
    borderRadius: '50%',
    backgroundColor: 'yellow',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    fontSize: 40,
    color: '#ffaa00',
    cursor: 'pointer',
  },
  planete: {
    // styles dynamiques dans le code JSX
  },
  info: {
    marginTop: 20,
    padding: 15,
    backgroundColor: '#222',
    borderRadius: 10,
    minHeight: 130,
  },
  btnClose: {
    marginTop: 10,
    padding: '6px 15px',
    fontSize: 14,
    cursor: 'pointer',
    borderRadius: 5,
    border: 'none',
    backgroundColor: '#444',
    color: '#eee',
  },
};

export default App;