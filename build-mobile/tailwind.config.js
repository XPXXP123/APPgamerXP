/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: { 50: '#f3f9fc', 100: '#e3eff5', 200: '#c8dae4', 300: '#a9c0ce', 400: '#8da7b7', 500: '#7790a1', 600: '#3b5366', 700: '#263b4c', 800: '#172938', 900: '#0c1824', 950: '#060d15' },
        brand: { 50: '#ecfcff', 100: '#cff6fe', 200: '#a3ecfb', 300: '#6adef5', 400: '#33cbe9', 500: '#16b3d4', 600: '#0b8fb0', 700: '#0e6f8b', 800: '#13566b', 900: '#123f50', 950: '#072733' },
        tide: { 50: '#eff6ff', 100: '#dbe9ff', 200: '#bcd6ff', 300: '#93bcff', 400: '#669dfa', 500: '#437fea', 600: '#2f63cd', 700: '#284fa4', 800: '#233f7c', 900: '#1d315c', 950: '#131f3b' },
        royal: { 50: '#f3f3ff', 100: '#e6e6ff', 200: '#cfd0ff', 300: '#b1b2fd', 400: '#9290f5', 500: '#7a75e8', 600: '#635bcf', 700: '#4f48a8', 800: '#3d3981', 900: '#2d2b5e', 950: '#1c1a3d' },
        gx: {
          dark: '#060d15',
          panel: '#0c1824',
          card: '#172938',
          line: '#263b4c',
          cyan: '#33cbe9',
          blue: '#437fea',
          glow: '#6adef5'
        }
      },
      borderRadius: {
        panel: '6px',
        control: '4px'
      },
      boxShadow: {
        neon: '0 0 20px rgba(51, 203, 233, 0.18)'
      },
      fontFamily: {
        display: ['Chakra Petch', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        body: ['Archivo', 'ui-sans-serif', 'system-ui', 'sans-serif']
      },
      transitionTimingFunction: {
        gx: 'cubic-bezier(0.2, 0.8, 0.2, 1)'
      }
    }
  },
  plugins: []
}
