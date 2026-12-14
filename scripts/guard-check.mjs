import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = path => readFileSync(join(root, path), 'utf8')
const files = readdirSync(join(root, 'src'), { recursive: true })
  .map(path => 'src/' + path.split(sep).join('/'))
  .filter(path => /\.(?:[jt]sx?|glsl|vert|frag)$/.test(path))
const gameplay = resolve(root, 'src/game')
const references = new Set()
const checkedShaderCalls = { pow: 0, normalize: 0 }
const modelShaderCalls = { pow: 0, normalize: 0 }
const thresholds = []
const forbiddenGlobals = new Set([
  'window', 'document', 'navigator', 'localStorage', 'sessionStorage', 'globalThis', 'HTMLElement',
  'HTMLCanvasElement', 'CanvasRenderingContext2D', 'requestAnimationFrame', 'performance', 'Date', 'THREE',
])

// GLSL operators can take nested expressions. Match the complete argument before checking its guard.
function auditGLSL(text, file) {
  const shader = text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '')
  for (const match of shader.matchAll(/\b(pow|normalize)\s*\(/g)) {
    const op = match[1]
    const start = match.index + match[0].length
    let depth = 1
    let end = start
    let firstClose
    for (; end < shader.length && depth; end++) {
      if (shader[end] === '(') depth++
      if (shader[end] === ')') depth--
      if (shader[end] === ')' && depth === 1) firstClose ??= end
    }
    const args = shader.slice(start, end - 1).replace(/\s/g, '')
    // The entire base must be clamped, including nested expressions such as abs(dot(N, V)).
    const safe = op === 'pow'
      ? /^max\(0\.0001,/.test(args) && firstClose !== undefined && /^\s*,/.test(shader.slice(firstClose + 1, end))
      : /\+vec3\((?:1e-5|0\.00001)\)$/.test(args)
    assert(depth === 0 && safe, file + ' contains unsafe GLSL ' + op + '(' + args + ')')
    checkedShaderCalls[op]++
    if (file === 'src/render/ModelLibrary.ts') modelShaderCalls[op]++
  }
}

function auditImport(specifier, file) {
  if (specifier === 'vitest' && file.endsWith('.test.ts')) return
  assert(specifier?.startsWith('.'), file + ' imports an external dependency: ' + specifier)
  const target = resolve(root, file, '..', specifier)
  const insideGame = relative(gameplay, target)
  assert(!insideGame.startsWith('..') && !insideGame.includes(':'), file + ' imports outside src/game')
}

function auditSource(file) {
  const text = read(file)
  assert(!/effekseer|ozz-animation/i.test(text), file + ' uses a prohibited engine')
  if (/\.(?:glsl|vert|frag)$/.test(file)) return auditGLSL(text, file)
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const game = file.startsWith('src/game/')
  const deterministic = game || file.startsWith('src/vfx/')
  const constants = new Map()
  for (const statement of tree.statements) {
    if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue
    for (const { name, initializer } of statement.declarationList.declarations) {
      if (initializer && ts.isNumericLiteral(initializer)) constants.set(name.getText(tree), Number(initializer.text))
    }
  }
  function checkThreshold(node) {
    assert(node, file + ' has no explicit bloom threshold')
    const value = ts.isNumericLiteral(node) ? Number(node.text) : constants.get(node.getText(tree))
    assert(Number.isFinite(value) && value >= 1.05, file + ' has an unsafe or nonconstant bloom threshold')
    thresholds.push(value)
  }
  function visit(node) {
    if (game && ts.isIdentifier(node)) {
      assert(!forbiddenGlobals.has(node.text), file + ' uses ' + node.text)
    }
    if (game && (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
      auditImport(node.moduleSpecifier.text, file)
    }
    if (game && ts.isImportTypeNode(node)) auditImport(node.argument.literal?.text, file)
    if (game && ts.isExternalModuleReference(node)) auditImport(node.expression.text, file)
    if (game && ts.isCallExpression(node) &&
        (node.expression.kind === ts.SyntaxKind.ImportKeyword || node.expression.getText(tree) === 'require')) {
      auditImport(node.arguments[0]?.text, file)
    }
    if (deterministic && (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))) {
      const key = ts.isPropertyAccessExpression(node) ? node.name.text : node.argumentExpression.text
      assert(node.expression.getText(tree) !== 'Math' || key !== 'random', file + ' uses unseeded randomness')
    }
    // Include untagged onBeforeCompile snippets and shader .replace() injections.
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      if (/\b(pow|normalize)\s*\(/.test(node.text)) auditGLSL(node.text, file)
      if (!file.endsWith('.test.ts')) references.add(node.text)
    }
    if (ts.isNewExpression(node) && node.expression.getText(tree).endsWith('UnrealBloomPass')) {
      checkThreshold(node.arguments?.[3])
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        node.left.getText(tree).endsWith('.threshold')) {
      checkThreshold(node.right)
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
}

function auditAssets(entries, count, directory, ext) {
  assert.equal(entries.length, count, directory + ' manifest size')
  assert.equal(new Set(entries.map(entry => entry.id)).size, count, directory + ' IDs must be unique')
  for (const { id, file } of entries) {
    assert(/^[a-z0-9_]+$/.test(id), 'Invalid asset ID')
    assert.equal(file, 'assets/' + directory + '/' + id + ext)
    assert(references.has(id) || references.has(id + ext) || references.has(file), 'Unused asset: ' + file)
    const data = readFileSync(join(root, 'public', file))
    assert(data.length > 0, 'Empty asset: ' + file)
    if (ext === '.glb') {
      assert.equal(data.toString('ascii', 0, 4), 'glTF', file)
      assert.equal(data.readUInt32LE(8), data.length, 'Truncated GLB: ' + file)
      assert.equal(data.readUInt32LE(16), 0x4e4f534a, 'Missing GLB JSON chunk: ' + file)
      const gltf = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)))
      assert(gltf.meshes.every(mesh => mesh.primitives.every(primitive => !Object.hasOwn(primitive.attributes, 'COLOR_0'))),
        'Frozen GLB carries COLOR_0: ' + file)
    }
  }
}

