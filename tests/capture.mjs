import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PNG } from 'pngjs'
import { PerspectiveCamera, Vector3 } from 'three'
import { watchErrors, withBrowser } from '../scripts/audio-decode-gate.mjs'

const output = fileURLToPath(new URL('../screenshots/', import.meta.url))
const manifestText = await readFile(new URL('../public/assets/models/manifest.json', import.meta.url), 'utf8')
const manifest = JSON.parse(manifestText.trimStart())
const modelIds = manifest.models.map(model => model.id).sort()
assert.equal(modelIds.length, 12)
assert.equal(new Set(modelIds).size, 12)
assert(modelIds.includes('harbor_crane') && modelIds.includes('harbor_tugboat'))
const weaponNames = { shotgun: '暴风霰弹炮', volt_smg: '电弧冲锋枪', rail_sniper: '金港重狙炮' }
const goldWeapons = Object.keys(weaponNames)
const weaponTracks = ['weapon', ...goldWeapons]
const gearTracks = ['pack', 'armor', 'agility']
for (const id of goldWeapons) assert(modelIds.includes('weapon_' + id))
const scenes = [
  ['title', '01-title-dock-hideout.png', 'title'],
  ['outer_pier', '02-outer-pier-loot.png', 'raid'],
  ['loot_open', '03-loot-open-strip.png', 'raid'],
  ['combat_roll', '04-combat-roll-strip.png', 'raid'],
  ['chip_select', '05-roguelite-chip-select.png', 'chip_select'],
  ['vault_zone', '06-vault-container-zone.png', 'raid'],
  ['boss_crab', '07-boss-mecha-crab.png', 'raid'],
  ['extract_climax', '08-extract-climax.png', 'raid'],
  ['victory', '09-extract-victory.png', 'victory'],
  ['defeat', '10-defeat-safebox-nearmiss.png', 'defeat'],
  ['workshop', '11-dock-upgrade-workshop.png', 'workshop'],
  ['mobile_combat', '12-mobile-844x390.png', 'raid'],
]
const report = {
  passed: false, startedAt: new Date().toISOString(), captures: [], errors: [],
  peakDrawCalls: { desktop: 0, mobile: 0 }, mobileCrowdPeak: 0, mobileCrowdTarget: 85,
  gpu: {}, interactions: {}, mobileBounds: {},
}

const stateOf = page => page.evaluate(() => window.__PAW_DEBUG__.getState())
const cameraOf = page => page.evaluate(() => window.__PAW_DEBUG__.getCameraState())
const step = (page, dt) => page.evaluate(seconds => window.__PAW_DEBUG__.stepFrame(seconds), dt)
const stage = (page, name) => page.evaluate(scenario => window.__PAW_DEBUG__.stageScenario(scenario), name)
const action = (page, name) => page.locator('[data-action="' + name + '"]:visible')
const pad = (page, name) => page.locator('[data-touch-control="' + name + '"]:visible')
const speed = player => Math.hypot(player.vx, player.vz)

function checkWeaponGrip(state) {
  const dock = state.phase === 'title' || state.phase === 'workshop'
  const weapon = dock ? state.workshopWeapon : state.activeWeapon
  const grip = state.weaponGrip
  const context = state.phase + ' ' + weapon + ' ' + JSON.stringify(grip)
  assert.equal(grip?.weapon, weapon, 'Wrong rendered weapon: ' + context)
  assert.equal(grip.style, weapon === 'volt_smg' ? 'one_handed' : 'two_handed', context)
  const held = gap => Number.isFinite(gap) && gap >= 0 && gap < 0.095
  assert(held(grip.rightHandGap), 'Right paw missed the grip: ' + context)
  if (weapon === 'volt_smg') assert.equal(grip.leftHandGap, null, context)
  else assert(held(grip.leftHandGap), 'Left paw missed the forend: ' + context)
  // During a roll or collapse the whole body rotates around its centre.
  assert(Number.isFinite(grip.weaponHeight), context)
  if (!state.player.roll && state.player.hp > 0) {
    assert(grip.weaponHeight >= 0.45 && grip.weaponHeight <= 0.75, 'Invalid grip height: ' + context)
  }
}

async function waitForReady(page) {
  await page.waitForFunction(() => {
    const state = window.__PAW_DEBUG__?.getState()
    return state?.ready || state?.failed
  }, undefined, { timeout: 60_000 })
  const state = await stateOf(page)
  assert(state.ready && !state.failed, 'Harbor assets failed to load')
  assert.equal(state.audioLoadedCount, 23)
}

async function openPage(browser, url, mobile) {
  const viewport = mobile ? { width: 844, height: 390 } : { width: 1280, height: 720 }
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile })
  watchErrors(page, report.errors)
  await page.goto(url, { waitUntil: 'load', timeout: 60_000 })
  await waitForReady(page)
  await page.evaluate(() => document.fonts.ready.then(() => undefined))
  assert.deepEqual(await page.evaluate(() => ({ width: innerWidth, height: innerHeight })), viewport)
  report.gpu[mobile ? 'mobile' : 'desktop'] = await page.evaluate(() => {
    const gl = document.querySelector('#harbor').getContext('webgl2')
    const debug = gl.getExtension('WEBGL_debug_renderer_info')
    return gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)
  })
  return page
}

