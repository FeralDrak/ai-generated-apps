import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createNoise2D } from 'simplex-noise';
import './PerlinNoiseGenerator.css'; // Fichier CSS pour un peu de style

const SIZE = 512; // Taille du canvas

// Fonction utilitaire pour parser une couleur hexadécimale en RGB
function hexToRgb(hex) {
    const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
    return result ? {
        r: parseInt(result[1], 16),
        g: parseInt(result[2], 16),
        b: parseInt(result[3], 16)
    } : null;
}

// Fonction utilitaire pour l'interpolation linéaire entre deux nombres
function lerp(a, b, t) {
    return a + (b - a) * t;
}

// Fonction pour obtenir la couleur interpolée à partir du gradient
function getColorFromGradient(value, sortedColors) {
    if (!sortedColors || sortedColors.length === 0) {
        // Cas par défaut si aucune couleur n'est définie
        const gray = Math.floor(value * 255);
        return `rgb(${gray}, ${gray}, ${gray})`;
    }

    if (sortedColors.length === 1 || value <= sortedColors[0].value) {
        return sortedColors[0].color;
    }

    if (value >= sortedColors[sortedColors.length - 1].value) {
        return sortedColors[sortedColors.length - 1].color;
    }

    // Trouver les deux couleurs entre lesquelles interpoler
    let color1, color2;
    for (let i = 0; i < sortedColors.length - 1; i++) {
        if (value >= sortedColors[i].value && value <= sortedColors[i + 1].value) {
            color1 = sortedColors[i];
            color2 = sortedColors[i + 1];
            break;
        }
    }

    if (!color1 || !color2) {
        // Fallback (ne devrait pas arriver si trié correctement)
        return sortedColors[0].color;
    }

    const rgb1 = hexToRgb(color1.color);
    const rgb2 = hexToRgb(color2.color);

    if (!rgb1 || !rgb2) return 'rgb(0,0,0)'; // Fallback en cas d'erreur de parsing

    // Calculer le facteur d'interpolation normalisé entre les deux points
    const t = (value - color1.value) / (color2.value - color1.value);

    // Interpoler chaque composante de couleur
    const r = Math.floor(lerp(rgb1.r, rgb2.r, t));
    const g = Math.floor(lerp(rgb1.g, rgb2.g, t));
    const b = Math.floor(lerp(rgb1.b, rgb2.b, t));

    return `rgb(${r}, ${g}, ${b})`;
}

