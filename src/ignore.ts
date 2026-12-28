// give it a pattern, and it'll be able to tell you if
// a given path should be ignored.
// Ignoring a path ignores its children if the pattern ends in /**
// Ignores are always parsed in dot:true mode

import type { MinimatchOptions } from 'minimatch'
import { escape, Minimatch } from 'minimatch'
import type { Path } from 'path-scurry'
import { Pattern } from './pattern.js'
import type { GlobWalkerOpts } from './walker.js'

export interface IgnoreLike {
  ignored?: (p: Path) => boolean
  childrenIgnored?: (p: Path) => boolean
  add?: (ignore: string) => void
  /**
   * True if whether a pattern matches a path depends on the path
   * being a directory, because it ends in a slash, `/.` or `/**`.
   * The walk resolves symbolic links before testing them against
   * such a pattern, so that a link counts only if it points at a
   * directory.
   */
  hasDirOnly?: boolean
}

const defaultPlatform: NodeJS.Platform =
  typeof process === 'object' &&
  process &&
  typeof process.platform === 'string'
    ? process.platform
    : 'linux'

// A resolved directory is literal. Only Windows uses \ as a separator,
// and the [] form of escaping cannot write a literal \ on POSIX.
const escapeDir = (dir: string, platform: NodeJS.Platform) => {
  const path = platform === 'win32' ? dir.replace(/\\/g, '/') : dir
  return escape(path.replace(/\/$/, ''), { magicalBraces: true })
}

/**
 * Class used to process ignored patterns
 */
export class Ignore implements IgnoreLike {
  relative: Minimatch[]
  relativeChildren: Minimatch[]
  absolute: Minimatch[]
  absoluteChildren: Minimatch[]
  platform: NodeJS.Platform
  mmopts: MinimatchOptions
  /**
   * The escaped glob for the directory that a pattern starting with
   * `/` is rooted at, with no trailing `/`.
   */
  slashRoot: string
  hasDirOnly = false

  /**
   * Patterns that start with `/` (but not drive letters or UNC paths
   * on Windows) start at the `root` option if it is set, or else at
   * the root of `cwd`, the same as non-ignored patterns. If `cwd` is
   * not provided, they start at `/`.
   */
  constructor(
    ignored: string[],
    {
      nobrace,
      nocase,
      noext,
      noglobstar,
      normalize,
      platform = defaultPlatform,
      root,
      windowsPathsNoEscape,
      allowWindowsEscape,
      braceExpandMax = 10_000,
    }: GlobWalkerOpts,
    cwd?: Path,
  ) {
    this.relative = []
    this.absolute = []
    this.relativeChildren = []
    this.absoluteChildren = []
    this.platform = platform
    windowsPathsNoEscape =
      !!windowsPathsNoEscape || allowWindowsEscape === false
    this.mmopts = {
      braceExpandMax,
      dot: true,
      nobrace,
      nocase,
      noext,
      noglobstar,
      normalize,
      optimizationLevel: 2,
      platform,
      nocomment: true,
      nonegate: true,
      windowsPathsNoEscape,
    }
    const fullRoot = cwd?.resolve(root ?? '/').fullpath() ?? '/'
    this.slashRoot = escapeDir(fullRoot, platform)
    for (const ign of ignored) this.add(ign)
  }

  #cwdGlob?: string

