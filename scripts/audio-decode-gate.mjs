import assert from 'node:assert/strict'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const mime = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
}

async function serveDist() {
  const folder = fileURLToPath(new URL('../dist', import.meta.url))
  assert((await lstat(folder)).isDirectory(), 'Run npm run build first')
  const dist = await realpath(folder)
  const server = createServer(async (request, response) => {
    if (!['GET', 'HEAD'].includes(request.method)) return response.writeHead(405).end()
    try {
      const path = decodeURIComponent(new URL(request.url, 'http://127.0.0.1/').pathname)
      const name = path === '/' ? 'index.html' : path.slice(1)
      if (!/^[\w./-]+$/.test(name) || name.split('/').includes('..')) return response.writeHead(403).end()
      const file = await realpath(join(dist, name))
      if (!file.startsWith(dist + sep)) return response.writeHead(403).end()
      const bytes = await readFile(file)
      response.writeHead(200, {
        'Content-Type': mime[extname(file)] ?? 'application/octet-stream',
        'Content-Length': bytes.length,
        'Cache-Control': 'no-store',
      })
      response.end(request.method === 'HEAD' ? undefined : bytes)
    } catch (error) {
      const status = error instanceof URIError ? 400 : ['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error.code) ? 404 : 500
      response.writeHead(status).end()
    }
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return { server, url: 'http://127.0.0.1:' + server.address().port + '/' }
}

// Both host gates use the same build, browser flags and error policy.
export async function withBrowser(run, liveUrl) {
  const { chromium } = await import('playwright')
  const local = liveUrl ? null : await serveDist()
  let browser
  try {
    const bundled = chromium.executablePath()
    const fallbackChrome = !existsSync(bundled)
    browser = await chromium.launch({
      headless: true,
      ...(fallbackChrome ? { channel: 'chrome' } : {}),
      args: ['--use-gl=angle', '--use-angle=d3d11', '--enable-webgl', '--ignore-gpu-blocklist'],
    })
    return await run(browser, liveUrl ?? local.url)
  } finally {
    try {
      await browser?.close()
    } finally {
      if (local) {
        const closed = once(local.server, 'close')
        local.server.close()
        await closed
      }
    }
  }
}

export function watchErrors(page, errors) {
  page.on('pageerror', error => errors.push('pageerror: ' + error.message))
  page.on('console', message => {
    if (message.type() === 'error') errors.push('console: ' + message.text())
  })
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + new URL(response.url()).pathname)
  })
  page.on('requestfailed', request => {
    errors.push(request.failure()?.errorText + ' ' + new URL(request.url()).pathname)
  })
}

export async function waitForReady(page) {
  await page.waitForFunction(() => {
    const state = window.__PAW_DEBUG__?.getState()
    return state?.ready && state.audioLoadedCount === 23
  }, undefined, { timeout: 60_000 })
}

async function audioGate(browser, url) {
  const errors = []
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  watchErrors(page, errors)
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 60_000 })
    await page.mouse.click(3, 3)
    const decoded = await page.evaluate(async () => {
      const response = await fetch('./assets/audio/manifest.json')
      if (!response.ok) throw new Error('Missing audio manifest')
      const { bgm, sfx } = await response.json()
      const tracks = [bgm, ...sfx]
      if (tracks.length !== 23 || new Set(tracks.map(track => track.id)).size !== 23) {
        throw new Error('Expected 23 unique audio tracks')
      }
      const context = new AudioContext()
      try {
        return await Promise.all(tracks.map(async ({ id, file }) => {
          if (!/^[a-z0-9_]+$/.test(id) || file !== 'assets/audio/' + id + '.mp3') {
            throw new Error('Invalid audio manifest entry')
          }
          const asset = await fetch('./' + file)
          if (!asset.ok) throw new Error('Missing ' + id)
          const buffer = await context.decodeAudioData(await asset.arrayBuffer())
          let peak = 0
          for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
            const samples = buffer.getChannelData(channel)
            for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
          }
          return { id, duration: buffer.duration, peak }
        }))
      } finally {
        await context.close()
      }
    })
    for (const { id, duration, peak } of decoded) {
      assert(Number.isFinite(duration) && duration > 0, id + ' has no duration')
      assert(Number.isFinite(peak) && peak > 0.00001, id + ' has no audible samples')
    }
    await waitForReady(page)
    assert.deepEqual(errors, [])
    console.table(decoded)
    console.log('Audio gate passed', { decoded: decoded.length, applicationCache: 23, errors: errors.length })
  } catch (error) {
    if (errors.length) console.error(errors)
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  assert(!args.length || (args.length === 2 && args[0] === '--url' && /^https?:\/\//i.test(args[1])),
    'Usage: node scripts/audio-decode-gate.mjs [--url <live-url>]')
  await withBrowser(audioGate, args[1])
}
