/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        graphite: {
          950: '#0d0f12',
          900: '#13161b',
          850: '#181c22',
          800: '#1e232b',
          750: '#252b35',
          700: '#2e3642',
          600: '#3f4959',
        },
        accent: {
          blue: '#3b82f6',
          cyan: '#06b6d4',
          amber: '#f59e0b',
          orange: '#f97316',
          emerald: '#10b981',
          crimson: '#ef4444',
        },
      },
      fontFamily: {
        sans: ['"Inter"', '"Noto Sans SC"', '"Microsoft YaHei"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Consolas"', 'monospace'],
      },
    },
  },
  plugins: [],
};
