/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        satoshi: ['Satoshi', 'Inter', 'sans-serif'],
        cabinet: ['"Cabinet Grotesk"', 'system-ui', 'sans-serif'],
        inter: ['Inter', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        page: 'var(--color-page)',
        dash: 'var(--dashboard-page-bg)',
        surface: 'var(--color-surface)',
        'surface-muted': 'var(--color-surface-muted)',
        panel: 'var(--color-panel)',
        card: 'var(--stat-card-container-bg)',
        'card-inner': 'var(--stat-card-bg)',
        'card-hover': 'var(--stat-card-bg-hover)',
        line: 'var(--color-border-subtle)',
        'line-muted': 'var(--color-border-muted)',
        fg: 'var(--pxxl-text-primary)',
        muted: 'var(--pxxl-text-muted)',
        soft: 'var(--pxxl-text-soft)',
        brand: { DEFAULT: '#ff63f9', hover: '#ff2ec4', soft: 'var(--color-brand-primary-soft)' },
        btn: {
          border: 'var(--color-button-border)', surface: 'var(--color-button-surface)', hover: 'var(--color-button-hover)',
          secondary: 'var(--color-button-secondary)', 'secondary-hover': 'var(--color-button-secondary-hover)', 'secondary-text': 'var(--color-button-secondary-text)',
        },
        danger: '#ef4444', success: '#22c55e', warning: '#f59e0b', info: '#7cc4ff',
      },
      borderRadius: { lg: '8px', xl: '12px', '2xl': '16px' },
      keyframes: {
        'fade-in': { from: { opacity: 0, transform: 'translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
        'scale-in': { from: { opacity: 0, transform: 'scale(.97)' }, to: { opacity: 1, transform: 'none' } },
      },
      animation: { 'fade-in': 'fade-in .18s ease-out', 'scale-in': 'scale-in .16s ease-out' },
    },
  },
  plugins: [
    function ({ addVariant }) {
      addVariant('light', 'html.light &');
    },
  ],
};
