// Opens check/ in a headless browser and reports its results. Exits 0 when all pass, 1 when not, 2 without a browser.
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'
import { findBrowser } from './find-browser.mjs'

const TIMEOUT_MS = 60_000
const repo = fileURLToPath(new URL('..', import.meta.url))

const browserPath = findBrowser()
if (!browserPath) {
  console.error('No Chromium found. Set CHROME_PATH to a Chrome or Chromium program.')
  process.exit(2)
}

let deliver
const posted = new Promise((resolve, reject) => {
  deliver = { resolve, reject }
})
const collector = {
  name: 'audio-check',
  configureServer(server) {
    server.middlewares.use('/__audio-check', async (request, response) => {
      const chunks = []
      for await (const chunk of request) chunks.push(chunk)
      response.end()
      try {
        deliver.resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        deliver.reject(error)
      }
    })
  },
}

mkdirSync(join(repo, '.cache'), { recursive: true })
const profile = mkdtempSync(join(repo, '.cache/browser-'))
let server
let browser
let timer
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
  browser = spawn(
    browserPath,
    ['--headless=new', '--no-sandbox', '--no-first-run', '--autoplay-policy=no-user-gesture-required', `--user-data-dir=${profile}`, `http://127.0.0.1:${port}/`],
    { stdio: 'ignore' },
  )
  browser.once('error', deliver.reject)
  browser.once('exit', () => deliver.reject(new Error('The browser closed before the page reported.')))
  timer = setTimeout(() => deliver.reject(new Error(`No results after ${TIMEOUT_MS / 1000} s.`)), TIMEOUT_MS)
  const results = await posted
  for (const { name, ok, detail } of results) console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}: ${detail}`)
  passed = results.length > 0 && results.every(({ ok }) => ok)
} catch (error) {
  console.error(error)
} finally {
  clearTimeout(timer)
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    const closed = new Promise((resolve) => browser.once('exit', resolve))
    browser.kill('SIGKILL')
    await closed
  }
  await server?.close()
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
}
process.exit(passed ? 0 : 1)
