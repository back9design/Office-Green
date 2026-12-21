import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const BASE = process.env.PREVIEW_URL ?? 'http://127.0.0.1:4173'
const ARTIFACTS = process.env.ARTIFACT_DIR ?? '/opt/cursor/artifacts'
mkdirSync(ARTIFACTS, { recursive: true })

function chromePath() {
  return process.env.CHROME_PATH ?? 'google-chrome'
}

async function waitFor(url, timeoutMs = 15000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // retry
    }
    await delay(150)
  }
  throw new Error(`Timed out waiting for ${url}`)
}

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    this.events = []
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data))
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(msg.error.message))
        else resolve(msg.result)
      } else if (msg.method) {
        this.events.push(msg)
      }
    })
  }

  send(method, params = {}) {
    const id = ++this.id
    this.ws.send(JSON.stringify({ id, method, params }))
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
    })
  }
}

async function withPage(viewport, fn) {
  const port = 9222 + Math.floor(Math.random() * 200)
  const chrome = spawn(
    chromePath(),
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      `--remote-debugging-port=${port}`,
      `--window-size=${viewport.width},${viewport.height}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  )
  try {
    await waitFor(`http://127.0.0.1:${port}/json/version`)
    const created = await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(BASE)}`, {
      method: 'PUT',
    })
    const target = await created.json()
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve)
      ws.addEventListener('error', reject)
    })
    const cdp = new Cdp(ws)
    await cdp.send('Runtime.enable')
    await cdp.send('Page.enable')
    await cdp.send('Log.enable')
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: viewport.width,
      height: viewport.height,
      deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
      mobile: Boolean(viewport.mobile),
    })
    await cdp.send('Page.navigate', { url: BASE })
    await delay(800)
    const result = await fn(cdp)
    ws.close()
    return result
  } finally {
    chrome.kill('SIGKILL')
  }
}

async function evaluate(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  if (result.exceptionDetails) {
    throw new Error(result.exceptionDetails.text || 'evaluate failed')
  }
  return result.result.value
}

function consoleErrors(cdp) {
  return cdp.events
    .filter((event) => {
      if (event.method === 'Runtime.exceptionThrown') return true
      if (event.method === 'Runtime.consoleAPICalled' && event.params.type === 'error') return true
      if (event.method === 'Log.entryAdded' && event.params.entry.level === 'error') return true
      return false
    })
    .map((event) => JSON.stringify(event.params))
}

async function screenshot(cdp, name) {
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  const path = `${ARTIFACTS}/${name}`
  writeFileSync(path, Buffer.from(shot.data, 'base64'))
  return path
}

async function verifyViewport(label, viewport) {
  return withPage(viewport, async (cdp) => {
    await evaluate(
      cdp,
      `document.fonts ? document.fonts.ready.then(() => true) : true`,
    )
    const text = await evaluate(cdp, 'document.body.innerText')
    const required = [
      'Office Green: Putting Sim',
      'Sim Mode',
      'Camera Mode',
      '2D Top-Down',
      '3D Behind-the-Ball',
      'Custom',
      'Reset',
      'Auto reset 3s',
    ]
    for (const item of required) {
      if (!text.includes(item)) throw new Error(`${label}: missing label "${item}"`)
    }

    await evaluate(
      cdp,
      `[...document.querySelectorAll('button')].find((b) => b.textContent === 'Custom')?.click()`,
    )
    await delay(150)
    const slider = await evaluate(
      cdp,
      `(() => {
        const input = document.querySelector('input[type=range][min="1"][max="30"]')
        return input ? { min: input.min, max: input.max, value: input.value } : null
      })()`,
    )
    if (!slider || slider.min !== '1' || slider.max !== '30') {
      throw new Error(`${label}: Custom 1-30 ft slider missing`)
    }

    await evaluate(
      cdp,
      `[...document.querySelectorAll('button')].find((b) => b.textContent === '2D Top-Down')?.click()`,
    )
    await delay(200)
    await evaluate(
      cdp,
      `[...document.querySelectorAll('button')].find((b) => b.textContent === 'Putt')?.click()`,
    )
    await delay(400)
    const afterPutt = await evaluate(cdp, 'document.querySelector("[data-testid=status]")?.textContent ?? ""')
    if (!/Launch /.test(afterPutt)) {
      throw new Error(`${label}: sim putt did not launch, status="${afterPutt}"`)
    }

    await evaluate(
      cdp,
      `[...document.querySelectorAll('button')].find((b) => b.textContent === 'Reset')?.click()`,
    )
    await delay(150)
    await evaluate(
      cdp,
      `[...document.querySelectorAll('button')].find((b) => b.textContent === 'Camera Mode')?.click()`,
    )
    await delay(200)
    const cameraText = await evaluate(cdp, 'document.body.innerText')
    if (!cameraText.includes('Start Camera')) {
      throw new Error(`${label}: Camera Mode missing Start Camera`)
    }
    await evaluate(
      cdp,
      `[...document.querySelectorAll('button')].find((b) => b.textContent === 'Reset')?.click()`,
    )
    await delay(150)
    const resetStatus = await evaluate(
      cdp,
      'document.querySelector("[data-testid=status]")?.textContent ?? ""',
    )

    const errors = consoleErrors(cdp)
    if (errors.length) {
      throw new Error(`${label}: console errors: ${errors.join(' | ')}`)
    }
    const shot = await screenshot(cdp, `${label}_office_green.png`)
    return { label, slider, afterPutt, resetStatus, shot, errors }
  })
}

await waitFor(BASE)
const desktop = await verifyViewport('desktop', { width: 1280, height: 800 })
const mobile = await verifyViewport('mobile', {
  width: 390,
  height: 844,
  deviceScaleFactor: 2,
  mobile: true,
})
console.log(JSON.stringify({ desktop, mobile, consoleErrors: 0 }, null, 2))
