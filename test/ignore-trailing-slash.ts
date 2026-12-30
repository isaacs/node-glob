import { symlinkSync } from 'fs'
import { assert, describe, test, testdir } from 'ubqtest'
import type { Path } from 'path-scurry'
import { PathScurry } from 'path-scurry'
import { glob, globSync, Ignore } from '../src/index.js'

const skip = process.platform === 'win32' && 'skip on windows'

const cwd = testdir({
  realdir: { file: 'x' },
  realfile: 'x',
})
if (!skip) {
  symlinkSync('realdir', `${cwd}/dirlink`)
  symlinkSync('realfile', `${cwd}/filelink`)
  symlinkSync('this-does-not-exist', `${cwd}/brokenlink`)
}

const sort = (a: string[]) => a.sort((x, y) => x.localeCompare(y, 'en'))
const all = ['brokenlink', 'dirlink', 'filelink', 'realdir', 'realfile']

// An ignore pattern with a trailing slash (or `/.`) matches only
// directories, the same as a glob pattern with a trailing slash.
// A symbolic link counts only if it points at a directory.
describe('ignore patterns with a trailing slash', { skip }, () => {
  const cases: [string, string[]][] = [
    ['*/', ['brokenlink', 'filelink', 'realfile']],
    ['*/.', ['brokenlink', 'filelink', 'realfile']],
    ['realdir/', ['brokenlink', 'dirlink', 'filelink', 'realfile']],
    ['realdir/.', ['brokenlink', 'dirlink', 'filelink', 'realfile']],
    ['dirlink/', ['brokenlink', 'filelink', 'realdir', 'realfile']],
    ['realfile/', all],
    ['realfile/.', all],
    ['filelink/', all],
    ['brokenlink/', all],
    // a trailing globstar matches the directory itself, not a file
    ['realdir/**', ['brokenlink', 'dirlink', 'filelink', 'realfile']],
    ['realfile/**', all],
    // a link to a directory is ignored by a trailing globstar,
    // a link to a file is not
    ['dirlink/**', ['brokenlink', 'filelink', 'realdir', 'realfile']],
    ['filelink/**', all],
    ['**/dirlink/**', ['brokenlink', 'filelink', 'realdir', 'realfile']],
    // without the trailing slash, all of them still match
    ['realfile', ['brokenlink', 'dirlink', 'filelink', 'realdir']],
  ]
  // a literal pattern finds the path before its type is known
  const literal: [string, string, string[]][] = [
    ['realfile', 'realfile/', ['realfile']],
    ['filelink', 'filelink/', ['filelink']],
    ['brokenlink', 'brokenlink/', ['brokenlink']],
    ['realdir', 'realdir/', []],
    ['dirlink', 'dirlink/', []],
    ['dirlink', 'dirlink/**', []],
    ['filelink', 'filelink/**', ['filelink']],
  ]
  for (const [pattern, ignore, expect] of literal) {
    test(`${pattern} ignore: ${ignore}`, async () => {
      const opts = { cwd, ignore }
      assert.deepEqual(sort(await glob(pattern, opts)), sort([...expect]))
      assert.deepEqual(sort(globSync(pattern, opts)), sort([...expect]))
    })
  }
  for (const [pattern, ignore, expect] of literal) {
    test(`${pattern} Ignore instance: ${ignore}`, async () => {
      const opts = {
        cwd,
        ignore: new Ignore([ignore], {}, new PathScurry(cwd).cwd),
      }
      assert.deepEqual(sort(await glob(pattern, opts)), sort([...expect]))
      assert.deepEqual(sort(globSync(pattern, opts)), sort([...expect]))
    })
  }
  test('Ignore#ignored leaves a broken link unignored after failed realpath', async () => {
    const scurry = new PathScurry(cwd)
    const broken = scurry.cwd.resolve('brokenlink')
    broken.lstatSync()
    const ign = new Ignore(['brokenlink/', 'brokenlink/.'], {}, scurry.cwd)
    // a link is not a directory until its target is known to be one
    assert.equal(ign.ignored(broken), false)
    assert.equal(await broken.realpath(), undefined)
    assert.equal(ign.ignored(broken), false)
    assert.equal(broken.realpathSync(), undefined)
    assert.equal(ign.ignored(broken), false)
  })
  test('a custom ignore object with hasDirOnly gets resolved links', async () => {
    const ignore = {
      hasDirOnly: true,
      ignored: (p: Path) =>
        p.isSymbolicLink() && !!p.realpathCached()?.isDirectory(),
    }
    const expect = ['brokenlink', 'filelink', 'realdir', 'realfile']
    const opts = { cwd, ignore }
    assert.deepEqual(sort(await glob('*', opts)), sort([...expect]))
    assert.deepEqual(sort(globSync('*', opts)), sort([...expect]))
  })
  test('Ignore#ignored with a resolved link', () => {
    const scurry = new PathScurry(cwd)
    const ign = new Ignore(['dirlink/', 'filelink/'], {}, scurry.cwd)
    const dirlink = scurry.cwd.resolve('dirlink')
    dirlink.lstatSync()
    dirlink.realpathSync()?.lstatSync()
    assert.equal(ign.ignored(dirlink), true)
    const filelink = scurry.cwd.resolve('filelink')
    filelink.lstatSync()
    filelink.realpathSync()?.lstatSync()
    assert.equal(ign.ignored(filelink), false)
  })
  for (const [ignore, expect] of cases) {
    test(`ignore: ${ignore}`, async () => {
      const opts = { cwd, ignore }
      assert.deepEqual(sort(await glob('*', opts)), sort([...expect]))
      assert.deepEqual(sort(globSync('*', opts)), sort([...expect]))
    })
    test(`ignore as an Ignore instance: ${ignore}`, async () => {
      const opts = {
        cwd,
        ignore: new Ignore([ignore], {}, new PathScurry(cwd).cwd),
      }
      assert.deepEqual(sort(await glob('*', opts)), sort([...expect]))
      assert.deepEqual(sort(globSync('*', opts)), sort([...expect]))
    })
    // this walk tests each path with its Path object
    test(`ignore: ${ignore}, includeChildMatches: false`, async () => {
      const opts = { cwd, ignore, includeChildMatches: false }
      assert.deepEqual(sort(await glob('*', opts)), sort([...expect]))
      assert.deepEqual(sort(globSync('*', opts)), sort([...expect]))
    })
  }
})

