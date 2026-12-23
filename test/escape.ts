import { assert, test } from 'ubqtest'
import './00-setup.js'
import { unescape, escape, hasMagic } from '../src/index.js'
import { bashResults } from './bash-results.js'

test('escape and unescape of the bash patterns', () => {
  for (const pattern of Object.keys(bashResults)) {
    assert(!hasMagic(escape(pattern)), `escape(${pattern})`)
    const pp = escape(pattern)
    const pw = escape(pattern, {
      windowsPathsNoEscape: true,
    })
    assert(
      !hasMagic(pp, { platform: 'linux' }),
      'no magic after posix escape',
    )
    assert(
      !hasMagic(pw, { platform: 'win32', windowsPathsNoEscape: true }),
      'no magic after windows escape',
    )
    const up = unescape(pp)
    const uw = unescape(pw, { windowsPathsNoEscape: true })
    assert.equal(up, pattern, 'unescaped posix pattern returned')
    assert.equal(uw, pattern, 'unescaped windows pattern returned')
  }
})

test('escape escapes braces, which glob expands by default', () => {
  // without this, escape('{a,b}') is '{a,b}', which glob expands to
  // match 'a' and 'b' instead of the literal string
  assert.equal(escape('{a,b}'), '\\{a,b\\}')
  assert.equal(escape('x{a,b}y'), 'x\\{a,b\\}y')
  assert.equal(
    escape('{a,b}', { windowsPathsNoEscape: true }),
    '[{]a,b[}]',
  )
  assert.equal(unescape(escape('{a,b}')), '{a,b}')
  assert.equal(
    unescape(escape('{a,b}', { windowsPathsNoEscape: true }), {
      windowsPathsNoEscape: true,
    }),
    '{a,b}',
  )
  // braces are not magic when they are not expanded, or when the
  // caller explicitly opts out of treating them as magic
  assert.equal(escape('{a,b}', { nobrace: true }), '{a,b}')
  assert.equal(escape('{a,b}', { magicalBraces: false }), '{a,b}')
  assert.equal(escape('{a,b}', { magicalBraces: true }), '\\{a,b\\}')
})
