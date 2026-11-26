/**
 * Hover styles only where something can really hover (mouse, trackpad).
 * On a touch screen :hover sticks after a tap until the next tap elsewhere (a pressed
 * title stayed grey, a value button stayed shrunk with a ring). Every rule with
 * :hover is moved into @media (hover: hover); other selectors of the same rule stay.
 * This is Tailwind 3's `hoverOnlyWhenSupported` (Tailwind 2 here has no such option).
 */
const hoverOnlyWhenSupported = () => ({
  postcssPlugin: 'nomie-hover-only-when-supported',
  Rule(rule, { AtRule }) {
    if (!rule.selector || !rule.selector.includes(':hover')) return
    for (let p = rule.parent; p; p = p.parent) {
      if (p.type === 'atrule' && p.name === 'media' && p.params.includes('hover: hover')) return
      if (p.type === 'atrule' && /keyframes/.test(p.name)) return
    }
    const withHover = rule.selectors.filter((s) => s.includes(':hover'))
    const others = rule.selectors.filter((s) => !s.includes(':hover'))
    const media = new AtRule({ name: 'media', params: '(hover: hover)' })
    media.append(rule.clone({ selectors: withHover }))
    rule.before(media)
    if (others.length) rule.selectors = others
    else rule.remove()
  },
})
hoverOnlyWhenSupported.postcss = true

module.exports = {
  plugins: [require('tailwindcss'), hoverOnlyWhenSupported(), require('autoprefixer')],
}
