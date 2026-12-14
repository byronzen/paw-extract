import assert from 'node:assert/strict'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = join(root, 'dist')
const maxBytes = 5_000_000
const signatures = [
  ['private key', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ['access token', /\b(?:AKIA[A-Z0-9]{16}|sk-(?:proj-|live-|test-)?[a-zA-Z0-9_-]{20,}|gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[\w]{30,}|AIza[\w-]{35}|xox[baprs]-[\w-]{16,})\b/],
  ['credential assignment', /(?:api[_-]?key|access[_-]?token|secret[_-]?key|client[_-]?secret|password)["']?\s*[:=]\s*["'][^"'\r\n]{8,}["']/i],
  ['local Windows path', /(?<![\w.])[a-z]:(?:\\+|\/(?!\/))[\w .\u3400-\u9fff-]+(?:[\\/]+[\w.\u3400-\u9fff-]+|\.[a-z0-9]{1,9}\b)/i],
  ['local Unix path', /(?:^|["'\s=])\/(?:Users|home|tmp|private\/var|mnt|var\/folders)\/[\w.-]+\//],
  ['file URL', /file:\/\/\/(?:[a-z]:|Users\/|home\/|tmp\/)/i],
]

function checkBat(bytes, name) {
  assert(!bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), name + ' contains a BOM')
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  assert.doesNotMatch(text, /\r(?!\n)|(?<!\r)\n/, name + ' must use CRLF')
}

function checkFile(path) {
  const name = relative(root, path)
  const size = lstatSync(path).size
  assert(size > 0 && size < maxBytes, name + ' must be nonempty and smaller than 5 MB')
  const bytes = readFileSync(path)
  if (extname(path).toLowerCase() === '.bat') checkBat(bytes, name)
  // Embedded GLB/MP3 metadata can contain source paths too. Never echo a matched credential.
  const text = bytes.toString('utf8')
  for (const [label, pattern] of signatures) assert(!pattern.test(text), name + ' contains a ' + label)
  return size
}

function releaseFiles(directory) {
  assert(lstatSync(directory).isDirectory(), 'Expected a real dist directory. Run npm run build first.')
  const result = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name)
    assert(!entry.isSymbolicLink(), 'Release contains a link: ' + relative(root, path))
    if (entry.isDirectory()) result.push(...releaseFiles(path))
    if (entry.isFile()) result.push(path)
  }
  return result
}

const files = releaseFiles(dist)
const sizes = files.map(checkFile)
for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (entry.isFile() && /\.bat$/i.test(entry.name)) checkFile(join(root, entry.name))
}
const index = readFileSync(join(dist, 'index.html'), 'utf8')
assert.match(index, /<title>金港柴兵 · PAW EXTRACT<\/title>/)
assert.doesNotMatch(index, /白盒|demo|todo/i)
assert.match(index, /<link\b(?=[^>]*\brel=["']icon["'])(?=[^>]*\bhref=["'](?:\.\/)?favicon\.svg["'])[^>]*>/i)
assert.match(readFileSync(join(dist, 'favicon.svg'), 'utf8'), /<svg\b/)
const entryScript = index.match(/<script\b[^>]*\bsrc=["'](?:\.\/)?(assets\/[\w.-]+\.js)["']/)
assert(entryScript && files.includes(join(dist, entryScript[1])), 'Missing relative production script')
for (const directory of ['models', 'audio']) {
  const folder = join('assets', directory)
  const inputs = readdirSync(join(root, 'public', folder))
  for (const name of inputs) {
    const path = join(folder, name)
    const input = readFileSync(join(root, 'public', path))
    assert(input.equals(readFileSync(join(dist, path))), 'Frozen asset differs from source: ' + path)
  }
}
console.log('Release passed', { files: files.length, largestBytes: Math.max(...sizes) })
