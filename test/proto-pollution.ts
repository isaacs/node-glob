// A property that other code adds to Object.prototype is not an option.

import { symlinkSync } from 'fs'
import { assert, test, testdir } from 'ubqtest'
import type { GlobOptions } from '../src/index.js'
import {
  escape,
  glob,
  Glob,
  globIterateSync,
  globSync,
  hasMagic,
  Ignore,
} from '../src/index.js'

const cwd = testdir({
  '.secret.txt': '',
  'public.txt': '',
  a1: '',
  b1: '',
  nested: { 'inner.txt': '', deep: { 'x.txt': '' } },
})
const other = testdir({ 'outside.txt': '' })
const skipLink = process.platform === 'win32'
if (!skipLink) symlinkSync('nested', `${cwd}/link`)

const patterns = [
  '/outside.txt',
  '*',
  '*.txt',
  '**/*',
  '{a,b}1',
  '+(a|b)1',
  'nested/**',
  'link/**',
  '*/',
  'PUBLIC.TXT',
  'a\\1',
]

// the results of each part of the API, as one string
const snapshot = async (): Promise<string> => {
  const out: unknown[] = []
  const add = async (fn: () => unknown) => {
    try {
      const res = (await fn()) as (string | { relative(): string })[]
      out.push(
        res.map(r => (typeof r === 'string' ? r : r.relative())).sort(),
      )
    } catch (er) {
      out.push(String(er))
    }
  }
  for (const p of patterns) {
    await add(() => globSync(p, { cwd }))
    await add(() =>
      globSync(p, Object.assign(Object.create(null), { cwd })),
    )
    await add(() => glob(p, { cwd }))
    await add(() => [...globIterateSync(p, { cwd })])
    await add(() => new Glob(p, { cwd }).walkSync())
    await add(() => globSync(p, { cwd, ignore: ['nested/**'] }))
    await add(() => globSync(p, { cwd, ignore: new Ignore(['*1'], {}) }))
    out.push(hasMagic(p), hasMagic(p, {}), escape(p), escape(p, {}))
  }
  const ig = new Ignore(['nested/', '/public.txt', 'A1'], {})
  out.push(
    ig.ignoredPath('nested', '/x/nested', true),
    ig.ignoredPath('a1', '/public.txt', false),
  )
  return JSON.stringify(out)
}

const polluted: Record<string, unknown> = {
  absolute: true,
  allowWindowsEscape: false,
  braceExpandMax: 1,
  cwd: other,
  dot: true,
  dotRelative: true,
  follow: true,
  fs: {},
  ignore: 'public.txt',
  includeChildMatches: false,
  magicalBraces: true,
  mark: true,
  matchBase: true,
  maxDepth: 0,
  nobrace: true,
  nocase: true,
  nodir: true,
  noext: true,
  noglobstar: true,
  normalize: true,
  platform: process.platform === 'win32' ? 'linux' : 'win32',
  posix: true,
  realpath: true,
  root: other,
  scurry: { nocase: true },
  signal: AbortSignal.abort(),
  stat: true,
  windowsPathsNoEscape: true,
  withFileTypes: true,
  // options of minimatch that are not options of glob
  flipNegate: true,
  nocomment: false,
  nonegate: false,
  optimizationLevel: 0,
  partial: true,
}

test('properties of Object.prototype are not options', async () => {
  const clean = await snapshot()
  const proto = Object.prototype as unknown as Record<string, unknown>
  for (const [name, value] of Object.entries(polluted)) {
    let got: string
    Object.defineProperty(proto, name, {
      value,
      enumerable: true,
      configurable: true,
      writable: true,
    })
    try {
      got = await snapshot()
    } finally {
      delete proto[name]
    }
    assert.equal(got, clean, name)
  }
})

test('Glob#opts has no prototype', () => {
  const g = new Glob('*', { cwd })
  assert.equal(Object.getPrototypeOf(g.opts), null)
  assert.equal(g.opts.cwd, cwd)
  const proto = Object.prototype as unknown as Record<string, unknown>
  proto.dot = true
  try {
    assert.equal((g.opts as GlobOptions).dot, undefined)
    // a Glob as the options of another one
    assert.equal(new Glob('*', g).dot, false)
  } finally {
    delete proto.dot
  }
})

test('options of a class, a prototype, or not enumerable are used', () => {
  class Opts {
    cwd = cwd
    get dot() {
      return true
    }
  }
  const expect = globSync('*', { cwd, dot: true }).sort()
  assert(expect.includes('.secret.txt'))
  assert.deepEqual(globSync('*', new Opts()).sort(), expect)
  assert.deepEqual(
    globSync('*', Object.create({ cwd, dot: true })).sort(),
    expect,
  )
  const hidden = Object.defineProperty({ cwd }, 'dot', { value: true })
  assert.deepEqual(globSync('*', hidden).sort(), expect)
  const bare = Object.assign(Object.create(null), { cwd, dot: true })
  assert.deepEqual(globSync('*', bare).sort(), expect)
})
