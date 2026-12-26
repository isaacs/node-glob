import { assert, describe, mockImport, test } from 'ubqtest'
import { fs as memfs, vol } from 'memfs'
import { glob, globSync } from '../src/index.js'

const skip =
  process.platform === 'win32' && 'this test does not work on windows'

const setup = () => vol.fromJSON({ '/x': 'abc' })

const fs = memfs as unknown as typeof import('fs')
const fsp = memfs.promises as unknown as typeof import('fs/promises')

// glob does its fs work in path-scurry, a package in node_modules, so
// the mock of fs goes to an instance of path-scurry.
// A mock can only have keys that the real module exports, and memfs
// has some that node does not. Mock only what path-scurry imports.
const mockGlob = async () => {
  const { lstatSync, readdir, readdirSync, readlinkSync, realpathSync } =
    fs
  const scurry = await mockImport(
    () => import('path-scurry'),
    [
      [
        () => import('fs'),
        { lstatSync, readdir, readdirSync, readlinkSync, realpathSync },
      ],
      [
        () => import('node:fs/promises'),
        {
          lstat: fsp.lstat,
          readdir: fsp.readdir,
          readlink: fsp.readlink,
          realpath: fsp.realpath,
        },
      ],
    ],
  )
  return mockImport(
    () => import('../src/index.js'),
    [[() => import('path-scurry'), scurry]],
  )
}

const patterns = ['/**/*', '/*', '/x']
const cwds = ['/', undefined]
for (const pattern of patterns) {
  describe(pattern, { skip }, () => {
    for (const cwd of cwds) {
      describe(`cwd=${cwd}`, () => {
        test('mocking the fs', async () => {
          setup()
          const { glob } = await mockGlob()
          assert.deepEqual(await glob(pattern, { nodir: true, cwd }), [
            '/x',
          ])
        })
        test('passing in fs argument', async () => {
          setup()
          assert.deepEqual(await glob(pattern, { nodir: true, cwd, fs }), [
            '/x',
          ])
        })
      })
    }
  })
}

test('maxDepth zero at the filesystem root', async () => {
  setup()
  const opts = { cwd: '/', platform: 'linux' as const, fs, maxDepth: 0 }
  assert.deepEqual(await glob('*', opts), [])
  assert.deepEqual(globSync('*', opts), [])
})
