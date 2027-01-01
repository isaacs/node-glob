import { basename } from 'path'
import type { Path } from 'path-scurry'
import { assert, test } from 'ubqtest'
import './00-setup.js'
import { fileURLToPath } from 'url'
import type { IgnoreLike } from '../src/index.js'
import { glob, globSync } from '../src/index.js'

const cwd = fileURLToPath(new URL('./fixtures', import.meta.url))

const j = (a: string[]) =>
  a
    .map(s => s.replace(/\\/g, '/'))
    .sort((a, b) => a.localeCompare(b, 'en'))

test('ignore files with long names', async () => {
  const ignore: IgnoreLike = {
    ignored: (p: Path) => p.name.length > 1,
  }
  const syncRes = globSync('**', { cwd, ignore })
  const asyncRes = await glob('**', { cwd, ignore })
  const expect = j(
    globSync('**', { cwd }).filter(p => {
      return basename(p).length === 1 && basename(p) !== '.'
    }),
  )
  assert.deepEqual(j(syncRes), expect)
  assert.deepEqual(j(asyncRes), expect)
  assert.deepEqual(
    syncRes.filter(r => basename(r).length > 1),
    [],
  )
})

test('ignore symlink and abcdef directories', async () => {
  const ignore: IgnoreLike = {
    childrenIgnored: (p: Path) => {
      return p.isNamed('symlink') || p.isNamed('abcdef')
    },
  }
  const syncRes = globSync('**', { cwd, ignore, nodir: true })
  const asyncRes = await glob('**', { cwd, ignore, nodir: true })
  const expect = j(
    globSync('**', { nodir: true, cwd }).filter(p => {
      return !/\bsymlink\b|\babcdef\b/.test(p)
    }),
  )
  assert.deepEqual(j(syncRes), expect)
  assert.deepEqual(j(asyncRes), expect)
  assert.deepEqual(
    syncRes.filter(r => r === 'symlink' || r === 'basename'),
    [],
  )
})

test('ignore a match while its async stat is in progress', async () => {
  // The async walk tests each match before the stat, after it, and
  // then one more time when it adds the match. Ignore the last one.
  const tests = new Map<Path, number>()
  const ignore: IgnoreLike = {
    ignored: (p: Path) => {
      const n = (tests.get(p) ?? 0) + 1
      tests.set(p, n)
      return n === 3
    },
  }
  assert.deepEqual(await glob('a/*', { cwd, ignore, stat: true }), [])
  assert(tests.size > 1, 'tested the matches')
})

// GHSA-w4g8-mp59-hhc3: a pattern can go into a directory by a root
// or a literal portion, with no walk
test('childrenIgnored stops literal portions of a pattern', async () => {
  const ignore: IgnoreLike = {
    childrenIgnored: (p: Path) => p.isNamed('abcdef'),
  }
  for (const [pattern, opts] of [
    ['a/abcdef/*', {}],
    ['a/abcdef/g', {}],
    ['a/abcdef/g/h', {}],
    ['a/abcdef/g/*', {}],
    ['a/abcdef/**/h', {}],
    ['a/abcdef/**', { nodir: true }],
    ['a/b/../abcdef/*', {}],
    ['a/{abcdef,nope}/*', {}],
    ['/a/abcdef/*', { root: cwd }],
    ['a/b/**/../../abcdef/*', {}],
  ] as const) {
    const o = { cwd, ignore, ...opts }
    assert.deepEqual(globSync(pattern, o), [], pattern)
    assert.deepEqual(await glob(pattern, o), [], pattern)
  }
})

test('childrenIgnored does not ignore the directory itself', async () => {
  const ignore: IgnoreLike = {
    childrenIgnored: (p: Path) => p.isNamed('abcdef'),
  }
  const cases: [pattern: string, expect: string[]][] = [
    ['a/abcdef', ['a/abcdef']],
    ['a/abcdef/', ['a/abcdef']],
    ['a/abcdef/.', ['a/abcdef']],
    ['a/abcdef/**', ['a/abcdef']],
    // the walk finds the directory, then tests the rest of the pattern
    ['a/abcd*/', ['a/abcdef']],
    ['a/abcd*/.', ['a/abcdef']],
    ['a/abcd*/**', ['a/abcdef']],
    ['a/abcd*/**/', ['a/abcdef']],
    ['a/abcd*/**/h', []],
    ['a/abcd*/g/h', []],
    ['a/abcd*/../b', ['a/b']],
    ['a/abcd*/**/../b', ['a/b']],
    ['a/abcd*/**/../b/*', ['a/b/c']],
    ['a/abcdef/../b', ['a/b']],
    ['a/abcdef/../b/*', ['a/b/c']],
    ['a/abcdef/**/../b', ['a/b']],
    ['a/abcfed/*', ['a/abcfed/g']],
  ]
  for (const [pattern, expect] of cases) {
    const o = { cwd, ignore, posix: true }
    assert.deepEqual(globSync(pattern, o), expect, pattern)
    assert.deepEqual(await glob(pattern, o), expect, pattern)
  }
})

test('childrenIgnored stops a walk of the parent from **/..', async () => {
  const ignore: IgnoreLike = {
    childrenIgnored: (p: Path) => p.isNamed('a'),
  }
  const o = { cwd: cwd + '/a/b', ignore }
  assert.deepEqual(globSync('**/../../abcdef/g', o), [])
  assert.deepEqual(await glob('**/../../abcdef/g', o), [])
})