  // Pass through add() so subclasses see the same call as for any
  // other match, even when they forward only the pattern to super.
  addCwd(cwd: Path) {
    this.#cwdGlob = `${escapeDir(cwd.fullpath(), this.platform)}/**`
    try {
      this.add(this.#cwdGlob)
    } finally {
      this.#cwdGlob = undefined
    }
  }

  add(ign: string) {
    // The cwd is already resolved. Do not mount it on `root` again.
    if (ign === this.#cwdGlob) return this.#addPattern(ign, 'cwd', '**')
    // this is a little weird, but it gives us a clean set of optimized
    // minimatch matchers, without getting tripped up if one of them
    // ends in /** inside a brace section, and it's only inefficient at
    // the start of the walk, not along it.
    // It'd be nice if the Pattern class just had a .test() method, but
    // handling globstars is a bit of a pita, and that code already lives
    // in minimatch anyway.
    // Another way would be if maybe Minimatch could take its set/globParts
    // as an option, and then we could at least just use Pattern to test
    // for absolute-ness.
    // Yet another way, Minimatch could take an array of glob strings, and
    // a cwd option, and do the right thing.
    const mm = new Minimatch(ign, this.mmopts)
    for (let i = 0; i < mm.set.length; i++) {
      const parsed = mm.set[i]
      const globParts = mm.globParts[i]
      // ubq: not measured: minimatch gives a globParts row for each set row
      if (!parsed || !globParts) {
        throw new Error('invalid pattern object')
      }
      // strip off leading ./ portions
      // https://github.com/isaacs/node-glob/issues/570
      // A pattern of only `.` or `./` is the cwd, so that one stays.
      while (
        parsed[0] === '.' &&
        globParts[0] === '.' &&
        parsed.length > 1 &&
        parsed[1] !== ''
      ) {
        parsed.shift()
        globParts.shift()
      }
      const p = new Pattern(parsed, globParts, 0, this.platform)
      const glob =
        p.root() === '/'
          ? `${this.slashRoot}/${p.rest()?.globString() ?? ''}`
          : p.globString()
      this.#addPattern(glob, p, globParts.at(-1))
    }
  }

  #addPattern(glob: string, p: Pattern | 'cwd', last: string | undefined) {
    // Paths are already slash-separated and braces are literal here.
    // The generated cwd exclusion covers all depths even with noglobstar.
    const m = new Minimatch(glob, {
      ...this.mmopts,
      windowsPathsNoEscape: false,
      nobrace: true,
      noglobstar: p === 'cwd' ? false : this.mmopts.noglobstar,
    })
    if (last === '' || last === '.' || last === '**') {
      this.hasDirOnly = true
    }
    if (p === 'cwd' || p.isAbsolute()) {
      this.absolute.push(m)
      if (last === '**') this.absoluteChildren.push(m)
    } else {
      this.relative.push(m)
      if (last === '**') this.relativeChildren.push(m)
    }
  }

  ignored(p: Path): boolean {
    return this.ignoredPath(
      this.relative.length ? p.relative() : '',
      this.absolute.length ? p.fullpath() : '',
      // an unknown type, or a link whose target is not known yet,
      // is tested as if it were a directory
      p.isDirectory()
        ? true
        : p.isSymbolicLink() || p.isUnknown()
          ? p.realpathCached()?.isDirectory()
          : false,
    )
  }

  /**
   * The same as {@link Ignore.ignored}, for a path that has no Path
   * object.
   *
   * @param relative The string that `Path#relative()` gives for the
   * path. Only used if there are relative patterns.
   * @param fullpath The string that `Path#fullpath()` gives for the
   * path. Only used if there are absolute patterns.
   * @param isDir True if the path is a directory, or a symbolic
   * link that points at one, and false if it is known to be
   * neither. A pattern that ends in a slash or `/.` only matches
   * a directory, and a pattern that ends in `/**` matches the
   * directory itself only if it is one. Leave it undefined if
   * the type of the path is not known, and it is tested as if it
   * were a directory.
   */
  ignoredPath(
    relative: string,
    fullpath: string,
    isDir?: boolean,
  ): boolean {
    if (this.relative.length) {
      relative ||= '.'
      for (const m of this.relative) {
        if (
          m.match(relative) ||
          (isDir !== false &&
            (m.match(`${relative}/`) || m.match(`${relative}/.`)))
        ) {
          return true
        }
      }
    }
    if (this.absolute.length) {
      for (const m of this.absolute) {
        if (
          m.match(fullpath) ||
          (isDir !== false &&
            (m.match(`${fullpath}/`) || m.match(`${fullpath}/.`)))
        ) {
          return true
        }
      }
    }
    return false
  }

  childrenIgnored(p: Path): boolean {
    if (this.relativeChildren.length) {
      const relative = `${p.relative() || '.'}/`
      for (const m of this.relativeChildren) {
        if (m.match(relative)) return true
      }
    }
    if (this.absoluteChildren.length) {
      const fullpath = `${p.fullpath()}/`
      for (const m of this.absoluteChildren) {
        if (m.match(fullpath)) return true
      }
    }
    return false
  }
}
