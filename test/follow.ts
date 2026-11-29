import { assert, test, testdir } from 'ubqtest'
import './00-setup.js'
import { symlinkSync } from 'fs'
import { fileURLToPath } from 'url'
import { Glob, glob } from '../dist/esm/index.js'

const skip = process.platform === 'win32' && 'skip on windows'

process.chdir(fileURLToPath(new URL('./fixtures', import.meta.url)))

test('follow symlinks', { skip }, async () => {
  const pattern = 'a/symlink/**'
  const syncNoFollow = glob.globSync(pattern)
  const syncFollow = glob.globSync(pattern, { follow: true })
  const [noFollow, follow] = await Promise.all([
    glob(pattern),
    glob(pattern, { follow: true }),
  ])
  assert.deepEqual(
    new Set(follow),
    new Set(syncFollow),
    'sync and async follow should match',
  )
  assert.deepEqual(
    new Set(noFollow),
    new Set(syncNoFollow),
    'sync and async noFollow should match',
  )
  var long = 'a/symlink/a/b/c/a/b/c/a/b/c/a/b/c/a/b/c/a/b/c/a/b/c'
  assert(follow.includes(long), 'follow should have long entry')
  assert(syncFollow.includes(long), 'syncFollow should have long entry')
})

test(
  'follow + nodir means no symlinks to dirs in results',
  { skip },
  async () => {
    const pattern = 'dir_baz/**'
    const cwd = testdir({
      dir_baz: {},
      dir_bar: {},
      dir_foo: {
        'foo.txt': 'hello',
      },
    })
    symlinkSync('../dir_bar', `${cwd}/dir_baz/bar`)
    symlinkSync('../dir_foo', `${cwd}/dir_bar/foo`)
    const follow = true
    const nodir = true
    const posix = true
    const syncResult = glob
      .globSync(pattern, { follow, nodir, cwd, posix })
      .sort((a, b) => a.localeCompare(b))
    const asyncResult = (
      await glob(pattern, { follow, nodir, cwd, posix })
    ).sort((a, b) => a.localeCompare(b))
    assert.deepEqual(syncResult, asyncResult)
    assert.deepEqual(syncResult, ['dir_baz/bar/foo/foo.txt'])
    // this walk knows the type of each link target before it finds
    // the link
    const all = glob
      .globSync('**', { follow, nodir, cwd, posix })
      .sort((a, b) => a.localeCompare(b))
    assert.deepEqual(all, [
      'dir_bar/foo/foo.txt',
      'dir_baz/bar/foo/foo.txt',
      'dir_foo/foo.txt',
    ])
  },
)

test(
  'each pattern follows symlinks with its own globstar',
  { skip },
  async () => {
    // Both patterns get to a/symlink/a/b/c with a `**` as the rest of the
    // pattern. Only the first one can follow that link.
    const patterns = ['*/symlink/{a,b}/**', '**/b/c/**']
    const expect = [
      'a/b/c',
      'a/b/c/d',
      'a/symlink/a',
      'a/symlink/a/b',
      'a/symlink/a/b/c',
      'a/symlink/a/b/c/a',
      'a/symlink/a/b/c/a/b',
      'a/symlink/a/b/c/a/b/c',
    ]
    const posix = true
    assert.deepEqual(glob.globSync(patterns, { posix }).sort(), expect)
    assert.deepEqual((await glob(patterns, { posix })).sort(), expect)
    const iterated: string[] = []
    for await (const p of glob.globIterate(patterns, { posix })) {
      iterated.push(p)
    }
    assert.deepEqual(iterated.sort(), expect)
  },
)

test('a Glob gives the same results each time', { skip }, async () => {
  // a/symlink/a/b/c is a link, and the last `**` starts at it
  const g = new Glob('a/**/c/**', { posix: true })
  const first = g.walkSync().sort()
  assert.equal(first.includes('a/symlink/a/b/c/a/b/c'), true)
  assert.equal(first.length, 10)
  assert.deepEqual(g.walkSync().sort(), first)
  assert.deepEqual((await g.walk()).sort(), first)
  assert.deepEqual([...g.iterateSync()].sort(), first)
})

test('a globstar follows one symlink on each path', { skip }, async () => {
  const cwd = testdir({
    x: { b1: {}, b2: {} },
    t1: { k: '' },
    t2: { k: '' },
    u: { f: '' },
  })
  symlinkSync('../../t1', `${cwd}/x/b1/c`)
  symlinkSync('../../t2', `${cwd}/x/b2/c`)
  symlinkSync('../u', `${cwd}/t1/s`)
  symlinkSync('../u', `${cwd}/t2/s`)
  const opt = { cwd, posix: true }

  // the `**` starts at each of the c links, and finds the s links
  const each = [
    'x/b1/c',
    'x/b1/c/k',
    'x/b1/c/s',
    'x/b2/c',
    'x/b2/c/k',
    'x/b2/c/s',
  ]
  assert.deepEqual(glob.globSync('x/*/*/**', opt).sort(), each)
  assert.deepEqual((await glob('x/*/*/**', opt)).sort(), each)

  // Both patterns have `**/k` at x. Only the `**` that is not the first
  // portion of its pattern follows a link.
  const k = ['t1/k', 't2/k', 'x/b1/c/k', 'x/b2/c/k']
  assert.deepEqual(glob.globSync('**/k', opt).sort(), ['t1/k', 't2/k'])
  for (const patterns of [
    ['**/k', '*/**/k'],
    ['*/**/k', '**/k'],
  ]) {
    assert.deepEqual(glob.globSync(patterns, opt).sort(), k)
    assert.deepEqual((await glob(patterns, opt)).sort(), k)
  }
})
