import { getEventListeners } from 'events'
import * as fs from 'fs'
import { basename, resolve } from 'path'
import { assert, describe, mockImport, test, testdir } from 'ubqtest'
import './00-setup.js'
import { fileURLToPath } from 'url'
import {
  Glob,
  glob,
  globIterate,
  globIterateSync,
  globSync,
} from '../src/index.js'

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
    () => import('../src/index.js'),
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

test('abort iterate rejects all pending next() calls', async () => {
  const ac = new AbortController()
  const s = globIterate('*', { cwd, signal: ac.signal })
  const results = Promise.allSettled([s.next(), s.next()])
  ac.abort(yeet)
  assert.deepEqual(await results, [
    { status: 'rejected', reason: yeet },
    { status: 'rejected', reason: yeet },
  ])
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

// an async call that comes back after the abort does no work for its
// result
describe('no more work when a call comes back after abort', () => {
  const cwd = testdir({ a: '', b: '', c: '', d: { e: '' } })
  const fixtures = resolve(__dirname, 'fixtures/a')
  const counted = (
    ac: AbortController,
    abortAfter: 'readdir' | 'lstat' | 'realpath',
  ) => {
    const c = { lstat: 0, realpath: 0, ignored: 0 }
    const after = (n: keyof typeof c) => {
      if (ac.signal.aborted) c[n]++
    }
    const cfs = {
      ...fs,
      readdir: (path: any, options: any, cb: any) =>
        (fs.readdir as any)(path, options, (...res: any[]) => {
          if (abortAfter === 'readdir') ac.abort(yeet)
          cb(...res)
        }),
      promises: {
        ...fs.promises,
        lstat: async (...args: any[]) => {
          after('lstat')
          const res = await (fs.promises.lstat as any)(...args)
          // not the lstat of the cwd, at the start of the walk
          if (
            abortAfter === 'lstat' &&
            basename(String(args[0])) === 'a'
          ) {
            ac.abort(yeet)
          }
          return res
        },
        realpath: async (...args: any[]) => {
          after('realpath')
          const res = await (fs.promises.realpath as any)(...args)
          if (abortAfter === 'realpath') ac.abort(yeet)
          return res
        },
      },
    }
    const ignore = {
      ignored: () => {
        after('ignored')
        return false
      },
    }
    return { c, cfs, ignore }
  }

  for (const o of [{ stat: true }, { realpath: true }]) {
    test(`readdir, ${Object.keys(o)[0]}`, async () => {
      const ac = new AbortController()
      const { c, cfs, ignore } = counted(ac, 'readdir')
      await assert.rejects(
        glob('**', { cwd, signal: ac.signal, fs: cfs, ignore, ...o }),
        { message: yeet.message },
      )
      await new Promise(r => setTimeout(r, 100))
      assert.deepEqual(c, { lstat: 0, realpath: 0, ignored: 0 })
    })
  }

  test('realpath of a match', async () => {
    const ac = new AbortController()
    const { c, cfs, ignore } = counted(ac, 'realpath')
    const s = globIterate('**', {
      cwd,
      signal: ac.signal,
      fs: cfs,
      ignore,
      realpath: true,
      stat: true,
    })
    await assert.rejects(
      (async () => {
        for await (const _ of s);
      })(),
      { message: yeet.message },
    )
    await new Promise(r => setTimeout(r, 100))
    assert.equal(c.lstat, 0)
    assert.equal(c.ignored, 0)
  })

  test('lstat of a match', async () => {
    const ac = new AbortController()
    const { c, cfs, ignore } = counted(ac, 'lstat')
    await assert.rejects(
      glob('a', { cwd, signal: ac.signal, fs: cfs, ignore, stat: true }),
      { message: yeet.message },
    )
    assert.equal(c.ignored, 0)
  })

  test(
    'realpath of a symlink match',
    { skip: process.platform === 'win32' && 'no symlink fixture' },
    async () => {
      const ac = new AbortController()
      const { c, cfs } = counted(ac, 'realpath')
      await assert.rejects(
        glob('symlink/a/b/c', {
          cwd: fixtures,
          signal: ac.signal,
          fs: cfs,
          follow: true,
          nodir: true,
        }),
        { message: yeet.message },
      )
      assert.equal(c.lstat, 0)
    },
  )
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