async function checkRender(page, mobile, phase) {
  const state = await stateOf(page)
  assert.equal(state.phase, phase)
  checkWeaponGrip(state)
  assert.deepEqual([...state.loadedModels].sort(), modelIds)
  assert.equal(state.audioLoadedCount, 23)
  assert.deepEqual(state.projectionRow4, [0, 0, -1, 0])
  assert(state.drawCalls > 0 && state.triangles > 0, 'No geometry rendered')
  const platform = mobile ? 'mobile' : 'desktop'
  const peak = Math.max(report.peakDrawCalls[platform], state.drawCalls, state.peakDrawCalls)
  report.peakDrawCalls[platform] = peak
  assert(peak <= (mobile ? 90 : 140), platform + ' draw budget exceeded: ' + peak)
  if (phase === 'raid') assert(state.enemiesCount > 0 && state.enemiesCount <= 27 && state.cratesCount > 0)
  if (mobile && phase === 'raid' && state.enemiesCount >= 21) {
    report.mobileCrowdPeak = Math.max(report.mobileCrowdPeak, state.drawCalls)
  }
  return state
}

async function checkCamera(page, expected, sprint = false) {
  const camera = await cameraOf(page)
  const tps = expected === 'tps'
  assert.equal(camera.view, expected)
  const expectedFov = (tps ? 52 : 40) + (sprint ? 2.2 : 0)
  assert(Math.abs(camera.fov - expectedFov) < 0.01, 'Unexpected field of view: ' + camera.fov)
  const toggle = action(page, 'camera')
  assert.equal(await toggle.getAttribute('data-view'), expected)
  assert.match(await toggle.textContent(), tps ? /平视\s*360°/ : /俯瞰\s*360°/)
  const reticle = page.locator('[data-camera-reticle]')
  assert.equal(await reticle.isVisible(), tps)
  if (tps) {
    const box = await reticle.boundingBox()
    const { width, height } = page.viewportSize()
    assert(Math.abs(box.x + box.width / 2 - width / 2) < 1 &&
      Math.abs(box.y + box.height / 2 - height / 2) < 1, 'TPS reticle is off center')
  }
  return camera
}

async function checkButtons(page, mobile, scenario) {
  const boxes = await page.evaluate(() => {
    const visible = []
    for (const node of document.querySelectorAll('button, [data-touch-control]')) {
      if (!node.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue
      const { x, y, width, height } = node.getBoundingClientRect()
      const target = document.elementFromPoint(x + width / 2, y + height / 2)
      const name = node.dataset.touchControl || node.dataset.action || node.dataset.chip ||
        node.dataset.upgrade || node.dataset.workshopTab || node.dataset.preview || node.dataset.weapon ||
        node.getAttribute('aria-label') || node.innerText
      visible.push({ name, x, y, width, height, reachable: node.disabled || node.contains(target) })
    }
    return visible
  })
  const viewport = page.viewportSize()
  assert(boxes.length, scenario + ' has no controls')
  for (const [i, box] of boxes.entries()) {
    const message = scenario + ' ' + JSON.stringify(box)
    assert(box.x >= 0 && box.y >= 0 && box.x + box.width <= viewport.width &&
      box.y + box.height <= viewport.height, 'Out of viewport: ' + message)
    assert(box.reachable, 'Control is covered: ' + message)
    if (mobile) assert(box.width >= 48 && box.height >= 48, 'Small touch target: ' + message)
    for (const other of boxes.slice(0, i)) {
      const overlapX = Math.min(box.x + box.width, other.x + other.width) - Math.max(box.x, other.x)
      const overlapY = Math.min(box.y + box.height, other.y + other.height) - Math.max(box.y, other.y)
      assert(overlapX <= 0 || overlapY <= 0, 'Overlapping ' + other.name + ' and ' + message)
    }
  }
  if (mobile) {
    report.mobileBounds[scenario] = boxes
    const weapon = boxes.find(box => box.name === 'weapon')
    const roll = boxes.find(box => box.name === 'roll')
    if (roll) {
      assert(weapon && weapon.y + weapon.height <= roll.y, 'Missing switch control above roll in ' + scenario)
      const radar = await page.locator('.radar').boundingBox()
      const separate = radar && (weapon.x + weapon.width <= radar.x || weapon.x >= radar.x + radar.width ||
        weapon.y >= radar.y + radar.height || weapon.y + weapon.height <= radar.y)
      assert(separate, 'Switch control overlaps radar in ' + scenario)
    }
  }
}

function captureMetrics(image) {
  // A black WebGL surface can still have a bright DOM HUD. Inspect the playfield itself.
  const { width, height, data } = image
  let illuminated = 0
  let count = 0
  let min = 255
  let max = 0
  for (let y = Math.floor(height * 0.3); y < height * 0.7; y++) {
    for (let x = Math.floor(width * 0.3); x < width * 0.7; x++) {
      const i = (y * width + x) * 4
      const light = (data[i] + data[i + 1] + data[i + 2]) / 3
      if (light > 12) illuminated++
      min = Math.min(min, light)
      max = Math.max(max, light)
      count++
    }
  }
  assert(illuminated / count > 0.5 && max - min > 20, 'Blank or black playfield')
  return { illuminatedFraction: illuminated / count, range: max - min }
}

function changedPixels(a, b) {
  let changed = 0
  for (let i = 0; i < a.data.length; i += 4) {
    if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2]) changed++
  }
  return changed / (a.width * a.height)
}

async function checkTracks(page, expected) {
  const visible = await page.locator('[data-upgrade]:visible').evaluateAll(buttons =>
    buttons.map(button => button.dataset.upgrade))
  assert.deepEqual(visible.sort(), [...expected].sort(), 'Unexpected visible workshop tracks')
  const weapons = await page.locator('#weapon-tracks').boundingBox()
  const gear = await page.locator('#gear-tracks').boundingBox()
  if (weapons && gear) assert(weapons.x + weapons.width <= gear.x, 'Workshop columns overlap or stack')
  else if (weapons) assert(weapons.height <= 320, 'Mobile weapon upgrades exceed 320px')
}

