import { getEventListeners } from 'events'
import * as fs from 'fs'
import { resolve } from 'path'
import { assert, describe, mockImport, test, testdir } from 'ubqtest'
import './00-setup.js'
import { fileURLToPath } from 'url'
import {
  Glob,
  glob,
  globIterate,
  globIterateSync,
  globSync,
} from '../dist/esm/index.js'

const mocks = (ac: AbortController) => ({
  fs: {
    ...fs,
    readdirSync: ((path: string, options: any) => {
      ac.abort(yeet)
      return fs.readdirSync(path, options)
    }) as typeof fs.readdirSync,
  },
})

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const cwd = resolve(__dirname, 'fixtures/a')

const yeet = new Error('yeet')

test('pre abort walk', async () => {
  const ac = new AbortController()
  ac.abort(yeet)
  await assert.rejects(glob('./**', { cwd, signal: ac.signal }), {
    message: yeet.message,
  })
})

test('mid-abort walk', async () => {
  const ac = new AbortController()
  const res = glob('./**', { cwd, signal: ac.signal })
  ac.abort(yeet)
  await assert.rejects(res, { message: yeet.message })
})

test('pre abort sync walk', () => {
  const ac = new AbortController()
  ac.abort(yeet)
  assert.throws(() => globSync('./**', { cwd, signal: ac.signal }), Error)
})

test('mid-abort sync walk', async () => {
  const ac = new AbortController()
  // glob does its fs work in path-scurry, a package in node_modules,
  // so the mock of fs goes to an instance of path-scurry.
  const scurry = await mockImport(
    () => import('path-scurry'),
    [[() => import('fs'), mocks(ac).fs]],
  )
  const { globSync } = await mockImport(
    () => import('../dist/esm/index.js'),
    [[() => import('path-scurry'), scurry]],
  )
  assert.throws(() => globSync('./**', { cwd, signal: ac.signal }), Error)
})

test('pre abort iterate', async () => {
  const ac = new AbortController()
  ac.abort(yeet)
  const s = globIterate('./**', { cwd, signal: ac.signal })
  await assert.rejects(s.next(), { message: yeet.message })
})

test('mid-abort iterate', async () => {
  const ac = new AbortController()
  const s = globIterate('./**', { cwd, signal: ac.signal })
  assert.equal((await s.next()).done, false)
  ac.abort(yeet)
  await assert.rejects(s.next(), { message: yeet.message })
  await assert.rejects(s.next(), { message: yeet.message })
})

test('abort iterate while next() waits', async () => {
  const ac = new AbortController()
  const s = globIterate('./**', { cwd, signal: ac.signal })
  const res = s.next()
  ac.abort(yeet)
  await assert.rejects(res, { message: yeet.message })
})

test('pre abort sync iterate', () => {
  const ac = new AbortController()
  ac.abort(yeet)
  const s = globIterateSync('./**', { cwd, signal: ac.signal })
  assert.throws(() => s.next(), Error)
})

test('mid-abort sync iterate', () => {
  const ac = new AbortController()
  const s = globIterateSync('./**', { cwd, signal: ac.signal })
  assert.equal(s.next().done, false)
  ac.abort(yeet)
  assert.throws(() => s.next(), Error)
})

describe('no more reads after abort', () => {
  const mk = (n: number): Record<string, any> =>
    n ? { a: mk(n - 1), b: mk(n - 1), f: '' } : { f: '' }
  const cwd = testdir(mk(5))
  const counted = (ac: AbortController) => {
    const c = { calls: 0 }
    const abortFirst = () => {
      if (++c.calls === 1) ac.abort(yeet)
    }
    const cfs = {
      ...fs,
      readdir: (...args: any[]) => {
        abortFirst()
        return (fs.readdir as any)(...args)
      },
      readdirSync: (...args: any[]) => {
        abortFirst()
        return (fs.readdirSync as any)(...args)
      },
    }
    return { c, cfs }
  }

  test('async', async () => {
    const ac = new AbortController()
    const { c, cfs } = counted(ac)
    await assert.rejects(glob('**', { cwd, signal: ac.signal, fs: cfs }), {
      message: yeet.message,
    })
    const atReject = c.calls
    await new Promise(r => setTimeout(r, 100))
    assert.equal(c.calls, atReject)
  })

  test('iterate', async () => {
    const ac = new AbortController()
    const { c, cfs } = counted(ac)
    const s = globIterate('**', { cwd, signal: ac.signal, fs: cfs })
    await assert.rejects(s.next(), { message: yeet.message })
    const atReject = c.calls
    await new Promise(r => setTimeout(r, 100))
    assert.equal(c.calls, atReject)
  })

  test('sync iterate', () => {
    const ac = new AbortController()
    const { c, cfs } = counted(ac)
    const s = globIterateSync('**', { cwd, signal: ac.signal, fs: cfs })
    assert.throws(() => [...s], Error)
    assert.equal(c.calls, 1)
  })
})

describe('a shared signal does not retain walks', () => {
  const expected = globSync('./**', { cwd }).sort()

  test('completed walks', async () => {
    const ac = new AbortController()
    const options = { cwd, signal: ac.signal }
    const listener = () => {}
    ac.signal.addEventListener('abort', listener)
    for (let i = 0; i < 20; i++) {
      assert.deepEqual((await glob('./**', options)).sort(), expected)
      assert.deepEqual(globSync('./**', options).sort(), expected)
      assert.deepEqual(
        [...globIterateSync('./**', options)].sort(),
        expected,
      )
      const iterated: string[] = []
      for await (const p of globIterate('./**', options)) iterated.push(p)
      assert.deepEqual(iterated.sort(), expected)
      assert.deepEqual(getEventListeners(ac.signal, 'abort'), [listener])
    }
  })

  test('aborted walks', async () => {
    const ac = new AbortController()
    ac.abort(yeet)
    const options = { cwd, signal: ac.signal }
    await assert.rejects(glob('./**', options), { message: yeet.message })
    assert.throws(() => globSync('./**', options), Error)
    assert.deepEqual(getEventListeners(ac.signal, 'abort'), [])
  })

  test('reused Glob', async () => {
    const ac = new AbortController()
    const g = new Glob('./**', { cwd, signal: ac.signal })
    for (let i = 0; i < 20; i++) {
      assert.deepEqual((await g.walk()).sort(), expected)
      assert.deepEqual(g.walkSync().sort(), expected)
      assert.deepEqual(getEventListeners(ac.signal, 'abort'), [])
    }
  })

  test('empty walks', async () => {
    const ac = new AbortController()
    const options = { cwd, signal: ac.signal }
    assert.deepEqual(await glob('no-such-file', options), [])
    assert.deepEqual(globSync('no-such-file', options), [])
    assert.deepEqual(getEventListeners(ac.signal, 'abort'), [])
  })

  test('mid-abort walk', async () => {
    const ac = new AbortController()
    const res = glob('./**', { cwd, signal: ac.signal })
    ac.abort(yeet)
    await assert.rejects(res, { message: yeet.message })
    assert.deepEqual(getEventListeners(ac.signal, 'abort'), [])
  })
})
