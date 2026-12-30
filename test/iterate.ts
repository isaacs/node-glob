import { resolve, sep } from 'path'
import type { Path } from 'path-scurry'
import { assert, describe, test, testdir } from 'ubqtest'
import './00-setup.js'
import { fileURLToPath } from 'url'
import { Glob, globIterate, globIterateSync } from '../src/index.js'
import { glob, globSync } from '../src/index.js'
const __dirname = fileURLToPath(new URL('.', import.meta.url))
const cwd = resolve(__dirname, 'fixtures/a')
const j = (a: string[]) => a.map(a => a.split('/').join(sep))
const expect = j([
  '.',
  'z',
  'x',
  'cb',
  'c',
  'bc',
  'b',
  'abcfed',
  'abcdef',
  'cb/e',
  'cb/e/f',
  'c/d',
  'c/d/c',
  'c/d/c/b',
  'bc/e',
  'bc/e/f',
  'b/c',
  'b/c/d',
  'abcfed/g',
  'abcfed/g/h',
  'abcdef/g',
  'abcdef/g/h',
  ...(process.platform !== 'win32'
    ? ['symlink', 'symlink/a', 'symlink/a/b', 'symlink/a/b/c']
    : []),
])

test('iterate', async () => {
  const s = new Glob('./**', { cwd })
  const e = new Set(expect)
  for await (const c of s.iterate()) {
    assert.equal(e.has(c), true, JSON.stringify(c))
    e.delete(c)
  }
  assert.equal(e.size, 0, 'saw all entries')

  const f = new Set(expect)
  const d = new Glob('./**', s)
  for await (const c of d.iterate()) {
    assert.equal(f.has(c), true, JSON.stringify(c))
    f.delete(c)
  }
  assert.equal(f.size, 0, 'saw all entries')
})

test('iterateSync', () => {
  const s = new Glob('./**', { cwd })
  const e = new Set(expect)
  for (const c of s.iterateSync()) {
    assert.equal(e.has(c), true, JSON.stringify(c))
    e.delete(c)
  }
  assert.equal(e.size, 0, 'saw all entries')

  const f = new Set(expect)
  const d = new Glob('./**', s)
  for (const c of d.iterateSync()) {
    assert.equal(f.has(c), true, JSON.stringify(c))
    f.delete(c)
  }
  assert.equal(f.size, 0, 'saw all entries')
})

test('walk', async () => {
  const s = new Glob('./**', { cwd })
  const e = new Set(expect)
  const actual = new Set(await s.walk())
  assert.deepEqual(actual, e)
  const d = new Glob('./**', s)
  const dactual = new Set(await d.walk())
  assert.deepEqual(dactual, e)
})

test('walkSync', () => {
  const s = new Glob('./**', { cwd })
  const e = new Set(expect)
  const actual = new Set(s.walkSync())
  assert.deepEqual(actual, e)
  const d = new Glob('./**', s)
  const dactual = new Set(d.walkSync())
  assert.deepEqual(dactual, e)
})

test('for await', async () => {
  const s = new Glob('./**', { cwd })
  const e = new Set(expect)
  for await (const c of s) {
    assert.equal(e.has(c), true, JSON.stringify(c))
    e.delete(c)
  }
  assert.equal(e.size, 0, 'saw all entries')

  const f = new Set(expect)
  const d = new Glob('./**', s)
  for await (const c of d) {
    assert.equal(f.has(c), true, JSON.stringify(c))
    f.delete(c)
  }
  assert.equal(f.size, 0, 'saw all entries')
})

test('for of', () => {
  const s = new Glob('./**', { cwd })
  const e = new Set(expect)
  for (const c of s) {
    assert.equal(e.has(c), true, JSON.stringify(c))
    e.delete(c)
  }
  assert.equal(e.size, 0, 'saw all entries')

  const f = new Set(expect)
  const d = new Glob('./**', s)
  for (const c of d) {
    assert.equal(f.has(c), true, JSON.stringify(c))
    f.delete(c)
  }
  assert.equal(f.size, 0, 'saw all entries')
})

test('iterate on main', async () => {
  const s = globIterate('./**', { cwd })
  const e = new Set(expect)
  for await (const c of s) {
    assert.equal(e.has(c), true, JSON.stringify(c))
    e.delete(c)
  }
  assert.equal(e.size, 0, 'saw all entries')
})

test('iterateSync on main', () => {
  const s = globIterateSync('./**', { cwd })
  const e = new Set(expect)
  for (const c of s) {
    assert.equal(e.has(c), true, JSON.stringify(c))
    e.delete(c)
  }
  assert.equal(e.size, 0, 'saw all entries')
})