// Re-project the staged enemy centers so an off-screen squad cannot satisfy the composition check.
function enemiesInFrame(state, view, width, height) {
  const camera = new PerspectiveCamera(view.fov, width / height, 0.08, 190)
  camera.position.copy(view.position)
  camera.lookAt(view.target.x, view.target.y, view.target.z)
  camera.updateMatrixWorld()
  return state.enemies.filter(enemy => {
    if (enemy.hp <= 0 || Math.hypot(enemy.x - state.player.x, enemy.z - state.player.z) > 42) return false
    const centerHeight = enemy.kind === 'boss' ? 1.27 : enemy.kind === 'elite' ? 0.96 : 0.73
    const center = new Vector3(enemy.x, centerHeight, enemy.z).project(camera)
    return Math.abs(center.x) < 1 && Math.abs(center.y) < 1 && Math.abs(center.z) < 1
  })
}

async function captureScene(page, [scenario, filename, phase], mobile) {
  await stage(page, scenario)
  const frameCount = filename.endsWith('-strip.png') ? 3 : 1
  const record = { scenario, filename, frames: [], changedFractions: [] }
  if (phase === 'raid') {
    const view = scenario === 'vault_zone' || scenario === 'boss_crab' ? 'tps' : 'topdown'
    record.camera = await checkCamera(page, view, scenario === 'outer_pier')
  }
  const { width, height } = page.viewportSize()
  const strip = frameCount === 3 ? new PNG({ width: width * 3, height }) : null
  let previous
  let bytes
  for (let frame = 0; frame < frameCount; frame++) {
    if (frame) await step(page, 0.06)
    const state = await checkRender(page, mobile, phase)
    if (scenario === 'outer_pier') {
      assert(state.player.sprinting && state.player.sprintBlend === 1 && state.sprintDustCount > 0,
        'Outer pier must show the running gait and dust')
      assert(Math.abs(speed(state.player) - 6.1) < 1e-6)
      assert.match(await page.locator('#sprint:visible').innerText(), /小步奔跑/)
    }
    if (scenario === 'vault_zone') {
      assert(record.camera.frontFaceCosine > 0.85 && state.player.combatAimLock === 0,
        'Vault camera must face the idle hero')
      assert(goldWeapons.includes(state.activeWeapon))
      const visible = enemiesInFrame(state, record.camera, width, height)
        .filter(enemy => enemy.squadId.startsWith('vault-'))
      const elite = visible.find(enemy => enemy.kind === 'elite' && visible.some(ally =>
        ally.kind === 'raider' && ally.squadId === enemy.squadId))
      assert(elite, 'No elite and allied raider in the vault camera frustum')
      assert.deepEqual([elite.hp, elite.shield, elite.defense], [360, 210, 90])
      record.framedEnemies = visible.map(enemy => enemy.id)
    }
    if (scenario === 'extract_climax') {
      assert(state.extraction?.active && state.extraction.remaining > 0)
      assert.equal(state.player.hp, Math.ceil(state.player.maxHp * 0.10))
      assert(state.player.shield === 0 && state.player.lastStand > 0, 'Expected last stand during extraction')
      assert(await page.locator('.health.critical').isVisible())
      assert.match(await page.locator('#combat-report:visible').innerText(), /险境保底.*10%/)
    }
    if (scenario === 'boss_crab') {
      const boss = enemiesInFrame(state, record.camera, width, height).find(enemy => enemy.kind === 'boss')
      assert.equal(boss?.hitFlash, 0, 'Boss must be framed without a hit flash')
      assert.equal(state.activeWeapon, 'rail_sniper')
      assert.equal(state.telegraph?.kind, 'sweep')
      assert(Math.abs(state.telegraph.angle * 180 / Math.PI - 65) < 0.01)
      assert.deepEqual([boss.hp, boss.shield, boss.defense], [1800, 420, 145])
      const warning = page.locator('.warning[data-kind="crab"]:visible')
      assert.match(await warning.locator('.alarm b').innerText(), /甲\s*420.*血\s*1800\s*\/\s*1800/)
      assert(await warning.locator('.bar.boss-shield i').isVisible())
      assert(await warning.locator('.bar.warning-value i').isVisible())
      record.boss = { hp: boss.hp, shield: boss.shield, defense: boss.defense, hitFlash: boss.hitFlash }
    }
    if (scenario === 'victory') {
      assert.equal(state.result?.multiplier, 1.5)
      assert.equal(state.result.earned, Math.round(state.result.baseValue * 1.5))
      assert(state.result.unlocked.length > 0)
    }
    if (scenario === 'defeat') {
      assert(state.player.lastStand === 0 && state.player.lastStandCooldown > 0, 'Defeat bypassed last stand')
      assert(state.nearMiss && state.nearMiss.securedValue > 0 && state.nearMiss.lostValue > 0)
      assert(state.nearMiss.secondsRemaining > 0 && state.nearMiss.secondsRemaining < 8)
      assert.equal(state.nearMiss.securedValue, state.safebox.value)
      assert.equal(state.result.earned, state.safebox.value)
      assert(state.codex.includes(state.safebox.bigGoldId))
    }
    if (scenario === 'combat_roll') {
      if (!frame) assert(state.player.roll > 0)
      if (frame === 1) assert(state.shotsFired > 0, 'No shot in the combat strip')
      if (frame === 2) assert(state.enemyHits > 0, 'No hit in the combat strip')
    }
    if (scenario === 'loot_open') {
      if (!frame) {
        assert(state.channel?.crateId.endsWith('-gold'), 'Opening strip must start on a golden crate')
        assert.deepEqual(state.weapons, ['blaster'])
        assert.equal(state.player.shield, 0)
        assert.match(await page.locator('#combat-report:visible').innerText(), /护盾破防.*速寻掩体翻滚/)
      } else {
        assert(state.safebox?.bigGoldId, 'No Big Gold landed in the safe box')
        assert(goldWeapons.includes(state.activeWeapon))
        assert.deepEqual(state.weapons, ['blaster', state.activeWeapon])
        assert.equal(state.weaponSwitch?.from, 'blaster')
        assert.equal(state.weaponSwitch.to, state.activeWeapon)
        if (frame === 2) {
          assert(state.weaponSwitch.elapsed > record.frames[1].weaponSwitch.elapsed, 'Switch animation stalled')
          const toast = await page.locator('#loot:visible').innerText()
          assert(toast.includes(state.safebox.name) && toast.includes(weaponNames[state.activeWeapon]),
            'Gold and the new weapon must appear in the same loot popup')
        }
      }
    }
    if (scenario === 'workshop') {
      await checkTracks(page, [...weaponTracks, ...gearTracks])
      // The staged workshop previews the next rank for each of its four tracks.
      const nextRank = {
        blaster: '19.8 · 5.6', shotgun: '13.9×5 · 1.8', volt_smg: '10.0 · 10.6', rail_sniper: '59.8 · 1.7',
      }
      for (const [weapon, stats] of Object.entries(nextRank)) {
        const preview = page.locator('[data-preview="' + weapon + '"]:visible')
        assert.match(await preview.innerText(), weapon === 'volt_smg' ? /单手敏捷/ : /双手稳固/)
        assert.equal(await preview.locator('small').textContent(), '下级 伤害 ' + stats + ' 发/秒')
      }
      assert.equal(state.workshopWeapon, 'rail_sniper')
      assert(state.workshopSwitchProgress > 0 && state.workshopSwitchProgress < 1)
      record.preview = { weapon: state.workshopWeapon, progress: state.workshopSwitchProgress }
    }
    if (scenario === 'mobile_combat') assert.equal(await pad(page, 'weapon').count(), 1)
    bytes = await page.screenshot({ type: 'png', animations: 'disabled' })
    const image = PNG.sync.read(bytes)
    assert.equal(image.width, width)
    assert.equal(image.height, height)
    const { tick, drawCalls, triangles, projectionRow4, loadedModels, audioLoadedCount, shotsFired, enemyHits } = state
    record.frames.push({
      offsetMs: frame * 60, tick, drawCalls, triangles, projectionRow4, loadedModels,
      audioLoadedCount, shotsFired, enemyHits, activeWeapon: state.activeWeapon,
      weaponSwitch: state.weaponSwitch, weaponGrip: state.weaponGrip, sprinting: state.player.sprinting,
      sprintDustCount: state.sprintDustCount, enemiesCount: state.enemiesCount, ...captureMetrics(image),
    })
    if (strip) PNG.bitblt(image, strip, 0, 0, width, height, width * frame, 0)
    if (previous) {
      const fraction = changedPixels(previous, image)
      record.changedFractions.push(fraction)
      assert(fraction > 0.005, filename + ' insufficient frame-to-frame motion: ' + fraction)
    }
    previous = image
  }
  await checkButtons(page, mobile, scenario)
  await writeFile(join(output, filename), strip ? PNG.sync.write(strip) : bytes)
  report.captures.push(record)
  console.log('Captured', filename)
}