function PerlinNoiseGenerator() {
    const canvasRef = useRef(null);
    const [octaves, setOctaves] = useState(4);
    const [persistence, setPersistence] = useState(0.5);
    const [scale, setScale] = useState(64); // Échelle pour zoomer/dézoomer le bruit
    const [colors, setColors] = useState([
        { id: 1, color: '#000000', value: 0 },
        { id: 2, color: '#ffffff', value: 1 },
    ]);

    // Instance de bruit (créée une seule fois)
    const noise2D = useRef(createNoise2D());

    // --- Gestion des couleurs ---
    const addColor = () => {
        // Ajoute une nouvelle couleur à la fin (valeur 1.0 par défaut)
        // ou au milieu si possible
        const sortedValues = [...colors].sort((a, b) => a.value - b.value).map(c => c.value);
        const lastValue = sortedValues.length > 0 ? sortedValues[sortedValues.length - 1] : 0;
        const newValue = Math.min(1, (lastValue + 1) / 2); // Suggestion de position

        const newColor = {
            id: Date.now(), // Utiliser un ID unique
            color: '#cccccc', // Gris par défaut
            value: Math.round(newValue * 100) / 100, // Arrondi à 2 décimales
        };
        setColors([...colors, newColor]);
    };

    const removeColor = (idToRemove) => {
        if (colors.length <= 1) return; // Garde au moins une couleur
        setColors(colors.filter(color => color.id !== idToRemove));
    };

    const updateColor = (id, newColorValue) => {
        setColors(colors.map(color =>
            color.id === id ? { ...color, color: newColorValue } : color
        ));
    };

    const updateValue = (id, newValue) => {
        // Clamp value between 0 and 1
        const clampedValue = Math.max(0, Math.min(1, parseFloat(newValue) || 0));
        setColors(colors.map(color =>
            color.id === id ? { ...color, value: clampedValue } : color
        ));
    };

    // --- Génération et Dessin du Bruit ---
    const drawNoise = useCallback(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const imageData = ctx.createImageData(SIZE, SIZE);
        const data = imageData.data;

        // Trier les couleurs par leur valeur pour l'interpolation
        const sortedColors = [...colors].sort((a, b) => a.value - b.value);

        for (let y = 0; y < SIZE; y++) {
            for (let x = 0; x < SIZE; x++) {
                let totalNoise = 0;
                let frequency = 1;
                let amplitude = 1;
                let maxValue = 0; // Pour normalisation

                for (let i = 0; i < octaves; i++) {
                    totalNoise += noise2D.current(
                        (x * frequency) / scale,
                        (y * frequency) / scale
                    ) * amplitude;

                    maxValue += amplitude;
                    amplitude *= persistence;
                    frequency *= 2;
                }

                // Normaliser la valeur entre 0 et 1
                // La sortie de simplex-noise est [-1, 1]. La somme pondérée est [-maxValue, maxValue].
                const normalizedValue = (totalNoise / maxValue + 1) / 2;

                // Obtenir la couleur correspondante depuis le gradient
                const colorString = getColorFromGradient(normalizedValue, sortedColors);
                const rgb = hexToRgb(colorString) || { // Si getColorFromGradient retourne rgb()
                    r: parseInt(colorString.slice(4, colorString.indexOf(',')), 10),
                    g: parseInt(colorString.slice(colorString.indexOf(',') + 1, colorString.lastIndexOf(',')), 10),
                    b: parseInt(colorString.slice(colorString.lastIndexOf(',') + 1, -1), 10)
                } || {r:0, g:0, b:0}; // Fallback noir


                const index = (y * SIZE + x) * 4;
                data[index] = rgb.r;     // R
                data[index + 1] = rgb.g; // G
                data[index + 2] = rgb.b; // B
                data[index + 3] = 255;   // A (Opaque)
            }
        }

        ctx.putImageData(imageData, 0, 0);
    }, [octaves, persistence, scale, colors, noise2D]); // Inclure noise2D car c'est une ref externe

    // Redessiner lorsque les paramètres changent
    useEffect(() => {
        drawNoise();
    }, [drawNoise]); // drawNoise inclut toutes les dépendances nécessaires

    return (
        <div className="perlin-container">
            <h2>Générateur de Bruit de Perlin 2D</h2>
            <div className="controls">
                {/* Contrôles Octaves & Persistence */}
                <div className="slider-group">
                    <label htmlFor="octaves">Octaves: {octaves}</label>
                    <input
                        type="range"
                        id="octaves"
                        min="1"
                        max="10"
                        value={octaves}
                        onChange={(e) => setOctaves(parseInt(e.target.value, 10))}
                    />
                </div>
                <div className="slider-group">
                    <label htmlFor="persistence">Persistance: {persistence.toFixed(2)}</label>
                    <input
                        type="range"
                        id="persistence"
                        min="0.1"
                        max="1.0"
                        step="0.05"
                        value={persistence}
                        onChange={(e) => setPersistence(parseFloat(e.target.value))}
                    />
                </div>
                <div className="slider-group">
                    <label htmlFor="scale">Échelle (Zoom): {scale}</label>
                    <input
                        type="range"
                        id="scale"
                        min="8"
                        max="256"
                        step="4"
                        value={scale}
                        onChange={(e) => setScale(parseInt(e.target.value, 10))}
                    />
                </div>

                {/* Contrôles des Couleurs */}
                <div className="color-controls">
                    <h3>Gradient de Couleurs</h3>
                    <button onClick={addColor} className="add-color-btn">Ajouter une couleur</button>
                    <div className="color-list">
                        {[...colors].sort((a,b) => a.value - b.value).map((colorItem) => (
                            <div key={colorItem.id} className="color-item">
                                <input
                                    type="color"
                                    value={colorItem.color}
                                    onChange={(e) => updateColor(colorItem.id, e.target.value)}
                                />
                                <input
                                    type="number"
                                    min="0"
                                    max="1"
                                    step="0.01"
                                    value={colorItem.value}
                                    onChange={(e) => updateValue(colorItem.id, e.target.value)}
                                    className="color-value-input"
                                />
                                <span>({colorItem.value.toFixed(2)})</span>
                                <button
                                    onClick={() => removeColor(colorItem.id)}
                                    disabled={colors.length <= 1} // Désactiver si c'est la dernière couleur
                                    className="remove-color-btn"
                                >
                                    ✕
                                </button>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            <div className="canvas-container">
                <canvas ref={canvasRef} width={SIZE} height={SIZE}></canvas>
            </div>
        </div>
    );
}

export default PerlinNoiseGenerator;