test('walk on main', async () => {
  const s = glob('./**', { cwd })
  const e = new Set(expect)
  const actual = new Set(await s)
  assert.deepEqual(actual, e)
})

test('globSync', () => {
  const s = globSync('./**', { cwd })
  const e = new Set(expect)
  const actual = new Set(s)
  assert.deepEqual(actual, e)
})

test('iterate waits while the consumer does not read', async () => {
  const mk = (n: number): Record<string, any> =>
    n ? { a: mk(n - 1), b: mk(n - 1), f: '' } : { f: '' }
  const cwd = testdir(mk(9))
  const s = globIterate('**', { cwd })
  const found: string[] = []
  const first = await s.next()
  if (!first.done) found.push(first.value)
  // do not read until the walk has stopped on a full buffer
  await new Promise(r => setTimeout(r, 50))
  for await (const p of s) found.push(p)
  const expect = globSync('**', { cwd })
  assert.deepEqual(new Set(found), new Set(expect))
  assert.equal(found.length, expect.length)
  assert(found.length > 2000, 'more matches than the buffer holds')
})

test('iterate a directory larger than the buffer', async () => {
  const files: Record<string, string> = {}
  for (let i = 0; i < 3000; i++) files[`f${i}`] = ''
  const cwd = testdir(files)
  const found: string[] = []
  for await (const p of globIterate('*', { cwd })) found.push(p)
  assert.deepEqual(new Set(found), new Set(Object.keys(files)))
  assert.equal(found.length, 3000)
})

test('iterate stops on return()', async () => {
  const s = globIterate('./**', { cwd })
  for await (const c of s) {
    assert.equal(expect.includes(c), true, JSON.stringify(c))
    break
  }
  assert.deepEqual(await s.next(), { value: undefined, done: true })
})

test('iterate gives matches to all next() calls that wait', async () => {
  const s = globIterate('./**', { cwd })
  const results = await Promise.all(
    [...expect, 'done', 'done'].map(() => s.next()),
  )
  assert.deepEqual(
    new Set(results.filter(r => !r.done).map(r => r.value)),
    new Set(expect),
  )
  assert.equal(results.filter(r => r.done).length, 2)
})

describe('errors thrown by a custom ignore', () => {
  const er = { message: 'ignore failed' }
  const thrown = new Error(er.message)
  // fail on the entries of the cwd, not on the cwd
  const ignore = {
    ignored: (p: Path) => {
      if (p.name === 'abcdef') throw thrown
      return false
    },
  }
  // fail on the cwd, in the first step of the walk
  // fail on an entry that a later step of the walk finds
  const ignoreDeep = {
    ignored: (p: Path) => {
      if (p.name === 'h') throw thrown
      return false
    },
  }
  const ignoreFirst = {
    childrenIgnored: () => {
      throw thrown
    },
  }
  // fail the second time that it sees each path, which is after the
  // async stat of the match
  const ignoreSecond = () => {
    const seen = new Set<Path>()
    return {
      ignored: (p: Path) => {
        if (seen.has(p)) throw thrown
        seen.add(p)
        return false
      },
    }
  }

  test('walk', async () => {
    await assert.rejects(glob('./**', { cwd, ignore }), er)
    await assert.rejects(glob('./**', { cwd, ignore: ignoreFirst }), er)
    await assert.rejects(
      glob('./*', { cwd, stat: true, ignore: ignoreSecond() }),
      er,
    )
  })

  test('walkSync', () => {
    assert.throws(() => globSync('./**', { cwd, ignore }), er)
  })

  test('iterate', async () => {
    await assert.rejects(globIterate('./*', { cwd, ignore }).next(), er)
    // the walk fails while no next() call waits for it
    const s = globIterate('./**', { cwd, ignore: ignoreDeep })
    assert.equal((await s.next()).done, false)
    await new Promise(r => setTimeout(r, 50))
    await assert.rejects(s.next(), er)
    assert.deepEqual(await s.next(), { value: undefined, done: true })
  })

  test('iterate rejects all waiting reads on failure', async () => {
    const cwd = testdir({ abcdef: '' })
    const s = globIterate('./*', { cwd, ignore })
    const results = await Promise.allSettled([s.next(), s.next()])
    assert.deepEqual(results, [
      { status: 'rejected', reason: thrown },
      { status: 'rejected', reason: thrown },
    ])
    assert.deepEqual(await s.next(), { value: undefined, done: true })
  })

  test('iterateSync', () => {
    const s = globIterateSync('./*', { cwd, ignore })
    assert.throws(() => s.next(), er)
  })
})
