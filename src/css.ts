// The CSS subset that the bundled renderer draws like a browser. It paints unknown colors black and
// drops other values it cannot read, so anything outside this list is refused instead of guessed.
// Each accepted form was compared with Chromium. See tests/paint.test.ts.
const names = new Set(
  (
    'transparent aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown ' +
    'burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod ' +
    'darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon ' +
    'darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey ' +
    'dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey ' +
    'honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral ' +
    'lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue ' +
    'lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine ' +
    'mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise ' +
    'mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered ' +
    'orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple red ' +
    'rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray ' +
    'slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen'
  ).split(' '),
)
const size = '(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:e[+-]?\\d+)?'
const unit = '(?:px|pt|pc|mm|cm|in)?'
const only = (pattern: string) => {
  const re = new RegExp(`^(?:${pattern})$`)
  return (v: string) => re.test(v)
}
const list = (a: string, b = a, c = b) => `\\(\\s*${a}\\s*,\\s*${b}\\s*,\\s*${c}\\s*(?:,\\s*[+-]?${size}\\s*)?\\)`
// The renderer misreads decimals outside percentages, percentage alpha and the slash form.
const notation = only(
  [
    '#(?:[\\da-fA-F]{3,4}|[\\da-fA-F]{6}|[\\da-fA-F]{8})',
    `rgba?${list('[+-]?\\d+')}`,
    `rgba?${list(`[+-]?${size}%`)}`,
    'rgb\\(\\s*\\d+\\s+\\d+\\s+\\d+\\s*\\)',
    `hsla?${list('-?\\d+', '\\d+%')}`,
  ].join('|'),
)
const color = (v: string) => names.has(v.toLowerCase()) || notation(v)
const solid = (v: string) => v === 'currentColor' || color(v)
const paint = (v: string) => {
  const link = /^url\(\s*#[\w.-]+\s*\)(\s+|$)/.exec(v)
  const rest = link ? v.slice(link[0].length) : v
  return rest === 'none' || solid(rest) || (!!link && !rest)
}
const alpha = only(`[+-]?${size}%?`)
const none = only('none')
const rules: Record<string, (v: string) => boolean> = {
  fill: paint,
  stroke: paint,
  color,
  'stop-color': solid,
  opacity: alpha,
  'fill-opacity': alpha,
  'stroke-opacity': alpha,
  'stop-opacity': alpha,
  'stroke-width': only(`\\+?${size}${unit}`),
  'stroke-dashoffset': only(`[+-]?${size}${unit}`),
  'stroke-dasharray': only(`none|${size}${unit}(?:(?:\\s*,\\s*|\\s+)${size}${unit})*`),
  'stroke-miterlimit': (v) => only(size)(v) && Number(v) >= 1,
  'stroke-linecap': only('butt|round|square'),
  'stroke-linejoin': only('miter|round|bevel'),
  'fill-rule': only('nonzero|evenodd'),
  'clip-rule': only('nonzero|evenodd'),
  'clip-path': only('none|url\\(\\s*#[\\w.-]+\\s*\\)'),
  display: only('none|inline|block'),
  visibility: only('visible|hidden|collapse'),
  isolation: only('auto|isolate'),
  'mix-blend-mode': only(
    'normal|multiply|screen|overlay|darken|lighten|color-dodge|color-burn|hard-light|soft-light|difference|exclusion|hue|saturation|color|luminosity',
  ),
  'paint-order': (v) => {
    const order = v.split(/\s+/)
    return (
      v === 'normal' ||
      (new Set(order).size === order.length && order.every((o) => /^(fill|stroke|markers)$/.test(o)))
    )
  },
  'shape-rendering': only('auto|optimizeSpeed|crispEdges|geometricPrecision'),
  'color-interpolation': only('auto|sRGB'),
}
// These draw nothing when set to none.
for (const name of 'mask filter vector-effect marker marker-start marker-mid marker-end'.split(' ')) rules[name] = none
// Text, filter and editor properties. They have no effect here because text and filters are refused.
const inert =
  /^(-inkscape-[a-z-]+|font(-[a-z]+)*|text(-[a-z]+)*|(line-height|letter-spacing|word-spacing|writing-mode|direction|unicode-bidi|white-space)|(dominant|alignment)-baseline|baseline-shift|shape-(padding|margin|inside|subtract)|solid-(color|opacity)|(color|image)-rendering|color-interpolation-filters|enable-background|overflow|clip|pointer-events)$/

// XML white space, also when written as &#9; or &#10;. Wider Unicode spaces are not separators in CSS.
export const flat = (v: string) => v.replace(/[ \t\r\n]+/g, ' ').replace(/^ | $/g, '')
export const unsafe = (v: string) =>
  /javascript:|data:|file:|@import|image-set\(|src\(|\\|\/\*/i.test(v) ||
  /url\s*\(/i.test(v.replace(/url\(\s*['"]?#[\w.-]+['"]?\s*\)/gi, ''))

export function inspectAttribute(name: string, value: string) {
  if (name === 'style') inspectDeclarations(value)
  else if (Object.hasOwn(rules, name)) {
    if (!rules[name](value) || /[^\S ]/.test(value)) throw Error(rules[name] === none ? 'unsupported' : 'paint')
  } else if (/\b(var|calc|env|min|max|clamp)\(/i.test(value)) throw Error('paint')
}
// The renderer loses the declaration after an empty one, so only a final semicolon may be left over.
function inspectDeclarations(css: string) {
  const parts = css.split(';')
  if (!parts[parts.length - 1].trim()) parts.pop()
  for (const part of parts) {
    const colon = part.indexOf(':')
    const name = flat(part.slice(0, Math.max(0, colon)))
    const value = flat(part.slice(colon + 1))
    if (Object.hasOwn(rules, name)) inspectAttribute(name, value)
    else if (!inert.test(name) || !/^(?:[^'"!{}]|'[^']*'|"[^"]*")+$/.test(value)) throw Error('paint')
  }
}
// Class rules only. Every declaration follows the same rules as an inline style.
export function inspectStylesheet(style: Element) {
  const css = flat(style.textContent ?? '')
  if (css.includes('@') || unsafe(css)) throw Error('unsafe')
  const blocks = css.split('}')
  if (blocks.length > 2001) throw Error('size')
  if (
    style.childElementCount ||
    [...style.attributes].some((a) => !/^(id|type|space)$/.test(a.localName)) ||
    !/^(text\/css)?$/.test(style.getAttribute('type') ?? '') ||
    blocks.pop()!.trim()
  )
    throw Error('paint')
  for (const block of blocks) {
    const [classes, body, extra] = block.split('{')
    if (
      body === undefined ||
      extra !== undefined ||
      !classes.split(',').every((c) => /^\.[\w-]+$/.test(flat(c)))
    )
      throw Error('paint')
    inspectDeclarations(body)
  }
}
