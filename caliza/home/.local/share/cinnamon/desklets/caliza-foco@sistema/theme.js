// Semantic colours/fonts for System, To-do and Focus (legacy Today still supported).
// Caliza: common.js selects the palette from the system Appearance signal.
// Valores muestreados en claude-caliza-desde-cero.png escalada a 1920×1080.
const PALETTES = {
    light: {
        title: '#293943',      // títulos y 25:00: tinta pizarra de la referencia (#2A3138/#28353C)
        text: '#293943',       // etiquetas y cifras (CPU, RAM, 6,4 / 16 GB… ≈#454A4D)
        muted: '#555554',      // «3 tareas pendientes», horas de la agenda
        eventTitle: '#3A3D40',
        sea: '#2C6E94',        // barra RAM, evento por defecto, hover del título
        olive: '#6B7A4B',      // barra disco
        track: 'rgba(142, 138, 132, 0.23)',
        graph: '#5E5D5A',
        graphFill: 'rgba(94, 93, 90, 0.10)',
        rule: 'rgba(142, 138, 132, 0.22)',
        ring: 'rgba(142, 138, 132, 0.80)',
        card: 'rgba(244, 238, 230, 0.92)',
        cardHover: 'rgba(249, 243, 235, 0.95)',
        cardFocus: 'rgba(244, 238, 230, 0.97)',
        cardFocusHover: 'rgba(249, 243, 235, 0.98)',
        border: 'rgba(255, 255, 255, 0.78)',
        borderHover: 'rgba(255, 255, 255, 0.92)',
        shadow: 'rgba(42, 42, 42, 0.10)',
        button: '#2C6E94', buttonTop: '#3A7DA6', buttonBottom: '#286589',
        buttonHoverTop: '#4287B0', buttonHoverBottom: '#2E6F95', buttonActive: '#24597A',
        buttonBorder: 'rgba(255, 255, 255, 0.25)', buttonText: '#FFFFFF',
    },
};
// Both palettes expose identical semantic keys; mode changes keep existing actors.
PALETTES.dark = {...PALETTES.light,
 title:'#F3EDE3', text:'#F3EDE3', muted:'#BCC8CC', eventTitle:'#F3EDE3',
 sea:'#8BBBD5', olive:'#A8B88D', graph:'#BCC8CC', graphFill:'rgba(188, 200, 204, 0.12)',
 card:'rgba(37, 49, 57, 0.96)', cardHover:'rgba(44, 58, 67, 0.97)',
 cardFocus:'rgba(37, 49, 57, 0.97)', cardFocusHover:'rgba(44, 58, 67, 0.98)',
 border:'rgba(188, 200, 204, 0.18)', borderHover:'rgba(188, 200, 204, 0.28)',
 shadow:'rgba(0, 0, 0, 0.24)', track:'rgba(188, 200, 204, 0.23)',
 rule:'rgba(188, 200, 204, 0.22)', ring:'rgba(188, 200, 204, 0.80)',
 button:'#8BBBD5',buttonTop:'#9AC7DF',buttonBottom:'#8BBBD5',buttonText:'#172229',
 buttonHoverTop:'#AED5E9',buttonHoverBottom:'#9AC7DF',buttonActive:'#7BAAC4',
};
const MODE = 'light';
// Familias de Inter instaladas en ~/.local/share/fonts/caliza (Cairo elige el peso por familia).
const FONTS = { title: 'Inter Medium', timer: 'Inter', text: 'Inter', strong: 'Inter Medium' };
// El botón usa CSS de St: Inter 500 (Medium); 600 se veía más grueso que la foto.
// Reference card edges: 281→297 and 464→479 at 1672×941, ~18 px at 1920×1080.
// Each row starts after the rounded previous height + gap, so unequal card heights
// retain the exact same visual gap. Shift uses an 18px lattice about that row.
const GRID = { step: 18, x: 32, rows: { sistema: 69, hoy: 341, foco: 550, tareas: 341 } };
if (typeof module !== 'undefined') module.exports = { PALETTE: PALETTES[MODE], PALETTES, MODE, FONTS, GRID };
