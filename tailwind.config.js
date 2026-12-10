/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./src/renderer/index.html', './src/renderer/src/**/*.{ts,tsx}'],
  theme: {
    // HIG corner radii: 6 (controls, rows), 8, 10, 12 (sheets, popovers).
    borderRadius: {
      none: '0',
      sm: '6px',
      md: '8px',
      lg: '10px',
      xl: '12px',
      full: '9999px'
    },
    extend: {
      colors: {
        accent: 'rgb(var(--accent) / <alpha-value>)',
        content: 'rgb(var(--content) / <alpha-value>)',
        red: 'rgb(var(--red) / <alpha-value>)',
        label: {
          DEFAULT: 'var(--label)',
          2: 'var(--label-2)',
          3: 'var(--label-3)',
          4: 'var(--label-4)'
        },
        separator: 'var(--separator)',
        fill: {
          1: 'var(--fill-1)',
          2: 'var(--fill-2)',
          3: 'var(--fill-3)',
          4: 'var(--fill-4)'
        },
        'selection-inactive': 'var(--selection-inactive)'
      },
      borderWidth: {
        hairline: '0.5px'
      },
      borderColor: {
        DEFAULT: 'var(--separator)'
      },
      fontFamily: {
        // SF Pro for the interface, New York for entry text. Both ship with
        // macOS, so nothing is bundled.
        sans: ['-apple-system', 'BlinkMacSystemFont', 'system-ui', 'sans-serif'],
        serif: ['ui-serif', 'New York', 'Georgia', 'serif'],
        mono: ['ui-monospace', 'SF Mono', 'Menlo', 'monospace']
      }
    }
  },
  plugins: []
}
