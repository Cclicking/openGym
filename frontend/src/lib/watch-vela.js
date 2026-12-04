import { isAndroid } from './mobile.js'
import { setSpanAt, supersetUnits } from './history.js'
import { pyramidRestFor } from './pyramid.js'
import { ownSetRest, restSecFor, sideRestFor, transitionRestFor, warmupRestSecFor } from './supersetFlow.js'
import { buildSnapshot, startLinkSync } from './watch-sync.js'
import { mergeVelaRecognition } from './watch-settings.js'

export function velaSnapshot(S, options) {
  const snap = buildSnapshot(S, options)
  if (!snap.active) return snap

  const entries = S.active.entries.filter(e => e && e.id != null)
  const units = supersetUnits(entries)
  const compact = snap.active.entries.slice()
  for (const unit of units) {
    const transition = transitionRestFor(entries, unit, S.nextRestSec)
    for (const idx of unit) {
      const { id, name, mode, group, unit: weightUnit, sets } = compact[idx]
      const source = entries[idx]
      compact[idx] = {
        id, name, mode, group, unit: weightUnit,
        sets: sets.map(({ sid, w, r, sec, done, warmup, sides, band }, i) => {
          const own = ownSetRest(source.sets[setSpanAt(source.sets, i)[0]])
          const work = restSecFor(entries, unit, S.restSec, { idx, sec: pyramidRestFor(source.target, source.sets, i) })
          const restSec = own ?? warmupRestSecFor(source, i, work, S.warmupRestSec)
          const into = own ?? transition
          return {
            sid, w, r, sec, done, warmup, sides, band, restSec,
            ...(into != null ? { transitionSec: into } : {}),
            ...(sides ? { sideRestSec: sideRestFor(source.target, { timed: false, ownSec: own }) || 0 } : {}),
          }
        }),
      }
    }
  }
  const { id, name, unit, cur, pausedAt, rest, restPaused, restLeft, restAt } = snap.active
  return { v: snap.v, active: { id, name, unit, cur, pausedAt, rest, restPaused, restLeft, restAt, entries: compact } }
}

export function velaBridgeAvailable() {
  return globalThis.Capacitor?.isPluginAvailable?.('VelaBridge') === true
}

let bridgePlugin = null
async function velaBridge() {
  if (!await isAndroid()) return null
  if (bridgePlugin) return bridgePlugin
  const { Capacitor, registerPlugin } = await import('@capacitor/core')
  // Capacitor's proxy supplies a method for "then" too. Wrap it so returning from an async
  // function does not call a nonexistent native VelaBridge.then().
  if (Capacitor.isPluginAvailable('VelaBridge')) bridgePlugin ??= { native: registerPlugin('VelaBridge') }
  return bridgePlugin
}

export async function velaStatus() {
  let timer
  try {
    const bridge = (await velaBridge())?.native
    if (!bridge) return 'unsupported'
    const timeout = new Promise(resolve => { timer = setTimeout(resolve, 8000) })
    const status = await Promise.race([bridge.status(), timeout])
    if (!status) return 'error'
    // Older Android shells reported only whether the device link was ready.
    return status.velaState ?? (status.paired && status.installed ? 'ready' : 'disconnected')
  } catch {
    return 'error'
  } finally {
    clearTimeout(timer)
  }
}

export async function retryVelaPermission() {
  try { await (await velaBridge())?.native.retryPermission() } catch { /* The status check can still report the link. */ }
}

export async function startVelaSync(stores) {
  const bridge = (await velaBridge())?.native
  if (!bridge) return () => {}
  return startLinkSync(bridge, stores, {
    health: false, clips: false, activeSnapshot: velaSnapshot,
    onLinkStatus: status => mergeVelaRecognition(status?.recognition),
  })
}
