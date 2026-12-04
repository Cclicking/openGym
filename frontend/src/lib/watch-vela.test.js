// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'
import { ackedIds, applyEvents, bindWatchActions, bindWatchAppActions, patchSetIn, _resetWatchSync } from './watch-sync.js'
import { startVelaSync, velaSnapshot, velaStatus } from './watch-vela.js'
import { readWatchPrefs, setVelaRecognition, writeWatchPrefs } from './watch-settings.js'

const native = vi.hoisted(() => ({
  // Capacitor makes arbitrary property reads callable, including the Promise protocol's `then`.
  then: vi.fn((_resolve, reject) => reject(new Error('VelaBridge.then() is not implemented'))),
  status: vi.fn(),
  drain: vi.fn(async () => ({ events: [] })),
  addListener: vi.fn(async () => ({ remove() {} })),
  sendSnapshot: vi.fn(async () => ({ sent: true })),
}))
vi.mock('./mobile.js', async importOriginal => ({ ...await importOriginal(), isAndroid: async () => true }))
vi.mock('@capacitor/core', async importOriginal => ({
  ...await importOriginal(),
  Capacitor: { isPluginAvailable: name => name === 'VelaBridge' },
  registerPlugin: () => native,
}))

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

it('recovers on the next status check when the Android bridge fails to answer', async () => {
  vi.useFakeTimers()
  try {
    native.status.mockImplementationOnce(() => new Promise(() => {}))
    const delayed = velaStatus()
    await vi.waitFor(() => expect(native.status).toHaveBeenCalled())
    await vi.advanceTimersByTimeAsync(8000)
    await expect(delayed).resolves.toBe('error')
    native.status.mockResolvedValueOnce({ velaState: 'ready' })
    await expect(velaStatus()).resolves.toBe('ready')
    expect(native.then).not.toHaveBeenCalled()
  } finally { vi.useRealTimers() }
})

it('sends a running workout through the Capacitor bridge without calling then on it', async () => {
  vi.useFakeTimers()
  native.status.mockResolvedValue({ paired: true, installed: true, velaState: 'ready' })
  const useStore = { getState: () => ({ S: phoneState() }), subscribe: () => () => {} }
  const useUI = { getState: () => ({ timer: null }), subscribe: () => () => {} }
  const stop = await startVelaSync({ useStore, useUI })
  try {
    await vi.runAllTimersAsync()
    expect(native.then).not.toHaveBeenCalled()
    expect(native.addListener).toHaveBeenCalledWith('watchState', expect.any(Function))
    expect(JSON.parse(native.sendSnapshot.mock.lastCall[0].json).active.id).toBe('phone-workout')
  } finally { stop(); vi.useRealTimers() }
})

it('exchanges recognition preferences without a workout and converges after a disconnect', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(now)
  let status = { paired: false, installed: false }
  native.status.mockImplementation(async () => status)
  native.sendSnapshot.mockClear()
  const useStore = { getState: () => ({ S: { ...phoneState(), active: null } }), subscribe: () => () => {} }
  const useUI = { getState: () => ({ timer: null }), subscribe: () => () => {} }
  const stop = await startVelaSync({ useStore, useUI })
  try {
    const stateChanged = native.addListener.mock.calls.filter(([name]) => name === 'watchState').at(-1)[1]
    const lastSnapshot = () => JSON.parse(native.sendSnapshot.mock.lastCall[0].json)
    writeWatchPrefs({ enabled: false })
    setVelaRecognition(false)
    await vi.runAllTimersAsync()
    expect(native.sendSnapshot).not.toHaveBeenCalled()

    status = { paired: true, installed: true, recognition: { enabled: true, at: now - 10 } }
    stateChanged()
    await vi.runAllTimersAsync()
    expect(lastSnapshot()).toMatchObject({ active: null, settings: { recognition: { enabled: false, at: now } } })

    status.recognition = { enabled: true, at: now + 100 }
    stateChanged()
    await vi.runAllTimersAsync()
    expect(readWatchPrefs().velaRecognition).toEqual(status.recognition)
    expect(lastSnapshot().settings.recognition).toEqual(status.recognition)

    vi.setSystemTime(now + 100)
    setVelaRecognition(false)
    await vi.runAllTimersAsync()
    expect(lastSnapshot().settings.recognition).toEqual({ enabled: false, at: now + 101 })
    stateChanged()
    await vi.runAllTimersAsync()
    expect(readWatchPrefs().velaRecognition).toEqual({ enabled: false, at: now + 101 })
  } finally { stop(); vi.useRealTimers() }
})