for (const file of files) auditSource(file)
for (const name of readdirSync(join(root, 'docs/vfx-kit-ref')).filter(name => name.endsWith('.ts'))) {
  assert(files.includes('src/vfx/' + name), 'Missing VFX kit module: ' + name)
}
const renderer = read('src/render/GameRenderer.ts')
assert.match(renderer, /new\s+\w*\.?EffectComposer\s*\(/)
assert.match(renderer, /type\s*:\s*(?:THREE\.)?HalfFloatType\b/)
assert.match(renderer, /samples\s*[:=]/)
assert(thresholds.length, 'Missing bloom threshold')
assert(checkedShaderCalls.pow && checkedShaderCalls.normalize, 'No guarded GLSL detected')
assert(modelShaderCalls.pow && modelShaderCalls.normalize >= 2, 'Missing guarded model Fresnel shader')
const models = read('src/render/ModelLibrary.ts')
assert.match(models, /deleteAttribute\(\s*['"]color['"]\s*\)|delete\s+[\w.]+\.attributes\.color/)
assert.match(models, /\.vertexColors\s*=\s*false\b/)
assert.match(models, /\.needsUpdate\s*=\s*true\b/)
const index = read('index.html')
assert.match(index, /<title>金港柴兵 · PAW EXTRACT<\/title>/)
assert.doesNotMatch(index, /白盒|demo|todo/i)
assert.doesNotMatch(read('package.json'), /effekseer|ozz-animation/i)
assert.doesNotMatch(read('package-lock.json'), /effekseer|ozz-animation/i)
// The frozen audio manifest includes a UTF-8 BOM. Match fetch().json() decoding.
const { models: modelEntries } = JSON.parse(read('public/assets/models/manifest.json').trimStart())
const { bgm, sfx } = JSON.parse(read('public/assets/audio/manifest.json').trimStart())
const requiredModels = [
  'shiba_operator', 'tactical_blaster', 'enemy_cat_raider', 'boss_mecha_crab', 'loot_crate_gold',
  'extract_beacon', 'dock_workbench', 'harbor_crane', 'harbor_tugboat',
  'weapon_shotgun', 'weapon_volt_smg', 'weapon_rail_sniper',
]
const requiredAudioCount = 23
assert.deepEqual(modelEntries.map(entry => entry.id).sort(), requiredModels.sort(), 'Frozen model set changed')
auditAssets(modelEntries, requiredModels.length, 'models', '.glb')
auditAssets([bgm, ...sfx], requiredAudioCount, 'audio', '.mp3')
console.log('Guard passed', { sources: files.length, checkedShaderCalls, modelShaderCalls, thresholds, models: modelEntries.length, audio: requiredAudioCount })
