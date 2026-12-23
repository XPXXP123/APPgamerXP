/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        gx: {
          dark: '#070b14',
          panel: '#0d1424',
          card: '#111a2e',
          line: '#1e293b',
          cyan: '#22d3ee',
          blue: '#3b82f6',
          glow: '#38bdf8'
        }
      },
      boxShadow: {
        neon: '0 0 24px rgba(34, 211, 238, 0.22)'
      },
      fontFamily: {
        display: ['Rajdhani', 'ui-sans-serif', 'system-ui', 'sans-serif']
      }
    }
  },
  plugins: []
}
