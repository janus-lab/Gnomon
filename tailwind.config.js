/**
 * Colour scheme tokens (src/domains/theme/color-schemes.ts): primary-* and gray-* are
 * CSS variables ("r, g, b") set in src/style/main.css (Classic values) and by
 * applyColorScheme(). Function values keep bg-opacity / text-opacity working.
 */
const token = (name) => ({ opacityVariable, opacityValue }) => {
  if (opacityValue !== undefined) return `rgba(var(--nomie-${name}), ${opacityValue})`
  if (opacityVariable !== undefined) return `rgba(var(--nomie-${name}), var(${opacityVariable}, 1))`
  return `rgb(var(--nomie-${name}))`
}
const scale = (prefix, steps) => Object.fromEntries(steps.map((s) => [s, token(`${prefix}-${s}`)]))

module.exports = {
  purge: [
    './**/*.svelte', // Look for .svelte files
    './**/*.html', // Look for .html files
  ],
  darkMode: 'class', // or 'media' or 'class'
  theme: {
    screens: {
      sm: '0px',
      md: '325px',
      lg: '500px',
      xl: '900px',
      '2xl': '1200px',
    },
    fontSize: {
      xs: '.75rem',
      sm: '.875rem',
      tiny: '.875rem',
      base: '1rem',
      lg: '1.125rem',
      xl: '1.25rem',
      '2xl': '1.5rem',
      '3xl': '1.875rem',
      '4xl': '2.25rem',
      '5xl': '3rem',
      '6xl': '4rem',
      '7xl': '5rem',
    },
    extend: {
      colors: {
        gray: scale('gray', ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950']),
        primary: {
          DEFAULT: token('primary'),
          ...scale('primary', ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900']),
        },
      },
    },
  },
  variants: {
    backgroundColor: ['hover', 'responsive', 'focus', 'dark'],
    textColor: ['hover', 'responsive', 'focus', 'dark'],
    // Focus rings for keyboard focus only (focus-visible): a tap must not leave a ring
    extend: { ringWidth: ['focus-visible'] },
  },
  plugins: [require('@tailwindcss/line-clamp'), require('@tailwindcss/typography')],
}
