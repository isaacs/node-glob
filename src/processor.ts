// synchronous utility for filtering entries and calculating subwalks

import { GLOBSTAR } from 'minimatch'
import type { Path } from 'path-scurry'
import type { MMMatcher, MMPattern, Pattern } from './pattern.js'
import type { GlobWalkerOpts } from './walker.js'

/**
 * A cache of which patterns have been processed for a given Path, in
 * this walk step and the steps that led to it.
 *
 * A step only adds to it before it makes the caches for the next
 * steps, so a copy can look up the chain of caches before it, in
 * place of copying their entries. A pattern for a path that a cache
 * up the chain has already seen is added to that cache's set, so that
 * the other steps that share it see it too. Paths are keyed by their
 * full path, because path-scurry can make a new Path object for the
 * same path once its cache of children is full.
 *
 * The cache must not be shared by all of the steps of a walk. Two `**`
 * portions of different patterns have the same glob string, but they
 * do not follow the same symbolic links.
 *
 * {@link Processor.processPatterns} only looks up a pattern that comes
 * after a string portion of one of the walk's patterns, so only those
 * patterns are stored. A walk of patterns like `**\/*.js` stores
 * nothing, and all of its steps use the same cache object.
 */
export class HasWalkedCache {
  parent?: HasWalkedCache
  store?: Map<string, Set<string>>
  // the glob strings of the patterns that can be looked up
  #lookups: Set<string>

  /**
   * @param from All of the patterns that the walk starts with, or the
   * cache of the step that led to this one.
   */
  constructor(from: Pattern[] | HasWalkedCache) {
    if (from instanceof HasWalkedCache) {
      this.parent = from
      this.#lookups = from.#lookups
      return
    }
    this.#lookups = new Set()
    for (const pattern of from) {
      let p: Pattern | null = pattern
      let rest: Pattern | null
      while (p && (rest = p.rest())) {
        if (p.isString()) this.#lookups.add(rest.globString())
        p = rest
      }
    }
  }

  copy() {
    return this.#lookups.size ? new HasWalkedCache(this) : this
  }

  // the set for the path in this cache, or the closest one before it
  #find(fullpath: string): Set<string> | undefined {
    const set = this.store?.get(fullpath)
    return set || !this.parent ? set : this.parent.#find(fullpath)
  }

  hasWalked(target: Path, pattern: Pattern) {
    return !!this.#find(target.fullpath())?.has(pattern.globString())
  }
  storeWalked(target: Path, pattern: Pattern) {
    const g = pattern.globString()
    if (!this.#lookups.has(g)) return
    const fullpath = target.fullpath()
    const cached = this.#find(fullpath)
    if (cached) cached.add(g)
    else (this.store ??= new Map()).set(fullpath, new Set([g]))
  }
}

/**
 * A record of which paths have been matched in a given walk step,
 * and whether they only are considered a match if they are a directory,
 * and whether their absolute or relative path should be returned.
 * `flags[i]` has the {@link MatchRecord.ABSOLUTE} and
 * {@link MatchRecord.IF_DIR} flags of `paths[i]`.
 */
export class MatchRecord {
  static readonly ABSOLUTE = 2
  static readonly IF_DIR = 1
  paths: Path[] = []
  flags: number[] = []
  // the position of each path, made when add() needs it
  #index?: Map<Path, number>

  /**
   * Add a match that can be anywhere in the record already.
   */
  add(target: Path, absolute: boolean, ifDir: boolean) {
    const { paths } = this
    let i = paths.length - 1
    if (i >= 0 && paths[i] !== target) {
      this.#index ??= new Map(paths.map((p, i) => [p, i]))
      i = this.#index.get(target) ?? -1
    }
    if (i === -1) this.#index?.set(target, paths.length)
    this.#set(i, target, absolute, ifDir)
  }

  /**
   * Add a match that is not in the record, unless it is the last one
   * added. This is faster than {@link MatchRecord.add}. Do not use both
   * methods on the same record.
   */
  addEntry(target: Path, absolute: boolean, ifDir: boolean) {
    const i = this.paths.length - 1
    this.#set(
      i >= 0 && this.paths[i] === target ? i : -1,
      target,
      absolute,
      ifDir,
    )
  }

  #set(i: number, target: Path, absolute: boolean, ifDir: boolean) {
    const n =
      (absolute ? MatchRecord.ABSOLUTE : 0) |
      (ifDir ? MatchRecord.IF_DIR : 0)
    if (i === -1) {
      this.paths.push(target)
      this.flags.push(n)
    } else {
      this.flags[i] = n & (this.flags[i] as number)
    }
  }
}

