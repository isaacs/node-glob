import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { dirname, join, parse, relative, resolve, sep } from 'path'
import { assert, describe, test } from 'ubqtest'
import './00-setup.js'
import { fileURLToPath } from 'url'
import { Glob, globSync } from '../src/index.js'
import { bashResults } from './bash-results.js'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const pattern = 'a/b/**'
process.chdir(fileURLToPath(new URL('./fixtures', import.meta.url)))

const marks = [true, false]
for (const mark of marks) {
  describe(`'mark=${mark}`, () => {
    test('Emits relative matches prefixed with ./', async () => {
      const g = new Glob(pattern, { dotRelative: true })
      const results = await g.walk()

      assert.equal(
        results.length,
        bashResults[pattern]!.length,
        'must match all files',
      )
      for (const m of results) {
        assert(m.startsWith(`.${sep}`))
      }
    })

    test('returns ./ prefixed matches synchronously', async () => {
      const g = new Glob(pattern, { dotRelative: true })
      const results = g.walkSync()

      assert.equal(
        results.length,
        bashResults[pattern]!.length,
        'must match all files',
      )
      for (const m of results) {
        assert(m.startsWith(`.${sep}`))
      }
    })

    test('does not prefix with ./ unless dotRelative is true', async () => {
      const g = new Glob(pattern, {})
      const results = await g.walk()

      assert.equal(
        results.length,
        bashResults[pattern]!.length,
        'must match all files',
      )
      for (const m of results) {
        assert((mark && m === `.${sep}`) || !m.startsWith(`.${sep}`))
      }
    })
  })
}

describe('does not add ./ for patterns starting in ../', () => {
  const pattern = '../a/b/**'
  const cwd = resolve(__dirname, 'fixtures/a')
  test('async', async () => {
    const g = new Glob(pattern, { dotRelative: true, cwd })
    for await (const m of g) {
      assert(!m.startsWith(`.${sep}..${sep}`))
    }
  })
  test('sync', async () => {
    const g = new Glob(pattern, { dotRelative: true, cwd })
    for (const m of g) {
      assert(!m.startsWith(`.${sep}..${sep}`))
    }
  })
})

// The relative path of a match is absolute if the root is its nearest
// common ancestor with the cwd. A ./ would make it a path in the cwd.
describe('does not add ./ to an absolute path', () => {
  const cwd = resolve(__dirname, 'fixtures/a/b')
  const { root } = parse(cwd)
  const up = cwd
    .slice(root.length)
    .split(sep)
    .map(() => '..')
    .join('/')
  for (const mark of marks) {
    const opts = { cwd, dotRelative: true, mark }
    test(`the root, mark=${mark}`, () => {
      for (const pattern of [up, `${up}/..`]) {
        const res = globSync(pattern, opts)
        assert.equal(res.length, 1)
        assert.equal(resolve(cwd, res[0]!), root)
        assert(!res[0]!.endsWith(sep + sep), res[0])
      }
    })
    test(`entries of the root, mark=${mark}`, () => {
      const res = globSync(`${up}/*`, opts)
      assert(res.length > 0)
      for (const m of res) {
        assert.equal(dirname(resolve(cwd, m)), root, m)
      }
    })
    test(`an absolute pattern, absolute=false, mark=${mark}`, () => {
      const o = { ...opts, absolute: false }
      const posixRoot = root.replace(/\\/g, '/')
      for (const pattern of [posixRoot, `${posixRoot}*`]) {
        const res = globSync(pattern, o)
        assert(res.length > 0)
        for (const m of res) {
          assert(!m.startsWith(`.${sep}`), m)
          assert(!m.endsWith(sep + sep), m)
        }
      }
    })
  }
  // a directory that is not above the cwd, so that its entries have
  // an absolute relative path. The walk makes those strings with no
  // Path object for the entry.
  test('entries of a directory with no common ancestor', () => {
    const dir = mkdtempSync(join(tmpdir(), 'glob-dot-relative-'))
    try {
      writeFileSync(join(dir, 'f'), '')
      const pattern = dir.replace(/\\/g, '/') + '/*'
      const res = globSync(pattern, {
        cwd,
        absolute: false,
        dotRelative: true,
      })
      assert.equal(res.length, 1)
      // empty if they are the same path
      assert.equal(relative(resolve(cwd, res[0]!), join(dir, 'f')), '')
    } finally {
      rmSync(dir, { recursive: true })
    }
  })
})

describe('does not prefix the parent directory itself with ./', () => {
  const cwd = resolve(__dirname, 'fixtures/a/b')
  for (const mark of marks) {
    const opts = { cwd, dotRelative: true, mark }
    const expect = [mark ? `..${sep}` : '..']
    for (const pattern of ['..', '../']) {
      test(`sync ${pattern}, mark=${mark}`, () => {
        assert.deepEqual(globSync(pattern, opts), expect)
      })
      test(`async ${pattern}, mark=${mark}`, async () => {
        assert.deepEqual(await new Glob(pattern, opts).walk(), expect)
      })
    }
  }
})