async function verifyDesktop(page) {
  const before = await checkRender(page, false, 'title')
  assert.match(await action(page, 'dock').innerText(), /码头工坊/)
  await action(page, 'dock').click()
  await checkRender(page, false, 'workshop')
  await checkTracks(page, [...weaponTracks, ...gearTracks])
  await checkButtons(page, false, 'live_workshop')
  await page.locator('[data-preview="volt_smg"]:visible').click()
  assert.equal((await checkRender(page, false, 'workshop')).workshopWeapon, 'volt_smg')
  let upgraded = before
  for (const track of ['weapon', 'shotgun']) {
    const previous = upgraded
    const button = page.locator('[data-upgrade="' + track + '"]:visible')
    const price = Number((await button.locator('b').textContent()).replaceAll(',', ''))
    assert(price > 0 && price <= previous.gold)
    await button.click()
    upgraded = await checkRender(page, false, 'workshop')
    assert.equal(upgraded.upgrades[track], previous.upgrades[track] + 1)
    assert.equal(upgraded.gold, previous.gold - price)
    assert.equal(upgraded.workshopWeapon, track === 'weapon' ? 'blaster' : track)
  }
  await page.reload({ waitUntil: 'load' })
  await waitForReady(page)
  const restored = await checkRender(page, false, 'title')
  assert.deepEqual(restored.upgrades, upgraded.upgrades)
  assert.equal(restored.gold, upgraded.gold)
  assert.match(await action(page, 'start').innerText(), /出发掠金/)
  await action(page, 'start').click()
  const start = await checkRender(page, false, 'raid')
  assert.equal(start.enemiesCount, 21)
  assert.equal(start.enemies.filter(enemy => enemy.kind === 'elite').length, 6)
  assert.deepEqual(start.weapons, ['blaster'])
  await checkCamera(page, 'topdown')
  report.interactions.workshop = { before: before.gold, afterReload: restored.gold, levels: restored.upgrades }
  report.interactions.start = true
}