// With realpath, a literal pattern still runs the ignore test on
// the path as given, not only on the resolved path.
describe('ignore with realpath', { skip }, () => {
  const cases: [string, string, number][] = [
    ['dirlink', 'dirlink', 0],
    ['dirlink', 'dirlink/', 0],
    ['dirlink', 'dirlink/**', 0],
    ['realfile', 'realfile/', 1],
    ['filelink', 'filelink/', 1],
  ]
  for (const [pattern, ignore, length] of cases) {
    test(`${pattern} ignore: ${ignore}`, async () => {
      const opts = { cwd, ignore, realpath: true }
      assert.equal((await glob(pattern, opts)).length, length)
      assert.equal(globSync(pattern, opts).length, length)
    })
  }
})

// The same rules without symbolic links, so that this runs on
// Windows too and the new code is covered there.
describe('ignore patterns with a trailing slash, no links', () => {
  const cases: [string, string[]][] = [
    ['realdir/', ['realfile']],
    ['realdir/.', ['realfile']],
    ['realfile/', ['realdir', 'realfile']],
    ['realfile/.', ['realdir', 'realfile']],
    ['realdir/**', ['realfile']],
    ['realfile/**', ['realdir', 'realfile']],
    ['*/', ['realfile']],
  ]
  for (const [ignore, expect] of cases) {
    test(`ignore: ${ignore}`, async () => {
      const opts = { cwd, ignore }
      const got = (await glob('real*', opts)).filter(
        r => r === 'realdir' || r === 'realfile',
      )
      assert.deepEqual(sort(got), sort([...expect]))
      const gotSync = globSync('real*', opts).filter(
        r => r === 'realdir' || r === 'realfile',
      )
      assert.deepEqual(sort(gotSync), sort([...expect]))
    })
  }
  test('Ignore#ignored with a file and a directory', () => {
    const scurry = new PathScurry(cwd)
    const ign = new Ignore(['realdir/', 'realfile/'], {}, scurry.cwd)
    const realdir = scurry.cwd.resolve('realdir')
    realdir.lstatSync()
    assert.equal(ign.ignored(realdir), true)
    const realfile = scurry.cwd.resolve('realfile')
    realfile.lstatSync()
    assert.equal(ign.ignored(realfile), false)
  })
  test('realpath keeps the ignore test on the path as given', async () => {
    const opts = { cwd, ignore: 'realdir', realpath: true }
    assert.deepEqual(await glob('realdir', opts), [])
    assert.deepEqual(globSync('realdir', opts), [])
    const fileOpts = { cwd, ignore: 'realfile/', realpath: true }
    assert.equal((await glob('realfile', fileOpts)).length, 1)
    assert.equal(globSync('realfile', fileOpts).length, 1)
  })
})
