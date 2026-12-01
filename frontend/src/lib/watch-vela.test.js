// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { ackedIds, applyEvents, bindWatchActions, bindWatchAppActions, patchSetIn, _resetWatchSync } from './watch-sync.js'
import { velaSnapshot } from './watch-vela.js'

const now = 1_800_000_000_000
const phoneState = () => ({
  unit: 'kg', restSec: 90, workouts: [],
  active: { id: 'phone-workout', cur: 0, entries: [{
    id: '0025', target: { restSec: 45 }, sets: [
      { sid: 'set-one', w: 60, r: 8, done: false }, { sid: 'set-two', w: 60, r: 8, done: false },
    ],
  }] },
})

afterEach(() => { localStorage.clear(); _resetWatchSync() })

// The Vela app sends a stable set ID and both times on the device clock.
const watchTick = (seq, sid, at, restEnd) => ({
  id: `vela-test-band-${seq}`, type: 'setDone', seq, wid: 'phone-workout',
  exId: '0025', entryIdx: 0, setIdx: seq - 1, sid, w: 60, r: 8, at, restEnd, off: 15,
})

it('applies a watch set once and merges an offline set into the already saved workout', () => {
  const S = phoneState()
  const current = () => ({ S })
  const screen = vi.fn((ei, si, { at }) => Object.assign(S.active.entries[ei].sets[si], { done: true, at }))
  bindWatchActions({ setDone: screen })
  bindWatchAppActions({ patchSet: (where, fields, options) => patchSetIn(S, where, fields, () => {}, options) })
  const first = watchTick(1, 'set-one', now + 15, now + 45_015)
  applyEvents([first], current, now + 100)
  applyEvents([first], current, now + 200)
  expect(screen).toHaveBeenCalledTimes(1)
  expect(screen).toHaveBeenCalledWith(0, 0, expect.objectContaining({ at: now, restEnd: now + 45_000 }))
  expect(ackedIds()).toContain(first.id)

  const offline = watchTick(2, 'set-two', now + 46_000, 0)
  S.workouts.push(S.active)
  S.active = null
  applyEvents([offline], current, now + 60_000)
  applyEvents([offline], current, now + 60_100)
  expect(S.workouts[0].entries[0].sets.map(set => set.done)).toEqual([true, true])
  expect(screen).toHaveBeenCalledTimes(1)
})

it('preserves a per-set no-timer override and the transition rest', () => {
  const S = phoneState()
  S.nextRestSec = 20
  S.active.entries[0].sets[0].restSec = 0
  const [one, two] = velaSnapshot(S).active.entries[0].sets
  expect(one).toMatchObject({ restSec: 0, transitionSec: 0 })
  expect(two).toMatchObject({ restSec: 45, transitionSec: 20 })
})
