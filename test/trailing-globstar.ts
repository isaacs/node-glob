import { symlinkSync } from 'fs'
import { relative } from 'path'
import { assert, describe, test, testdir } from 'ubqtest'
import { glob } from '../src/index.js'

const skip = process.platform === 'win32' && 'skip on windows'

const dir = relative(
  process.cwd(),
  testdir({
    realdir: { file: 'x' },
    realfile: 'x',
  }),
)
if (!skip) {
  symlinkSync('realdir', `${dir}/dirlink`)
  symlinkSync('realfile', `${dir}/filelink`)
  symlinkSync('this-does-not-exist', `${dir}/brokenlink`)
}

const sort = (a: string[]) => a.sort((x, y) => x.localeCompare(y, 'en'))

// A trailing `/**` matches the directory itself and everything
// under it, but it cannot descend into a file: `file/**` matches
// nothing, just as `file/` does and as in bash. A symbolic link
// counts only if it points at a directory.
describe('trailing globstar', { skip }, () => {
  const cases: [string, string[]][] = [
    [`${dir}/realfile/**`, []],
    [`${dir}/filelink/**`, []],
    [`${dir}/brokenlink/**`, []],
    [`${dir}/realfile/**/file`, []],
    [`${dir}/realdir/**`, [`${dir}/realdir`, `${dir}/realdir/file`]],
    [`${dir}/dirlink/**`, [`${dir}/dirlink`, `${dir}/dirlink/file`]],
    // files under a walked directory still match the `**`
    [
      `${dir}/**`,
      [
        `${dir}`,
        `${dir}/brokenlink`,
        `${dir}/dirlink`,
        `${dir}/filelink`,
        `${dir}/realdir`,
        `${dir}/realdir/file`,
        `${dir}/realfile`,
      ],
    ],
  ]
  for (const [pattern, expect] of cases) {
    test(pattern, async () => {
      assert.deepEqual(sort(await glob(pattern)), sort([...expect]))
      assert.deepEqual(sort(glob.globSync(pattern)), sort([...expect]))
    })
  }

  test('nodir drops the directory itself', async () => {
    const pattern = `${dir}/dirlink/**`
    const expect = [`${dir}/dirlink/file`]
    assert.deepEqual(
      sort(await glob(pattern, { nodir: true })),
      sort([...expect]),
    )
    assert.deepEqual(
      sort(glob.globSync(pattern, { nodir: true })),
      sort([...expect]),
    )
  })
})
