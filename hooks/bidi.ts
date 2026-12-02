// The desktop sets each paragraph, list item, heading and table cell's
// direction from its first strong letter, as Unicode and HTML do: a line that
// opens in Persian runs right to left on the right edge. A line should run the
// way most of its words do instead. A mostly Persian line that opens with an
// English word, a file name or inline code ("Claude یه فایل...") gets an RLM
// (U+200F) as its first letter; a mostly English line that opens with a
// Persian word gets an LRM (U+200E). A mostly English line holding a Persian
// name or two stays left to right. A tie keeps the first letter's direction.
// Markdown syntax at the start of a line (lists, headings, quotes, wrapping
// emphasis) stays before the mark; fenced code blocks are left alone.

export const RLM = '\u200F'
export const LRM = '\u200E'

// Escapes, not the letters themselves: a literal U+FB1D decomposes into two
// code points and turns the class into U+05B4..U+FDFF (emoji, dashes, quotes).
const RTL_LETTER = '\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFF'
const LTR_LETTER = 'A-Za-z\\u00C0-\\u024F'
const HAS_RTL = new RegExp(`[${RTL_LETTER}]`)
// Marks count as letters: a line already marked is not marked again.
const FIRST_STRONG = new RegExp(`[${RTL_LETTER}${LTR_LETTER}${RLM}${LRM}]`)
// A Persian word may hold a ZWNJ (می‌کند); English words are letter runs.
const RTL_WORD = new RegExp(`[${RTL_LETTER}\\u200C]+`, 'g')
const LTR_WORD = new RegExp(`[${LTR_LETTER}]+`, 'g')
const CODE_SPAN = /`[^`\n]*`/g
const LINK_TARGET = /\]\([^)\s]*\)/g
const FENCE = /^\s*(```|~~~)/
const PREFIX =
  /^(\s*(?:>\s*)*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)?)([\s\S]*?)(\s*)$/
const EMPHASIS = /^([*_~]*)([\s\S]*?)([*_~]*)$/
const TABLE_ROW = /^\s*\|.*\|\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-{2,}/
const CELL_SEPARATOR = /(?<!\\)\|/

// Any Persian word in the prose: inline code and link targets (`پیکربندی`,
// a URL) do not count, so an English line quoting Persian code stays put.
export function isRtl(text: string): boolean {
  return HAS_RTL.test(text.replace(CODE_SPAN, '').replace(LINK_TARGET, ']'))
}

// What the desktop sees first, inline code included (it is drawn text) and
// link targets left out (they are not).
function opensRtl(text: string): boolean | undefined {
  const first = FIRST_STRONG.exec(text.replace(LINK_TARGET, ']'))
  if (first === null) return undefined
  return first[0] === RLM || HAS_RTL.test(first[0])
}

// Which way most of the prose's words run (inline code and link targets left
// out): 1 for Persian, -1 for English, 0 for a tie.
function majority(text: string): number {
  const prose = text.replace(CODE_SPAN, '').replace(LINK_TARGET, ']')
  const rtl = prose.match(RTL_WORD)?.length ?? 0
  const ltr = prose.match(LTR_WORD)?.length ?? 0
  return Math.sign(rtl - ltr)
}

// A Persian line writes a chain right to left: "sso ← landing ← driver" means
// sso first. Between English words the arrows join one left to right run, so
// sso lands on the left and every arrow points back. An RLM on each side of a
// left arrow splits the run: each word stands alone and the chain reads right
// to left. Inline code is left alone; an arrow already marked is not again.
const LEFT_ARROW = new RegExp(`${RLM}?([←⇐⟵])${RLM}?`, 'g')

function splitArrows(text: string): string {
  if (!/[←⇐⟵]/.test(text)) return text
  let out = ''
  let last = 0
  for (const code of text.matchAll(CODE_SPAN)) {
    out += text.slice(last, code.index).replace(LEFT_ARROW, `${RLM}$1${RLM}`) + code[0]
    last = code.index + code[0].length
  }
  return out + text.slice(last).replace(LEFT_ARROW, `${RLM}$1${RLM}`)
}

export function mark(text: string): string {
  const [, prefix, body, trailing] = PREFIX.exec(text) ?? ['', '', text, '']
  if (!isRtl(body)) return text
  const opens = opensRtl(body)
  const most = majority(body)
  const dir = opens === false && most > 0 ? RLM : opens === true && most < 0 ? LRM : ''
  const rtl = dir === RLM || (dir === '' && opens === true)
  const fixed = rtl ? splitArrows(body) : body
  if (dir === '') return `${prefix}${fixed}${trailing}`
  // After an opening `**`, not before it: a `**` right before a mark and
  // punctuation would no longer open bold.
  const [, open, inner, close] = EMPHASIS.exec(fixed) ?? ['', '', fixed, '']
  return `${prefix}${open}${dir}${inner}${close}${trailing}`
}

function markCells(row: string): string {
  const cells = row.trim().split(CELL_SEPARATOR).slice(1, -1)
  return `|${cells.map(mark).join('|')}|`
}

export function fixBidi(text: string): string {
  if (!HAS_RTL.test(text)) return text

  let inFence = false
  return text
    .split('\n')
    .map(line => {
      if (FENCE.test(line)) {
        inFence = !inFence
        return line
      }
      if (inFence || TABLE_RULE.test(line)) return line
      return TABLE_ROW.test(line) ? markCells(line) : mark(line)
    })
    .join('\n')
}
