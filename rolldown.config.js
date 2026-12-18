import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

// Load the source map that tshy made for each file, so that the map of
// the bundle points to the TypeScript files in src.
const tshySourceMaps = {
  name: 'tshy-source-maps',
  async load(id) {
    const [code, json] = await Promise.all([
      readFile(id, 'utf8'),
      readFile(`${id}.map`, 'utf8'),
    ])
    const map = JSON.parse(json)
    map.sources = map.sources.map(source => resolve(dirname(id), source))
    return { code, map }
  },
}

// Bundle the files that tshy made into one file for each module type.
const output = format => ({
  file: `dist/${format}/index.min.js`,
  format,
  exports: 'named',
  minify: true,
  sourcemap: true,
})

export default {
  input: 'dist/esm/index.js',
  plugins: [tshySourceMaps],
  output: [output('esm'), output('commonjs')],
}
