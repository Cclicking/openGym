import { isAndroid } from './mobile.js'
import { setSpanAt, supersetUnits } from './history.js'
import { pyramidRestFor } from './pyramid.js'
import { ownSetRest, restSecFor, sideRestFor, transitionRestFor, warmupRestSecFor } from './supersetFlow.js'
import { buildSnapshot, startLinkSync } from './watch-sync.js'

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

export async function startVelaSync(stores) {
  if (!await isAndroid()) return () => {}
  const { Capacitor, registerPlugin } = await import('@capacitor/core')
  if (!Capacitor.isPluginAvailable('VelaBridge')) return () => {}
  return startLinkSync(registerPlugin('VelaBridge'), stores, { health: false, clips: false, activeSnapshot: velaSnapshot })
}
