import { strict as assert } from 'node:assert'
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { isAbsolute, join, parse, relative, resolve, sep } from 'node:path'
import { describe, test, testdir } from 'ubqtest'
import {
  glob,
  globIterate,
  globIterateSync,
  globSync,
} from '../src/index.js'

const cwd = join(
  testdir({
    a: {
      b: {
        c: {
          d: {
            f: '',
          },
        },
      },
    },
  }),
  'a',
  'b',
  'c',
)

const root = parse(cwd).root
const levels = relative(cwd, root).split(sep).filter(Boolean).length
const up = Array.from({ length: levels }, () => '..').join(sep)
const upSlash = Array.from({ length: levels }, () => '..').join('/')

describe('relative results for the filesystem root', () => {
  test('relative pattern matching root itself returns a relative path', async () => {
    const expected = levels ? up : '.'
    assert.deepEqual(globSync(up, { cwd }), [expected])
    assert.deepEqual(await glob(up, { cwd }), [expected])
    assert.deepEqual([...globIterateSync(up, { cwd })], [expected])
    const iterated: string[] = []
    for await (const r of globIterate(up, { cwd }))
      iterated.push(String(r))
    assert.deepEqual(iterated, [expected])
  })

  test('root matches with dotRelative resolve back to root', () => {
    const res = globSync(up, { cwd, dotRelative: true })
    assert.deepEqual(res, [levels ? up : '.'])
    const [first] = res
    assert.ok(first)
    assert.equal(resolve(cwd, first), root)
    const posixRes = globSync(upSlash, { cwd, posix: true })
    assert.deepEqual(posixRes, [upSlash])
    const [posixFirst] = posixRes
    assert.ok(posixFirst)
    assert.equal(resolve(cwd, posixFirst), root)
  })

  test('relative pattern matching root children returns relative strings', () => {
    const names = readdirSync(root)
    const pattern = `${up}${sep}*`
    const optsList = [
      { dot: true },
      { dot: true, dotRelative: true },
      { dot: true, posix: true },
    ]
    for (const opts of optsList) {
      const res = globSync(
        opts.posix ? pattern.split(sep).join('/') : pattern,
        { cwd, ...opts },
      ).map(String)
      assert.ok(res.length > 0)
      for (const r of res) {
        assert.equal(
          isAbsolute(r),
          false,
          `expected relative result, got ${r}`,
        )
      }
      const expected = names.map(n => realpathSync(join(root, n))).sort()
      const got = res.map(r => realpathSync(resolve(cwd, r))).sort()
      assert.deepEqual(got, expected)
      const [first] = res
      assert.ok(first)
      assert.ok(existsSync(resolve(cwd, first)))
    }
    // Ancestors other than root have relative() paths ending in '..',
    // which exercise the slow-path relative() fallback in #matchEntry.
    const parentRes = globSync(`..${sep}*`, { cwd }).map(String)
    assert.ok(parentRes.length > 0)
    for (const r of parentRes) {
      assert.equal(
        isAbsolute(r),
        false,
        `expected relative result, got ${r}`,
      )
    }
  })

  test('relative results when cwd itself is the filesystem root', () => {
    const res = globSync('*', { cwd: root, dot: true }).map(String).sort()
    assert.deepEqual(res, readdirSync(root).sort())
    assert.deepEqual(globSync('..', { cwd: root }), ['.'])
    assert.deepEqual(globSync('.', { cwd: root, dotRelative: true }), [
      '.',
    ])
  })
})
