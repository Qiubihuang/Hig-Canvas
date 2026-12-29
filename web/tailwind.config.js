/** @type {import('tailwindcss').Config} */
export default {
  content: { relative: true, files: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'] },
  theme: {
    extend: {
      colors: {
        canvas: '#141414',
        surface: '#1E1E1F',
        card: '#19191B',
        elevated: '#232326',
        // Shared control states, independent of media and warning colors.
        ui: {
          50:'#fafafa',100:'#f5f5f5',200:'#e6e6e6',300:'#d5d5d5',400:'#c2c2c2',
          500:'#adadad',600:'#595959',700:'#404040',800:'#323232',900:'#242424',950:'#171717',
        },
      },
      fontFamily: {
        sans: [
          '"PingFang SC"',
          '"HarmonyOS Sans SC"',
          '"Microsoft YaHei UI"',
          '"Microsoft YaHei"',
          'Inter',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
      },
      boxShadow: {
        floating: '0 20px 50px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.08)',
        nodeSelected: '0 0 0 1.5px rgba(255, 255, 255, 0.8), 0 18px 42px rgba(0, 0, 0, 0.55)',
      },
    },
  },
  plugins: [],
};