async function verifySprint(page) {
  // The live raid uses the normal RAF/input loop here, before any deterministic staging.
  const start = await stateOf(page)
  await page.keyboard.down('w')
  try {
    await page.waitForFunction(() => window.__PAW_DEBUG__.getState().player.sprintHold > 0, undefined,
      { timeout: 5000 })
    const walking = await checkRender(page, false, 'raid')
    assert(!walking.player.sprinting && Math.abs(speed(walking.player) - 4.8) < 1e-6)
    await page.waitForFunction(() => window.__PAW_DEBUG__.getState().player.sprintBlend === 1, undefined,
      { timeout: 15_000 })
    const running = await checkRender(page, false, 'raid')
    assert(running.tick - start.tick > 120 && running.player.sprintHold > 2 && running.player.sprinting)
    assert(Math.abs(speed(running.player) - 6.1) < 1e-6)
    assert(Math.hypot(running.player.x - start.player.x, running.player.z - start.player.z) > 9.6)
    assert(await page.locator('#sprint').isVisible(), 'Missing sprint badge during real W input')
    report.interactions.sprint = {
      held: running.player.sprintHold, walkSpeed: speed(walking.player), runSpeed: speed(running.player),
    }
  } finally {
    await page.keyboard.up('w')
  }
  await page.waitForFunction(() => window.__PAW_DEBUG__.getState().player.sprintHold === 0, undefined,
    { timeout: 5000 })
  assert.equal((await stateOf(page)).player.sprinting, false)
}

async function verifyHighRefresh(page) {
  await stage(page, 'controls')
  await page.keyboard.down('d')
  try {
    // Establish a moving pair of fixed-step poses before sampling a sustained 144 Hz input.
    await step(page, 1 / 60)
    const start = await checkRender(page, false, 'raid')
    const startX = (await cameraOf(page)).heroRenderPos.x
    const samples = []
    report.interactions.interpolation = { startTick: start.tick, startX, hz: 144, samples }
    for (let i = 0; i < 6; i++) {
      await step(page, 1 / 144)
      const { tick } = await checkRender(page, false, 'raid')
      const { x } = (await cameraOf(page)).heroRenderPos
      const previous = samples.at(-1)?.x ?? startX
      samples.push({ tick, x })
      assert(x > previous, '144 Hz render position stalled or jumped backward at frame ' + (i + 1))
    }
    assert.equal(samples.at(-1).tick - start.tick, 2, 'Six 144 Hz frames should span two full 60 Hz ticks')
  } finally {
    await page.keyboard.up('d')
  }
}

const angleDelta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a))
const bearing = ({ position, target }) => Math.atan2(target.x - position.x, position.z - target.z)
const aimAlignment = (facing, yaw) => Math.sin(facing) * Math.sin(yaw) - Math.cos(facing) * Math.cos(yaw)

function faceCosine({ position, heroRenderPos }, facing) {
  const dx = position.x - heroRenderPos.x
  const dz = position.z - heroRenderPos.z
  return (dx * Math.sin(facing) + dz * Math.cos(facing)) / Math.max(1e-5, Math.hypot(dx, dz))
}

async function verifyFrontFire(page, idleFacing) {
  const front = await checkCamera(page, 'tps')
  const before = await checkRender(page, false, 'raid')
  assert(front.frontFaceCosine > 0.85 && Math.abs(angleDelta(idleFacing, before.player.facing)) < 1e-6,
    'Idle hero turned with the camera')
  const { width, height } = page.viewportSize()
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.down()
  try {
    await step(page, 1 / 60)
    const after = await checkRender(page, false, 'raid')
    const facing = after.player.facing
    const alignment = aimAlignment(facing, front.yaw)
    assert.equal(after.shotsFired, before.shotsFired + 1)
    assert(Math.abs(after.player.combatAimLock - 0.45) < 1e-6)
    assert((await cameraOf(page)).frontFaceCosine < -0.85, 'Rendered hero did not turn on the first shot')
    assert(alignment > 0.9 && Math.abs(angleDelta(idleFacing, facing)) > Math.PI / 2,
      'First shot did not turn the hero toward the reticle')
    report.interactions.frontFire = { frontFaceCosine: front.frontFaceCosine, idleFacing, facing, alignment }
  } finally {
    await page.mouse.up()
  }
}

async function verifySameFrameTurnAndFire(page) {
  await stage(page, 'vault_zone')
  await page.evaluate(() => window.__PAW_DEBUG__.setCameraView('tps', 20 * Math.PI / 180, 6 * Math.PI / 180))
  await step(page, 0.3)
  const initial = await checkCamera(page, 'tps')
  const before = await checkRender(page, false, 'raid')
  await page.mouse.move(640, 360)
  await page.mouse.down({ button: 'right' })
  try {
    // Submit both intents before the next tick so the shot cannot use the previous camera ray.
    await page.mouse.move(456, 360, { steps: 4 })
    await page.mouse.down({ button: 'left' })
    try {
      await step(page, 1 / 60)
    } finally {
      await page.mouse.up({ button: 'left' })
    }
  } finally {
    await page.mouse.up({ button: 'right' })
  }
  const current = await checkCamera(page, 'tps')
  const after = await checkRender(page, false, 'raid')
  const turn = angleDelta(bearing(initial), bearing(current))
  assert(Math.abs(turn + 40 * Math.PI / 180) < 0.05, 'TPS right drag missed its 40-degree arc')
  assert.equal(after.tick, before.tick + 1)
  assert.equal(after.shotsFired, before.shotsFired + 1)
  const alignment = aimAlignment(after.player.facing, bearing(current))
  assert(alignment > 0.94, 'First shot followed the pre-drag camera ray')
  assert(current.frontFaceCosine < -0.94 &&
    Math.abs(current.frontFaceCosine - faceCosine(current, after.player.facing)) < 1e-5,
    'Rendered hero lagged behind the new firing direction')
  report.interactions.sameFrameTurnAndFire = { turn, alignment, frontFaceCosine: current.frontFaceCosine }
}

