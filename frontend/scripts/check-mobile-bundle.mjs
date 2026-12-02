#!/usr/bin/env node
/* Run after `npm run build:mobile`'s `cap sync`: is what went into the native shells the phone
 * build, whole?
 *
 * A web `vite build` that runs into the same dist/ between the mobile build and `cap sync` (two
 * builds in one worktree) leaves the web index.html beside the mobile chunks, and the APK then
 * opens the web app: no Android-only settings, a service worker, the passkey login screen. Each
 * copy is checked for
 *   - the flavour tag the mobile build writes into index.html (vite.config.js, `opengym-flavor`),
 *   - every script and stylesheet index.html loads, present beside it,
 *   - a stamped service worker (no `__BUILD__` left in sw.js),
 *   - Android's listed Capacitor plugins are linked by Gradle,
 *   - every exercise still and animation the bundle asks for, by name (check-app-media.mjs, #962).
 *
 * Usage: node scripts/check-mobile-bundle.mjs [frontend dir]   — exit code 1 on any problem. */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checkAppMedia, loadCatalogue } from './check-app-media.mjs'

const COPIES = [
  'dist',
  'android/app/src/main/assets/public',
  'ios/App/App/public',
]

export function checkCopy(dir) {
  const problems = []
  const html = join(dir, 'index.html')
  if (!existsSync(html)) return [`${dir}: no index.html`]
  const text = readFileSync(html, 'utf8')
  if (!/<meta\s+name="opengym-flavor"\s+content="mobile"/.test(text))
    problems.push(`${dir}/index.html is not the mobile build (no opengym-flavor meta) — another build ran into dist/?`)
  for (const [, ref] of text.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+\.(?:js|css))"/g))
    if (!existsSync(join(dir, ref))) problems.push(`${dir}/index.html loads ${ref}, which is missing`)
  const sw = join(dir, 'sw.js')
  if (existsSync(sw) && readFileSync(sw, 'utf8').includes('__BUILD__'))
    problems.push(`${dir}/sw.js is not stamped (__BUILD__ left in it)`)
  return problems
}

export function checkMobileBundle(root) {
  const copies = COPIES.map(rel => join(root, rel)).filter((dir, i) => i === 0 || existsSync(dir))
  return [...copies.flatMap(checkCopy), ...checkAndroidPlugins(root)]
}

function checkAndroidPlugins(root) {
  const app = join(root, 'android', 'app')
  const assets = join(app, 'src', 'main', 'assets')
  const gradle = join(app, 'capacitor.build.gradle')
  if (!existsSync(join(assets, 'public')) || !existsSync(gradle)) return []
  const manifest = join(assets, 'capacitor.plugins.json')
  if (!existsSync(manifest)) return [`${manifest}: missing plugin list. Run cap sync android.`]

  // cap copy updates the plugin list without changing Gradle. A missing class in that list
  // makes Capacitor abort registration of all plugins loaded from it.
  const linked = new Set(Array.from(readFileSync(gradle, 'utf8').matchAll(/\bimplementation\s+project\(':([^']+)'\)/g), m => m[1]))
  const plugins = new Set(JSON.parse(readFileSync(manifest, 'utf8')).map(plugin => plugin.pkg))
  return [...plugins].flatMap(pkg => {
    const module = pkg.replace(/^@/, '').replaceAll('/', '-')
    return linked.has(module) ? [] : [`${gradle}: ${pkg} is in capacitor.plugins.json but is not linked. Run cap sync android.`]
  })
}

/** The exercise media of every copy, against the catalogue (check-app-media.mjs). */
export function checkMobileMedia(root, exdb) {
  return COPIES.map(rel => join(root, rel)).filter(existsSync).flatMap(dir => checkAppMedia(dir, exdb))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), '..'))
  const problems = checkMobileBundle(root)
  if (!problems.length) problems.push(...checkMobileMedia(root, await loadCatalogue()))
  if (problems.length) {
    for (const p of problems) console.error('✗ ' + p)
    process.exit(1)
  }
  console.log('Mobile bundle OK in ' + COPIES.filter(rel => existsSync(join(root, rel))).join(', ') + '.')
}