/**
 * A collection of patterns that must be processed in a subsequent step
 * for a given path. `patterns[i]` has the patterns for `targets[i]`.
 */
export class SubWalks {
  targets: Path[] = []
  patterns: Pattern[][] = []
  // the position of each target, made when add() needs it
  #index?: Map<Path, number>

  /**
   * Add a pattern for a target that can be anywhere in the collection
   * already.
   */
  add(target: Path, pattern: Pattern) {
    const { targets } = this
    let i = targets.length - 1
    if (i >= 0 && targets[i] !== target) {
      this.#index ??= new Map(targets.map((t, i) => [t, i]))
      i = this.#index.get(target) ?? -1
    }
    this.#set(i, target, pattern)
  }

  /**
   * Add a pattern for a target that {@link SubWalks.add} did not add,
   * and that is not in the collection unless it is the last one added
   * with this method. This is faster than {@link SubWalks.add}.
   */
  addEntry(target: Path, pattern: Pattern) {
    if (this.#index) return this.add(target, pattern)
    const i = this.targets.length - 1
    this.#set(
      i >= 0 && this.targets[i] === target ? i : -1,
      target,
      pattern,
    )
  }

  #set(i: number, target: Path, pattern: Pattern) {
    if (!target.canReaddir()) {
      return
    }
    if (i >= 0) {
      const subs = this.patterns[i] as Pattern[]
      const g = pattern.globString()
      for (const p of subs) {
        if (p === pattern || p.globString() === g) return
      }
      subs.push(pattern)
    } else {
      this.#index?.set(target, this.targets.length)
      this.targets.push(target)
      this.patterns.push([pattern])
    }
  }
}

/**
 * The class that processes patterns for a given path.
 *
 * Handles child entry filtering, and determining whether a path's
 * directory contents must be read.
 */
export class Processor {
  hasWalkedCache: HasWalkedCache
  matches = new MatchRecord()
  subwalks = new SubWalks()
  patterns?: Pattern[]
  follow: boolean
  dot: boolean
  opts: GlobWalkerOpts

  constructor(opts: GlobWalkerOpts, hasWalkedCache: HasWalkedCache) {
    this.opts = opts
    this.follow = !!opts.follow
    this.dot = !!opts.dot
    this.hasWalkedCache = hasWalkedCache
  }

  processPatterns(target: Path, patterns: Pattern[]) {
    this.patterns = patterns
    for (let pattern of patterns) {
      let t = target
      this.hasWalkedCache.storeWalked(t, pattern)

      const root = pattern.root()
      const absolute = pattern.isAbsolute() && this.opts.absolute !== false

      // start absolute patterns at root
      if (root) {
        t = t.resolve(
          root === '/' && this.opts.root !== undefined ?
            this.opts.root
          : root,
        )
        const rest = pattern.rest()
        if (!rest) {
          this.matches.add(t, true, false)
          continue
        } else {
          pattern = rest
        }
      }

      if (t.isENOENT()) continue

      let p: MMPattern
      let rest: Pattern | null
      let changed = false
      while (
        typeof (p = pattern.pattern()) === 'string' &&
        (rest = pattern.rest())
      ) {
        const c = t.resolve(p)
        t = c
        pattern = rest
        changed = true
      }
      p = pattern.pattern()
      rest = pattern.rest()
      if (changed) {
        if (this.hasWalkedCache.hasWalked(t, pattern)) continue
        this.hasWalkedCache.storeWalked(t, pattern)
      }

      // now we have either a final string for a known entry,
      // more strings for an unknown entry,
      // or a pattern starting with magic, mounted on t.
      if (typeof p === 'string') {
        // must not be final entry, otherwise we would have
        // concatenated it earlier.
        const ifDir = p === '..' || p === '' || p === '.'
        this.matches.add(t.resolve(p), absolute, ifDir)
        continue
      } else if (p === GLOBSTAR) {
        // if no rest, match and subwalk pattern
        // if rest, process rest and subwalk pattern
        // if it's a symlink, but we didn't get here by way of a
        // globstar match (meaning it's the first time THIS globstar
        // has traversed a symlink), then we follow it. Otherwise, stop.
        if (
          !t.isSymbolicLink() ||
          this.follow ||
          pattern.checkFollowGlobstar()
        ) {
          this.subwalks.add(t, pattern)
        }
        const rp = rest?.pattern()
        const rrest = rest?.rest()
        if (!rest || ((rp === '' || rp === '.') && !rrest)) {
          // only HAS to be a dir if it ends in **/ or **/.
          // but ending in ** will match files as well.
          this.matches.add(t, absolute, rp === '' || rp === '.')
        } else {
          if (rp === '..') {
            // this would mean you're matching **/.. at the fs root,
            // and no thanks, I'm not gonna test that specific case.
            // ubq: not measured: **/.. at the fs root
            const tp = t.parent || t
            if (!rrest) this.matches.add(tp, absolute, true)
            else if (!this.hasWalkedCache.hasWalked(tp, rrest)) {
              this.subwalks.add(tp, rrest)
            }
          }
        }
      } else if (typeof p === 'object') {
        this.subwalks.add(t, pattern)
      }
    }

    return this
  }

