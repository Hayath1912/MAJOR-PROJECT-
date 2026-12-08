/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        forest: {
          950: '#071F18',
          900: '#0E3B2E',
          800: '#164E3E',
          700: '#246350',
        },
        sage: {
          100: '#EDF2ED',
          200: '#D8E2D7',
          300: '#BACAB8',
          400: '#84A98C',
          500: '#52796F',
        },
        ivory: {
          50: '#FAF9F5',
          100: '#F4F2EA',
          200: '#E7E4D8',
        },
      },
      fontFamily: {
        display: ['"Newsreader"', '"Playfair Display"', 'Georgia', 'serif'],
        sans: ['"Plus Jakarta Sans"', '"Inter"', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        soft: '0 4px 20px -2px rgba(14, 59, 46, 0.06)',
        card: '0 10px 30px -6px rgba(14, 59, 46, 0.12)',
      },
    },
  },
  plugins: [],
};
