// https://github.com/isaacs/node-glob/issues/592
// ignore patterns starting with / start at the same place as
// non-ignored patterns starting with /

import { resolve } from 'path'
import { PathScurry, PathScurryPosix, PathScurryWin32 } from 'path-scurry'
import { assert, test, testdir } from 'ubqtest'
import { glob, globSync, Ignore } from '../dist/esm/index.js'

test('windows, rooted at the drive of the cwd', () => {
  const cwd = new PathScurryWin32('C:\\a\\b').cwd
  const ign = new Ignore(
    ['/exclude/**', '/x'],
    { platform: 'win32', nocase: true },
    cwd,
  )
  const ignored = (p: string) => ign.ignored(cwd.resolve(p))
  const childrenIgnored = (p: string) =>
    ign.childrenIgnored(cwd.resolve(p))
  assert.equal(ignored('C:\\exclude'), true)
  assert.equal(ignored('C:\\exclude\\y'), true)
  assert.equal(childrenIgnored('C:\\exclude'), true)
  assert.equal(ignored('C:\\x'), true)
  assert.equal(ignored('C:\\x\\y'), false)
  assert.equal(ignored('C:\\a\\b\\exclude\\y'), false)
  assert.equal(ignored('D:\\exclude\\y'), false)
  assert.equal(childrenIgnored('D:\\exclude'), false)
})

test('windows, drive and UNC patterns are not changed', () => {
  const cwd = new PathScurryWin32('C:\\a\\b').cwd
  const ign = new Ignore(
    ['D:/exclude/**', '//host/share/x/**', '//?/C:/y/**'],
    { platform: 'win32', nocase: true },
    cwd,
  )
  const ignored = (p: string) => ign.ignored(cwd.resolve(p))
  assert.equal(ignored('D:\\exclude\\y'), true)
  assert.equal(ignored('C:\\exclude\\y'), false)
  assert.equal(ignored('\\\\host\\share\\x\\y'), true)
  assert.equal(ignored('C:\\y\\z'), true)
})

test('windows, rooted at the root option', () => {
  const cwd = new PathScurryWin32('C:\\a\\b').cwd
  const ign = new Ignore(
    ['/exclude/**'],
    { platform: 'win32', nocase: true, root: 'D:\\r[1]' },
    cwd,
  )
  const ignored = (p: string) => ign.ignored(cwd.resolve(p))
  assert.equal(ignored('D:\\r[1]\\exclude\\y'), true)
  assert.equal(ignored('C:\\exclude\\y'), false)
})

test('posix, without cwd or root, rooted at /', () => {
  const cwd = new PathScurryPosix('/a/b').cwd
  const ign = new Ignore(['/exclude/**', '/'], { platform: 'linux' })
  assert.equal(ign.ignored(cwd.resolve('/exclude/y')), true)
  assert.equal(ign.ignored(cwd.resolve('/')), true)
  assert.equal(ign.ignored(cwd.resolve('/a')), false)
})

test('walk with the root option', async () => {
  const cwd = testdir({
    r: { x: { a: '' }, y: { a: '' } },
    x: { a: '' },
  })
  const root = resolve(cwd, 'r')
  const opts = { cwd, root, posix: true, ignore: '/x/**' }
  // on windows, posix absolute paths are //?/C:/...
  const expect = [new PathScurry(root).cwd.resolve('y/a').fullpathPosix()]
  assert.deepEqual(await glob('/*/a', opts), expect)
  assert.deepEqual(globSync('/*/a', opts), expect)
})

test('windowsPathsNoEscape', () => {
  const cwd = new PathScurryWin32('C:\\a\\b').cwd
  for (const o of [
    { windowsPathsNoEscape: true },
    { allowWindowsEscape: false },
  ]) {
    const ign = new Ignore(
      ['C:\\x\\**', '\\y\\*'],
      { platform: 'win32', nocase: true, root: 'D:\\r[1]', ...o },
      cwd,
    )
    const ignored = (p: string) => ign.ignored(cwd.resolve(p))
    assert.equal(ignored('C:\\x\\y'), true)
    assert.equal(ignored('D:\\r[1]\\y\\z'), true)
    assert.equal(ignored('D:\\r1\\y\\z'), false)
  }
  // without it, \ escapes the next char
  const ign = new Ignore(['C:\\x\\**'], { platform: 'win32' }, cwd)
  assert.equal(ign.ignored(cwd.resolve('C:\\x\\y')), false)
})

// GHSA-c2rc-mfgr-7g6v
test('posix, a \\ in the root is a literal character', () => {
  const cwd = new PathScurryPosix('/a/b').cwd
  for (const o of [
    {},
    { windowsPathsNoEscape: true },
    { allowWindowsEscape: false },
  ]) {
    const ign = new Ignore(
      ['/x', '/y/**'],
      { platform: 'linux', root: '/r\\{1,2}/s', ...o },
      cwd,
    )
    const ignored = (p: string) => ign.ignored(cwd.resolve(p))
    const childrenIgnored = (p: string) =>
      ign.childrenIgnored(cwd.resolve(p))
    assert.equal(ignored('/r\\{1,2}/s/x'), true)
    assert.equal(ignored('/r\\{1,2}/s/y/z'), true)
    assert.equal(childrenIgnored('/r\\{1,2}/s/y'), true)
    assert.equal(ignored('/r\\{1,2}/s/z'), false)
    assert.equal(ignored('/r/{1,2}/s/x'), false)
    assert.equal(ignored('/r\\1/s/x'), false)
    assert.equal(ignored('/r/1/s/x'), false)
  }
  // the ignore pattern still uses \ as a path separator
  const ign = new Ignore(
    ['\\y\\*'],
    { platform: 'linux', root: '/r\\1', windowsPathsNoEscape: true },
    cwd,
  )
  assert.equal(ign.ignored(cwd.resolve('/r\\1/y/z')), true)
  assert.equal(ign.ignored(cwd.resolve('/r/1/y/z')), false)
})

test('escaped braces in an ignore pattern are literal', () => {
  const cwd = new PathScurryPosix('/a/b').cwd
  const ign = new Ignore(
    ['x\\{a,b\\}', 'y\\{1,2\\}/**'],
    { platform: 'linux' },
    cwd,
  )
  const ignored = (p: string) => ign.ignored(cwd.resolve(p))
  assert.equal(ignored('x{a,b}'), true)
  assert.equal(ignored('xa'), false)
  assert.equal(ignored('xb'), false)
  assert.equal(ignored('y{1,2}/z'), true)
  assert.equal(ign.childrenIgnored(cwd.resolve('y{1,2}')), true)
  assert.equal(ignored('y1/z'), false)
  // the same, in a pattern rooted at the root option
  const rooted = new Ignore(
    ['/x\\{a,b\\}'],
    { platform: 'linux', root: '/r' },
    cwd,
  )
  assert.equal(rooted.ignored(cwd.resolve('/r/x{a,b}')), true)
  assert.equal(rooted.ignored(cwd.resolve('/r/xa')), false)
  // unescaped braces still expand
  const expanded = new Ignore(['x{a,b}'], { platform: 'linux' }, cwd)
  assert.equal(expanded.ignored(cwd.resolve('xa')), true)
  assert.equal(expanded.ignored(cwd.resolve('xb')), true)
  assert.equal(expanded.ignored(cwd.resolve('x{a,b}')), false)
})