async function verifyCameras(page) {
  await stage(page, 'controls')
  await checkCamera(page, 'topdown')
  await action(page, 'camera').click()
  await step(page, 0.13)
  await checkRender(page, false, 'raid')
  const midpoint = await cameraOf(page)
  assert(midpoint.fov > 40 && midpoint.fov < 52, 'Missing smooth topdown to TPS transition')
  await step(page, 0.16)
  await checkCamera(page, 'tps')

  await stage(page, 'controls')
  const idleFacing = (await stateOf(page)).player.facing
  await page.keyboard.press('v')
  await step(page, 0.3)
  let previous = await checkCamera(page, 'tps')
  const rotation = { yaw: 0, bearing: 0, bestCosine: -1, bestFrame: 0 }
  const frames = 30
  // Accumulate short signed arcs so wrapping at ±π cannot fake or hide a full turn.
  await page.keyboard.down('r')
  try {
    for (let frame = 1; frame <= frames; frame++) {
      await step(page, 0.12)
      const current = await cameraOf(page)
      const { player } = await stateOf(page)
      assert(Math.abs(angleDelta(idleFacing, player.facing)) < 1e-6, 'TPS orbit changed the idle facing')
      const cosine = faceCosine(current, idleFacing)
      assert(Math.abs(current.frontFaceCosine - cosine) < 1e-5, 'Reported front angle differs from the eye position')
      if (cosine > rotation.bestCosine) {
        rotation.bestCosine = cosine
        rotation.bestFrame = frame
      }
      rotation.yaw += angleDelta(previous.yaw, current.yaw)
      rotation.bearing += angleDelta(bearing(previous), bearing(current))
      previous = current
    }
  } finally {
    await page.keyboard.up('r')
  }
  await checkRender(page, false, 'raid')
  assert(rotation.yaw >= 2 * Math.PI && rotation.bearing >= 2 * Math.PI,
    'R failed to orbit through 360 degrees: ' + JSON.stringify(rotation))
  assert(rotation.bestCosine > 0.85, 'A full orbit never revealed the hero’s face')
  // Reverse the last part of the arc with Q, then fire while facing the hero.
  await page.keyboard.down('q')
  try {
    for (let frame = frames; frame > rotation.bestFrame; frame--) await step(page, 0.12)
  } finally {
    await page.keyboard.up('q')
  }
  await verifyFrontFire(page, idleFacing)
  await page.keyboard.press('v')
  await step(page, 0.3)
  await page.waitForFunction(() => !document.pointerLockElement, undefined, { timeout: 3000 })
  const topdown = await checkCamera(page, 'topdown')
  const shotsBeforeDrag = (await stateOf(page)).shotsFired
  await page.mouse.move(580, 360)
  await page.mouse.down({ button: 'right' })
  await page.mouse.down({ button: 'left' })
  try {
    await page.mouse.move(710, 360, { steps: 5 })
    await step(page, 0.1)
  } finally {
    await page.mouse.up({ button: 'left' })
    await page.mouse.up({ button: 'right' })
  }
  const dragged = await checkCamera(page, 'topdown')
  const dragAngle = angleDelta(bearing(topdown), bearing(dragged))
  assert(Math.abs(dragAngle) > 0.05, 'Right drag did not orbit the tactical view')
  const dragShots = (await checkRender(page, false, 'raid')).shotsFired - shotsBeforeDrag
  assert(dragShots > 0, 'Left click did not fire during a right drag')

  // The unobstructed arm here extends through the west face of the orange vault container.
  await stage(page, 'vault_zone')
  await page.evaluate(() => window.__PAW_DEBUG__.setCameraView('tps', -1.35, 0))
  await step(page, 0.3)
  const clipped = await checkCamera(page, 'tps')
  await checkRender(page, false, 'raid')
  assert(clipped.armClipped && clipped.armLength > 0 && clipped.armLength < 4.5, 'Spring arm failed to retract')
  assert(clipped.position.x < 1.4 && clipped.position.z >= 3.4 && clipped.position.z <= 5.8,
    'TPS eye penetrated or missed the expected container face')
  const clearance = clipped.armLength * (1.4 - clipped.position.x) / (clipped.position.x - clipped.heroRenderPos.x)
  assert(clearance >= 0.38 - 1e-5, 'Spring arm left insufficient clearance: ' + clearance)
  report.interactions.camera = { midpointFov: midpoint.fov, rotation, dragAngle, dragShots, clipped, clearance }
}

