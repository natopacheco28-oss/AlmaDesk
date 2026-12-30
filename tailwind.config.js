export default {
  content: ['./index.html', './src/renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        alma: {
          900: '#1E3A3A',
          700: '#2F5E5B',
          300: '#A7D3C9',
          200: '#DCEBE7'
        }
      },
      boxShadow: {
        soft: '0 12px 35px rgba(30,58,58,.08)'
      }
    }
  },
  plugins: []
};
