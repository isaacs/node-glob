import { memfs } from 'memfs'
import { resolve } from 'path'
import { PathScurry, type FSOption } from 'path-scurry'
import { assert, test, testdir } from 'ubqtest'
import type { GlobOptionsWithFileTypesUnset } from '../src/index.js'
import { glob, globSync, Ignore } from '../src/index.js'

test('no include child matches', async () => {
  const cwd = testdir({ a: { b: { c: { d: { e: { f: '' } } } } } })
  const pattern = 'a/**/[cde]/**'
  const o: GlobOptionsWithFileTypesUnset = {
    cwd,
    posix: true,
    includeChildMatches: false,
  }
  const a = await glob(pattern, o)
  const s = globSync(pattern, o)
  assert.deepEqual(a, ['a/b/c'])
  assert.deepEqual(s, ['a/b/c'])
})

test('matching the cwd does not exclude its siblings', async () => {
  const dir = testdir({
    pkg: { 'file.js': '' },
    sibling: { 'example.js': '' },
  })
  const cwd = resolve(dir, 'pkg')
  const opts = { cwd, posix: true, includeChildMatches: false }
  const pattern = ['.', '../sibling/*.js', '*.js']
  const expect = ['.', '../sibling/example.js']
  assert.deepEqual(globSync(pattern, opts).sort(), expect)
  assert.deepEqual((await glob(pattern, opts)).sort(), expect)
})

test('matching the cwd keeps siblings at the filesystem root', async () => {
  const { fs } = memfs({
    '/app/file.js': '',
    '/app/sub/nested.js': '',
    '/sibling/example.js': '',
  })
  const pattern = ['.', '../sibling/*.js', '**/*.js']
  const expect = ['.', '/sibling/example.js']
  for (const root of ['/', '/app']) {
    const opts = {
      cwd: '/app',
      root,
      platform: 'linux' as const,
      fs: fs as unknown as FSOption,
      includeChildMatches: false,
    }
    assert.deepEqual(globSync(pattern, opts).sort(), expect)
    assert.deepEqual((await glob(pattern, opts)).sort(), expect)
  }
})

test('a supplied Ignore keeps the cwd exclusion for later walks', () => {
  const cwd = testdir({ 'file.js': '' })
  const scurry = new PathScurry(cwd)
  const added: string[] = []
  class CustomIgnore extends Ignore {
    override add(pattern: string) {
      added.push(pattern)
      super.add(pattern)
    }
  }
  const ignore = new CustomIgnore([], { root: cwd }, scurry.cwd)
  globSync('.', { scurry, ignore, includeChildMatches: false })
  assert.equal(added.length, 2)
  assert.deepEqual(globSync('*.js', { scurry, ignore }), [])
})

test('a custom ignore gets a relative pattern for the cwd', () => {
  const added: string[] = []
  const ignore = { add: (pattern: string) => added.push(pattern) }
  globSync('.', { ignore, includeChildMatches: false })
  assert.deepEqual(added, ['*', '*/**'])
})

test('test the caveat', async () => {
  const cwd = testdir({ a: { b: { c: { d: { e: { f: '' } } } } } })
  const pattern = ['a/b/c/d/e/f', 'a/[bdf]/?/[a-z]/*']
  const o: GlobOptionsWithFileTypesUnset = {
    cwd,
    posix: true,
    includeChildMatches: false,
  }
  const a = await glob(pattern, o)
  const s = globSync(pattern, o)
  assert.deepEqual(a, ['a/b/c/d/e/f', 'a/b/c/d/e'])
  assert.deepEqual(s, ['a/b/c/d/e/f', 'a/b/c/d/e'])
})

test('ignore impl must have an add() method', () => {
  assert.throws(
    () =>
      globSync('', {
        ignore: {
          ignored: () => true,
          childrenIgnored: () => true,
        },
        includeChildMatches: false,
      }),
    Error,
  )
})

test('magic characters in a matched path are literal', async () => {
  const dir = { 'child.txt': '', sub: { 'deep.txt': '' } }
  const names = ['!(y)', '#x', 'a[b]', 'ab', 'xy', 'x{y,z}', 'y']
  const cwd = testdir(Object.fromEntries(names.map(n => [n, dir])))
  for (const windowsPathsNoEscape of [false, true]) {
    for (const nobrace of [false, true]) {
      const o: GlobOptionsWithFileTypesUnset = {
        cwd,
        posix: true,
        includeChildMatches: false,
        windowsPathsNoEscape,
        nobrace,
      }
      const a = await glob('**/*', o)
      const s = globSync('**/*', o)
      assert.deepEqual(a.sort(), names)
      assert.deepEqual(s.sort(), names)
    }
  }
})

// GHSA-c239-qjhw-c3qg: with windowsPathsNoEscape, a `\` in a pattern
// is a path separator, so no ignore pattern can name a POSIX entry
// that has a `\` in its name. On a Windows host, memfs makes each
// `\` in a file name a path separator, so the fixture has no such
// entry there.
const skip = process.platform === 'win32' && 'skip on windows'
test('a backslash in a matched path is literal', { skip }, async () => {
  const { fs } = memfs({
    '/app/plain/child.txt': '',
    '/app/a\\b/child.txt': '',
    '/app/a\\b/sub/deep.txt': '',
    '/app/a/b/x.txt': '',
  })
  fs.symlinkSync('/app/a\\b/sub', '/app/plain/link')
  for (const escapeOpt of [
    {},
    { windowsPathsNoEscape: true },
    { allowWindowsEscape: false },
  ]) {
    const o = {
      cwd: '/app',
      platform: 'linux' as const,
      fs: fs as unknown as FSOption,
      includeChildMatches: false,
      ...escapeOpt,
    }
    const msg = JSON.stringify(escapeOpt)
    // the children of `a\b` are not matched
    const all = ['a', 'a\\b', 'plain']
    assert.deepEqual((await glob('**/*', o)).sort(), all, msg)
    assert.deepEqual(globSync('**/*', o).sort(), all, msg)
    // `a/b` is not a match, so its children are still matched
    const pattern = ['*b', '*/b/*', '*b/**/*.txt']
    const sib = ['a/b/x.txt', 'a\\b']
    assert.deepEqual((await glob(pattern, o)).sort(), sib, msg)
    assert.deepEqual(globSync(pattern, o).sort(), sib, msg)
    // the real path of the link is a child of the match `a\b`
    const real = { ...o, realpath: true }
    assert.deepEqual(await glob(['*b', 'plain/l*'], real), ['a\\b'], msg)
    assert.deepEqual(globSync(['*b', 'plain/l*'], real), ['a\\b'], msg)
  }
})

// The match of a symbolic link is checked asynchronously, so its
// children must not be matched before that check adds the ignore
// pattern that excludes them.
test(
  'children of a matched symbolic link are excluded',
  { skip: process.platform === 'win32' && 'skip on windows' },
  async () => {
    const { symlinkSync } = await import('fs')
    const cwd = testdir({ realdir: { child: '', sub: { deep: '' } } })
    symlinkSync('realdir', `${cwd}/dirlink`)
    const o = { cwd, posix: true, includeChildMatches: false }
    assert.deepEqual(await glob('dirlink/**', o), ['dirlink'])
    assert.deepEqual(globSync('dirlink/**', o), ['dirlink'])
  },
)