async function verifyWeaponInputs(page) {
  const inputs = {
    digit: () => page.keyboard.press('1'),
    next: () => page.keyboard.press('f'),
    tab: () => page.keyboard.press('Tab'),
    hotbar: () => page.locator('[data-weapon="blaster"]:visible').click(),
    wheel: async () => {
      await page.mouse.move(640, 360)
      await page.evaluate(() => {
        window.addEventListener('wheel', () => { window.wheelReceived = true }, { once: true })
      })
      await page.mouse.wheel(0, 120)
      await page.waitForFunction(() => window.wheelReceived, undefined, { timeout: 3000 })
    },
  }
  const switched = {}
  for (const [name, activate] of Object.entries(inputs)) {
    await stage(page, 'vault_zone')
    const before = await stateOf(page)
    await activate()
    await step(page, 1 / 60)
    const after = await checkRender(page, false, 'raid')
    assert.notEqual(after.activeWeapon, before.activeWeapon, name + ' failed to switch weapons')
    assert.equal(after.weaponSwitch?.from, before.activeWeapon)
    assert.equal(after.weaponSwitch.to, after.activeWeapon)
    if (name === 'digit' || name === 'hotbar') assert.equal(after.activeWeapon, 'blaster')
    const selected = page.locator('[data-weapon][aria-pressed="true"]:visible')
    assert.equal(await selected.getAttribute('data-weapon'), after.activeWeapon)
    switched[name] = after.activeWeapon
  }
  report.interactions.weaponInputs = switched
}

async function verifyWeaponGrips(page) {
  const grips = {}
  for (const [index, weapon] of ['blaster', ...goldWeapons].entries()) {
    await stage(page, 'controls')
    let switching
    if (index > 0) {
      await page.keyboard.press(String(index + 1))
      await step(page, 1 / 60)
      const { weaponSwitch } = await stateOf(page)
      assert.equal(weaponSwitch?.to, weapon)
      await step(page, weaponSwitch.duration / 2)
      const mid = await checkRender(page, false, 'raid')
      assert(mid.weaponSwitch?.elapsed > 0 && mid.weaponSwitch.elapsed < weaponSwitch.duration)
      switching = mid.weaponGrip
      await step(page, weaponSwitch.duration / 2 + 1 / 60)
    }
    const ready = await checkRender(page, false, 'raid')
    assert.equal(ready.activeWeapon, weapon)
    assert.equal(ready.weaponSwitch, null)
    await page.mouse.click(640, 360)
    await step(page, 1 / 60)
    const fired = await checkRender(page, false, 'raid')
    assert.equal(fired.shotsFired, ready.shotsFired + 1, weapon + ' did not fire')
    grips[weapon] = { switching, ready: ready.weaponGrip, recoil: fired.weaponGrip }
  }
  report.interactions.weaponGrips = grips
}

async function chooseChip(page) {
  const chips = page.locator('[data-chip]:visible')
  const ids = await chips.evaluateAll(cards => cards.map(card => card.dataset.chip))
  assert.equal(ids.length, 3)
  assert.equal(new Set(ids).size, 3)
  await chips.first().click()
  const result = await checkRender(page, false, 'raid')
  assert(result.chips.includes(ids[0]))
  report.interactions.chip = ids[0]
}

async function retry(page) {
  await page.evaluate(() => {
    window.addEventListener('click', () => {
      const started = performance.now()
      function observe() {
        if (window.__PAW_DEBUG__.getState().phase === 'raid') window.retryMs = performance.now() - started
        else requestAnimationFrame(observe)
      }
      requestAnimationFrame(observe)
    }, { once: true, capture: true })
  })
  await action(page, 'retry').click()
  await page.waitForFunction(() => Number.isFinite(window.retryMs), undefined, { timeout: 3000 })
  const elapsed = await page.evaluate(() => window.retryMs)
  assert(elapsed < 500, 'Retry took ' + elapsed + 'ms')
  await checkRender(page, false, 'raid')
  report.interactions.retryMs = elapsed
}

