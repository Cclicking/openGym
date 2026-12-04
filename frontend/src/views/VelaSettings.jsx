import { useEffect, useState } from 'react'
import { Row, Section, Switch } from '../components/ui.jsx'
import { t } from '../lib/i18n.js'
import { onWatchPrefs, readWatchPrefs, setVelaRecognition, writeWatchPrefs } from '../lib/watch-settings.js'
import { retryVelaPermission, velaStatus } from '../lib/watch-vela.js'

const connection = {
  checking: ['Checking the band connection…'],
  unsupported: ['Not in this build', 'Connecting a Xiaomi Smart Band 10 requires the Xiaomi-compatible Android build of openGym.'],
  disconnected: ['Disconnected', 'Pair your band in Mi Fitness and keep it nearby with Bluetooth on.'],
  permission: ['Device permission required', 'Allow device management in Mi Fitness so openGym can talk to your band.'],
  ready: ['Connected', 'Install the matching openGym app on the band to sync your workouts.'],
  error: ['Couldn’t check the band connection', 'Open Mi Fitness and check that it can connect to your band.'],
}

export default function VelaSettingsPage() {
  const [status, setStatus] = useState(null)
  const [prefs, setPrefs] = useState(readWatchPrefs)
  useEffect(() => onWatchPrefs(() => setPrefs(readWatchPrefs())), [])
  useEffect(() => {
    let gone = false, timer
    const check = async () => {
      const next = await velaStatus()
      if (gone) return
      setStatus(next)
      if (next !== 'unsupported') timer = setTimeout(check, 2000)
    }
    check()
    return () => { gone = true; clearTimeout(timer) }
  }, [])

  const [label, hint] = connection[status ?? 'checking'] ?? connection.error
  const set = patch => setPrefs(writeWatchPrefs(patch))
  return <>
    <Section footer={hint && t(hint)}>
      <Row icon="watch" iconTint={status === 'ready' ? 'var(--green)' : 'var(--grey)'}
        title={t('Connection status')} subtitle={<span role="status">{t(label)}</span>} />
      {status === 'permission' && <Row icon="repeat" iconTint="var(--blue)"
        title={t('Request device permission again')} onClick={retryVelaPermission} />}
    </Section>
    {status && status !== 'unsupported' && <Section>
      <Row icon="bolt" iconTint="var(--green)" title={t('Auto recognition beta')}>
        <Switch checked={prefs.velaRecognition?.enabled !== false} onChange={setVelaRecognition} aria-label={t('Auto recognition beta')} />
      </Row>
    </Section>}
    {status && status !== 'unsupported' && <Section footer={t('These preferences are shared with other watches that support them.')}>
      <Row icon="watch" iconTint="var(--grey)" title={t('Send workouts to the watch')}>
        <Switch checked={prefs.enabled} onChange={enabled => set({ enabled })} aria-label={t('Send workouts to the watch')} />
      </Row>
      <Row icon="bolt" iconTint="var(--green)" title={t('Open on the watch')}
        subtitle={t('With workout sharing on, starting a workout on the phone opens openGym on the band.')}>
        <Switch checked={prefs.autoShow} onChange={autoShow => set({ autoShow })} aria-label={t('Open on the watch')} />
      </Row>
      <Row icon="vibrate" iconTint="var(--indigo)" title={t('Tap the wrist when a rest is over')}>
        <Switch checked={prefs.restHaptics} onChange={restHaptics => set({ restHaptics })} aria-label={t('Tap the wrist when a rest is over')} />
      </Row>
    </Section>}
  </>
}
