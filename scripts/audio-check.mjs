// Opens check/ in headless browsers, all at once, and reports their results. Exits 0 when all pass, 1 when not, 2 when a browser
// is missing. Give the names of browsers to use only those.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { findBrowser, findFirefox } from './find-browser.mjs'

const TIMEOUT_MS = 60_000
const repo = fileURLToPath(new URL('..', import.meta.url))

const BROWSERS = {
  chromium: {
    find: findBrowser,
    missing: 'No Chromium found. Set CHROME_PATH to a Chrome or Chromium program.',
    args: (profile, url) => ['--headless=new', '--no-sandbox', '--no-first-run', '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${profile}`, url],
  },
  firefox: {
    find: findFirefox,
    missing: 'No Firefox found. Set FIREFOX_PATH to a Firefox program.',
    prefs: { 'media.autoplay.default': 0, 'browser.shell.checkDefaultBrowser': false, 'datareporting.policy.dataSubmissionEnabled': false, 'app.update.enabled': false },
    args: (profile, url) => ['--headless', '--no-remote', '--profile', profile, url],
  },
}

const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(BROWSERS)
const unknown = names.find((name) => !Object.hasOwn(BROWSERS, name))
if (unknown) {
  console.error(`"${unknown}" is not one of ${Object.keys(BROWSERS).join(', ')}.`)
  process.exit(2)
}
const paths = new Map(names.map((name) => [name, BROWSERS[name].find()]))
const missing = names.filter((name) => !paths.get(name))
for (const name of missing) console.error(BROWSERS[name].missing)
if (missing.length > 0) process.exit(2)

/** What waits for the results of each browser. */
const waiting = new Map()
const collector = {
  name: 'audio-check',
  configureServer(server) {
    server.middlewares.use('/__audio-check', async (request, response) => {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      response.end()
      const { resolve, reject } = waiting.get(new URL(request.url, 'http://localhost').searchParams.get('browser')) ?? {}
      try {
        resolve?.(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject?.(error)
      }
    })
  },
}

/** Returns whether every check passed. */
async function runIn(name, port) {
  const { args, prefs } = BROWSERS[name]
  const profile = mkdtempSync(join(repo, '.cache/browser-'))
  let browser
  let timer
  try {
    if (prefs) writeFileSync(join(profile, 'user.js'), Object.entries(prefs).map(([key, value]) => `user_pref(${JSON.stringify(key)}, ${JSON.stringify(value)});\n`).join(''))
    const results = await new Promise((resolve, reject) => {
      waiting.set(name, { resolve, reject })
      browser = spawn(paths.get(name), args(profile, `http://127.0.0.1:${port}/?browser=${name}`), { stdio: 'ignore' })
      browser.once('error', reject)
      browser.once('exit', () => reject(new Error('The browser closed before the page reported.')))
      timer = setTimeout(() => reject(new Error(`No results after ${TIMEOUT_MS / 1000} s.`)), TIMEOUT_MS)
    })
    console.log([name, ...results.map((one) => `${one.ok === null ? 'skip' : one.ok ? 'ok  ' : 'FAIL'}  ${one.name}: ${one.detail}`), ''].join('\n'))
    // One that can't be done in this browser is null.
    return results.some(({ ok }) => ok) && results.every(({ ok }) => ok !== false)
  } catch (error) {
    console.error(name, error)
    return false
  } finally {
    clearTimeout(timer)
    if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
      const closed = new Promise((resolve) => browser.once('exit', resolve))
      browser.kill('SIGKILL')
      await closed
    }
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
}

mkdirSync(join(repo, '.cache'), { recursive: true })
let server
let passed = false
try {
  server = await createServer({
    configFile: false,
    root: join(repo, 'check'),
    cacheDir: join(repo, '.cache/audio-check-vite'),
    logLevel: 'warn',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { allow: [repo] } },
    plugins: [collector],
  })
  await server.listen()
  const { port } = server.httpServer.address()
  passed = (await Promise.all(names.map((name) => runIn(name, port)))).every(Boolean)
} catch (error) {
  console.error(error)
} finally {
  await server?.close()
}
process.exit(passed ? 0 : 1)