async function verifyMobile(page) {
  const names = ['joystick', 'interact', 'fire', 'roll', 'weapon']
  for (const name of names) assert.equal(await pad(page, name).count(), 1)
  const equipped = await stateOf(page)
  assert(equipped.weapons.length > 1)
  await pad(page, 'weapon').tap()
  await step(page, 1 / 60)
  const switched = await checkRender(page, true, 'raid')
  assert.notEqual(switched.activeWeapon, equipped.activeWeapon, 'Mobile weapon button had no effect')
  assert.equal(switched.weaponSwitch?.from, equipped.activeWeapon)
  assert.equal(switched.weaponSwitch.to, switched.activeWeapon)
  report.interactions.mobileWeapon = { from: equipped.activeWeapon, to: switched.activeWeapon }
  const mute = action(page, 'mute')
  const initialMute = await mute.getAttribute('aria-pressed')
  await mute.tap()
  await step(page, 1 / 60)
  assert.notEqual(await mute.getAttribute('aria-pressed'), initialMute)
  await mute.tap()
  await step(page, 1 / 60)
  assert.equal(await mute.getAttribute('aria-pressed'), initialMute)
  report.interactions.mute = true
  const session = await page.context().newCDPSession(page)
  await action(page, 'camera').tap()
  await step(page, 0.3)
  const shoulder = await checkCamera(page, 'tps')
  await checkButtons(page, true, 'mobile_tps')
  const lookStart = { x: 520, y: 175, id: 1 }
  const lookEnd = { x: 650, y: 160, id: 1 }
  assert(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-camera-look]'), lookStart),
    'Mobile look surface is covered')
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [lookStart] })
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [lookEnd] })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())))
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await step(page, 0.1)
  const turned = await checkCamera(page, 'tps')
  const swipeAngle = angleDelta(shoulder.yaw, turned.yaw)
  assert(swipeAngle > 0.05 && angleDelta(bearing(shoulder), bearing(turned)) > 0.05,
    'Right-side swipe did not turn the TPS camera')
  await checkRender(page, true, 'raid')
  await action(page, 'camera').tap()
  await step(page, 0.3)
  await checkCamera(page, 'topdown')
  report.interactions.mobileCamera = { swipeAngle, tpsFov: shoulder.fov }

  await stage(page, 'controls')
  const before = await stateOf(page)
  const rect = await pad(page, 'joystick').boundingBox()
  const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, id: 1 }
  const right = { ...center, x: center.x + rect.width * 0.36 }
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center] })
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [right] })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())))
  await step(page, 0.1)
  const moved = await checkRender(page, true, 'raid')
  assert(moved.player.x > before.player.x, 'Touch joystick did not move the player')
  report.interactions.joystick = moved.player.x - before.player.x
  const forward = { ...center, y: center.y - rect.height * 0.36 }
  await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [forward] })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())))
  await step(page, 119 / 60)
  const walking = await checkRender(page, true, 'raid')
  assert(!walking.player.sprinting && Math.abs(speed(walking.player) - 4.8) < 1e-6)
  await step(page, 15 / 60)
  const running = await checkRender(page, true, 'raid')
  assert(running.player.sprinting && Math.abs(speed(running.player) - 6.1) < 1e-6)
  report.interactions.mobileSprint = { hold: running.player.sprintHold, speed: speed(running.player) }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await session.detach()
  await step(page, 1 / 60)
  assert.equal((await stateOf(page)).player.sprintHold, 0)

  for (const name of ['interact', 'fire', 'roll']) {
    await stage(page, 'controls')
    const initial = await stateOf(page)
    await pad(page, name).tap()
    await step(page, 1 / 60)
    const current = await checkRender(page, true, 'raid')
    if (name === 'interact') assert(!initial.channel && current.channel, 'No crate channel after tap')
    if (name === 'fire') assert(current.player.fireCooldown > initial.player.fireCooldown, 'No shot after tap')
    if (name === 'roll') assert(current.player.roll > initial.player.roll, 'No dodge after tap')
    report.interactions[name] = true
  }
  for (const name of ['title', 'workshop', 'chip_select', 'victory', 'defeat']) {
    await stage(page, name)
    await checkRender(page, true, name)
    await checkButtons(page, true, name)
    if (name === 'workshop') {
      await checkTracks(page, weaponTracks)
      const weapons = page.locator('[data-workshop-tab="weapons"]:visible')
      const gear = page.locator('[data-workshop-tab="gear"]:visible')
      assert.equal(await weapons.getAttribute('aria-pressed'), 'true')
      const upgrade = page.locator('[data-upgrade="weapon"]:visible')
      const initial = await stateOf(page)
      await upgrade.tap()
      const upgraded = await checkRender(page, true, name)
      assert.equal(upgraded.upgrades.weapon, initial.upgrades.weapon + 1)
      await gear.tap()
      assert.equal(await gear.getAttribute('aria-pressed'), 'true')
      await checkTracks(page, gearTracks)
      await checkButtons(page, true, 'workshop_gear')
      await weapons.tap()
      assert.equal(await weapons.getAttribute('aria-pressed'), 'true')
      await checkTracks(page, weaponTracks)
      await checkButtons(page, true, 'workshop_weapons')
      report.interactions.mobileWorkshop = { upgraded: upgraded.upgrades.weapon, tabs: ['weapons', 'gear'] }
    }
  }
  for (const name of ['outer_pier', 'loot_open', 'combat_roll', 'vault_zone', 'boss_crab', 'extract_climax']) {
    await stage(page, name)
    const staged = await checkRender(page, true, 'raid')
    if (name === 'extract_climax') {
      assert(staged.extraction?.active && staged.enemiesCount >= 21)
      report.interactions.mobileExtraction = { enemies: staged.enemiesCount, drawCalls: staged.drawCalls }
    }
    await step(page, 0.12)
    await checkRender(page, true, 'raid')
    await checkButtons(page, true, name)
  }
}

async function capture(browser, url) {
  const desktop = await openPage(browser, url, false)
  await verifyDesktop(desktop)
  await verifySprint(desktop)
  await verifyHighRefresh(desktop)
  await verifyCameras(desktop)
  await verifySameFrameTurnAndFire(desktop)
  await verifyWeaponInputs(desktop)
  await verifyWeaponGrips(desktop)
  for (const scene of scenes.slice(0, -1)) {
    await captureScene(desktop, scene, false)
    if (scene[0] === 'chip_select') await chooseChip(desktop)
    if (scene[0] === 'defeat') await retry(desktop)
  }
  await desktop.close()
  const mobile = await openPage(browser, url, true)
  await captureScene(mobile, scenes.at(-1), true)
  await verifyMobile(mobile)
  assert(report.mobileCrowdPeak > 0, 'No crowded raid frames sampled on mobile')
  report.mobileCrowdTargetMet = report.mobileCrowdPeak <= report.mobileCrowdTarget
  await mobile.close()
  assert.deepEqual(report.errors, [])
  assert.equal(report.captures.length, 12)
}

await mkdir(output, { recursive: true })
try {
  await withBrowser(capture)
  report.passed = true
  console.log('Capture passed', { screenshots: report.captures.length, peakDrawCalls: report.peakDrawCalls })
} catch (error) {
  report.failure = error.message
  throw error
} finally {
  report.finishedAt = new Date().toISOString()
  await writeFile(join(output, 'capture-report.json'), JSON.stringify(report, null, 2) + '\n')
}