  child() {
    return new Processor(this.opts, this.hasWalkedCache.copy())
  }

  // Return a new Processor containing the subwalks for each
  // child entry, and a set of matches, and
  // the same hasWalkedCache as this one. Only processPatterns()
  // adds to the cache, so the results do not need a copy of it.
  // The patterns are the subwalk patterns of the entries' parent.
  filterEntries(patterns: Pattern[], entries: Path[]): Processor {
    // put matches and entry walks into the results processor
    const results = new Processor(this.opts, this.hasWalkedCache)
    for (const e of entries) {
      for (const pattern of patterns) {
        const absolute = pattern.isAbsolute()
        const p = pattern.pattern()
        const rest = pattern.rest()
        if (p === GLOBSTAR) {
          results.testGlobstar(e, pattern, rest, absolute)
        } else if (typeof p === 'object') {
          results.testMatcher(e, p, rest, absolute)
        } else {
          results.testString(e, p, rest, absolute)
        }
      }
    }
    return results
  }

  testGlobstar(
    e: Path,
    pattern: Pattern,
    rest: Pattern | null,
    absolute: boolean,
  ) {
    if (this.dot || !e.name.startsWith('.')) {
      if (!pattern.hasMore()) {
        this.matches.addEntry(e, absolute, false)
      }
      if (e.canReaddir()) {
        // if we're in follow mode or it's not a symlink, just keep
        // testing the same pattern. If there's more after the globstar,
        // then this symlink consumes the globstar. If not, then we can
        // follow at most ONE symlink along the way, so we mark it, which
        // also checks to ensure that it wasn't already marked.
        if (this.follow || !e.isSymbolicLink()) {
          this.subwalks.addEntry(e, pattern)
        } else if (e.isSymbolicLink()) {
          if (rest && pattern.checkFollowGlobstar()) {
            this.subwalks.addEntry(e, rest)
          } else if (pattern.markFollowGlobstar()) {
            this.subwalks.addEntry(e, pattern)
          }
        }
      }
    }
    // if the NEXT thing matches this entry, then also add
    // the rest.
    if (rest) {
      const rp = rest.pattern()
      if (
        typeof rp === 'string' &&
        // dots and empty were handled already
        rp !== '..' &&
        rp !== '' &&
        rp !== '.'
      ) {
        this.testString(e, rp, rest.rest(), absolute)
      } else if (rp === '..') {
        // ubq: not measured: .. at the fs root
        const ep = e.parent || e
        this.subwalks.add(ep, rest)
      } else if (typeof rp === 'object') {
        this.testMatcher(e, rp, rest.rest(), absolute)
      }
    }
  }

  testMatcher(
    e: Path,
    p: MMMatcher,
    rest: Pattern | null,
    absolute: boolean,
  ) {
    // an entry name is one path portion, with no `/`
    if (!p.testUnchecked(e.name)) return
    if (!rest) {
      this.matches.addEntry(e, absolute, false)
    } else {
      this.subwalks.addEntry(e, rest)
    }
  }

  testString(e: Path, p: string, rest: Pattern | null, absolute: boolean) {
    // should never happen?
    if (!e.isNamed(p)) return
    if (!rest) {
      this.matches.addEntry(e, absolute, false)
    } else {
      this.subwalks.addEntry(e, rest)
    }
  }
}
