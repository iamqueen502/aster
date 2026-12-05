import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { computeChart } from '../shared/astro'
import { ELEMENTS, glyphText, MODES, ORDINALS, PLANET_BY_KEY, SIGN_BY_INDEX } from '../shared/content'
import { SAMPLE_PROFILE } from '../shared/sample'
import type { Chart, Profile, ProfileInput, ProgressState, Session } from '../shared/types'
import { BirthForm } from './BirthForm'
import { ChartWheel, type Selection } from './ChartWheel'
import { Learn } from './Learn'
import { PinnedCard } from './PinnedCard'
import {
  canSync,
  deleteProfile,
  getProfile,
  listProfiles,
  loadProgress,
  localProfileCount,
  importLocalProfiles,
  persistProfile,
  saveProgress,
  sessionKnown,
} from './store'
import { navigate } from './router'
import { Announce } from './status'

function BigThree({ chart }: { chart: Chart }) {
  const sun = chart.bodies.find((body) => body.key === 'sun')!
  const moon = chart.bodies.find((body) => body.key === 'moon')!
  const items = [
    { label: 'Sun', value: `${SIGN_BY_INDEX(sun.sign).name}`, note: 'what you are becoming' },
    { label: 'Moon', value: `${SIGN_BY_INDEX(moon.sign).name}`, note: 'what you need to feel safe' },
    {
      label: 'Rising',
      value: chart.ascendant ? SIGN_BY_INDEX(chart.ascendant.sign).name : 'Unknown',
      note: chart.ascendant ? 'how you arrive' : 'needs a birth time',
    },
  ]
  return (
    <ul className="big-three">
      {items.map((item) => (
        <li key={item.label}>
          <span>{item.label}</span>
          <strong>{item.value}</strong>
          <small>{item.note}</small>
        </li>
      ))}
    </ul>
  )
}

export function HomePage({ session }: { session: Session | null }) {
  const chart = useMemo(() => computeChart(SAMPLE_PROFILE), [])
  const [selection, setSelection] = useState<Selection>({ kind: 'planet', key: 'sun' })

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Learn to read your own chart</p>
        <h1 tabIndex={-1}>
          Your chart is not a horoscope.
          <br />
          It is a map you can learn to read.
        </h1>
        <p className="lede">
          Real planetary positions, calculated from your birth date, time and place — then shown
          with the rule behind every line, so you can read the next one yourself.
        </p>
      </section>

      <div className="demo">
        <div>
          <div className="sample-tag">
            <span>Sample chart</span> 17 May 1990 · 14:30 · New York
          </div>
          <ChartWheel chart={chart} selected={selection} onSelect={setSelection} />
          <PinnedCard chart={chart} selection={selection} onSelect={setSelection} />
          <p className="after-card">
            Every card shows three rules and the arithmetic that produced it.{' '}
            <button className="link" onClick={() => navigate('/r/sample')}>
              Open this chart in full
            </button>
          </p>
        </div>
        <div>
          <BirthForm session={session} onCreated={(profile) => navigate(`/r/${profile.id}`)} />
          <div className="method">
            <h3>What you get</h3>
            <ol>
              <li>
                <strong>The wheel.</strong> Sun through Pluto, the Ascendant, whole-sign houses and
                every major aspect — clickable, with the working shown.
              </li>
              <li>
                <strong>Three lessons.</strong> Signs are styles, houses are arenas, planets are
                drives. Each one asks you a question about your own chart first.
              </li>
              <li>
                <strong>Your profiles.</strong> Keep more than one chart and come back to where you
                stopped.
              </li>
            </ol>
          </div>
        </div>
      </div>
    </>
  )
}

/**
 * The chart's clock-shift notes, announced when they arrive. The live region
 * mounts before its text lands, so a screen reader hears the change rather than
 * missing text that was present the moment the region appeared.
 */
function ChartWarnings({ warnings }: { warnings: string[] }) {
  const [announced, setAnnounced] = useState<string[]>([])
  useEffect(() => {
    setAnnounced(warnings)
  }, [warnings])
  return (
    <ul
      className="warnings"
      aria-live="polite"
      aria-atomic="true"
      style={announced.length === 0 ? { margin: 0 } : undefined}
    >
      {announced.map((warning) => (
        <li key={warning.slice(0, 20)}>{warning}</li>
      ))}
    </ul>
  )
}

/**
 * The reading page's load state. A failure speaks through its own alert, so
 * this region says nothing for it.
 */
function ReadingStatus({ state }: { state: 'loading' | 'ready' | 'missing' | 'failed' }) {
  const message =
    state === 'loading'
      ? 'Loading this chart.'
      : state === 'ready'
        ? 'This chart is ready.'
        : state === 'missing'
          ? 'That chart is not in your profiles.'
          : ''
  return <Announce message={message} />
}

export function ReadingPage({ id, session }: { id: string; session: Session | null }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'missing' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [tab, setTab] = useState<'chart' | 'learn'>('chart')
  const tabButtons = useRef<Record<'chart' | 'learn', HTMLButtonElement | null>>({
    chart: null,
    learn: null,
  })
  const heading = useRef<HTMLHeadingElement | null>(null)
  const [selection, setSelection] = useState<Selection | null>({ kind: 'planet', key: 'sun' })
  const [progress, setProgress] = useState<ProgressState>({ lessons: {} })
  const [progressLoaded, setProgressLoaded] = useState(false)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    // An unanswered session may be a signed-in reader we could not ask about,
    // so this page waits for the shell's check instead of guessing.
    if (!session || session.mode === 'unavailable') return
    let live = true
    setProgressLoaded(false)
    setState('loading')
    void (async () => {
      try {
        const found = id === 'sample' ? SAMPLE_PROFILE : await getProfile(id, session)
        if (!live) return
        setProfile(found)
        setState(found ? 'ready' : 'missing')
        const loaded = await loadProgress(session)
        if (!live) return
        setProgress(loaded)
        setProgressLoaded(true)
      } catch {
        // A failed request is not a missing chart: keep it retryable.
        if (live) setState('failed')
      }
    })()
    return () => {
      live = false
    }
  }, [id, session, attempt])

  const chart = useMemo(() => (profile ? computeChart(profile) : null), [profile])

  // The chart arrives after this page mounts, so its heading takes focus once
  // it exists rather than leaving focus on the link that opened the page.
  useEffect(() => {
    if (profile) heading.current?.focus()
  }, [profile])

  // First in every branch, so the region itself persists as the state changes.
  const status = <ReadingStatus state={state} />

  if (state === 'failed')
    return (
      <>
        {status}
        <div className="notice">
          <p role="alert">Could not load this chart. Check your connection and try again.</p>
          <button onClick={() => setAttempt((count) => count + 1)}>Try again</button>
          <button className="quiet" onClick={() => navigate('/profiles')}>
            Back to profiles
          </button>
        </div>
      </>
    )
  if (state === 'missing')
    return (
      <>
        {status}
        <div className="notice">
          <p>That chart is not in your profiles.</p>
          <button onClick={() => navigate('/profiles')}>Back to profiles</button>
        </div>
      </>
    )
  if (!profile || !chart)
    return (
      <>
        {status}
        <p className="notice">
          {session?.mode === 'unavailable' ? 'Waiting to check your sign-in.' : 'Calculating…'}
        </p>
      </>
    )

  function update(next: ProgressState) {
    setProgress(next)
    void saveProgress(next, session)
  }

  /** A tablist promises the arrow keys, Home and End, with roving focus. */
  function stepTab(event: KeyboardEvent<HTMLButtonElement>) {
    const order: ('chart' | 'learn')[] = ['chart', 'learn']
    const at = order.indexOf(tab)
    let next: 'chart' | 'learn' | undefined
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
      next = order[(at + 1) % order.length]
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      next = order[(at + order.length - 1) % order.length]
    else if (event.key === 'Home') next = order[0]
    else if (event.key === 'End') next = order[order.length - 1]
    if (!next) return
    event.preventDefault()
    setTab(next)
    tabButtons.current[next]?.focus()
  }

  return (
    <>
      {status}
      <section className="reading-head">
        <div>
          <p className="eyebrow">{id === 'sample' ? 'Sample chart' : 'Your chart'}</p>
          <h1 ref={heading} tabIndex={-1}>
            {profile.label}
          </h1>
          <p className="reading-meta">
            {profile.birthDate}
            {profile.timeKnown ? ` · ${profile.birthTime}` : ' · time unknown'} ·{' '}
            {profile.placeLabel}
          </p>
        </div>
        <div className="reading-actions">
          <button
            className="quiet"
            aria-expanded={editing}
            aria-controls="edit-details"
            onClick={() => setEditing(!editing)}
          >
            {editing ? 'Close' : 'Edit details'}
          </button>
          {id !== 'sample' && (
            <button className="quiet" onClick={() => navigate('/profiles')}>
              All profiles
            </button>
          )}
        </div>
      </section>

      {editing && (
        <section className="edit-panel" id="edit-details">
          <BirthForm
            session={session}
            profile={profile}
            onSaved={(saved) => {
              setProfile(saved)
              setEditing(false)
            }}
          />
        </section>
      )}

      <BigThree chart={chart} />

      <div className="tabs" role="tablist" aria-label="Chart and lessons">
        <button
          id="reading-tab-chart"
          role="tab"
          aria-selected={tab === 'chart'}
          aria-controls="reading-panel"
          tabIndex={tab === 'chart' ? 0 : -1}
          ref={(node) => {
            tabButtons.current.chart = node
          }}
          className={tab === 'chart' ? 'is-active' : ''}
          onClick={() => setTab('chart')}
          onKeyDown={stepTab}
        >
          The chart
        </button>
        <button
          id="reading-tab-learn"
          role="tab"
          aria-selected={tab === 'learn'}
          aria-controls="reading-panel"
          tabIndex={tab === 'learn' ? 0 : -1}
          ref={(node) => {
            tabButtons.current.learn = node
          }}
          className={tab === 'learn' ? 'is-active' : ''}
          onClick={() => setTab('learn')}
          onKeyDown={stepTab}
        >
          Learn
        </button>
      </div>

      <ChartWarnings warnings={chart.warnings} />

      {tab === 'chart' ? (
        <div role="tabpanel" id="reading-panel" aria-labelledby="reading-tab-chart">
          <div className="chart-layout">
            <ChartWheel chart={chart} selected={selection} onSelect={setSelection} />
            <PinnedCard chart={chart} selection={selection} onSelect={setSelection} />
          </div>

          <div className="panels">
            <section className="panel">
              <h2>Where everything is</h2>
              <table className="placements">
                <thead>
                  <tr>
                    <th scope="col">Planet</th>
                    <th scope="col">Position</th>
                    <th scope="col">House</th>
                  </tr>
                </thead>
                <tbody>
                  {chart.bodies.map((body) => {
                    const sign = SIGN_BY_INDEX(body.sign)
                    return (
                      <tr key={body.key}>
                        <th scope="row">
                          <span aria-hidden="true">{glyphText(PLANET_BY_KEY[body.key].glyph)}</span>{' '}
                          {PLANET_BY_KEY[body.key].name}
                        </th>
                        <td>
                          {body.degree.toFixed(1)}° {sign.name}
                          {body.retrograde && <span className="retro"> ℞</span>}
                        </td>
                        <td>{body.house ? ORDINALS[body.house - 1] : '—'}</td>
                      </tr>
                    )
                  })}
                  <tr>
                    <th scope="row">Ascendant</th>
                    <td>
                      {chart.ascendant
                        ? `${chart.ascendant.degree.toFixed(1)}° ${SIGN_BY_INDEX(chart.ascendant.sign).name}`
                        : '—'}
                    </td>
                    <td>{chart.ascendant ? '1st' : '—'}</td>
                  </tr>
                  <tr>
                    <th scope="row">Midheaven</th>
                    <td>
                      {chart.midheaven
                        ? `${chart.midheaven.degree.toFixed(1)}° ${SIGN_BY_INDEX(chart.midheaven.sign).name}`
                        : '—'}
                    </td>
                    <td>{chart.midheaven ? '10th' : '—'}</td>
                  </tr>
                </tbody>
              </table>
            </section>

            <section className="panel">
              <h2>Element balance</h2>
              <ul className="balance">
                {(Object.keys(ELEMENTS) as (keyof typeof ELEMENTS)[]).map((key) => (
                  <li key={key}>
                    <span>{ELEMENTS[key].name}</span>
                    <div className="bar" aria-hidden="true">
                      <span style={{ width: `${(chart.elements[key] / 10) * 100}%` }} />
                    </div>
                    <small>{chart.elements[key]}</small>
                  </li>
                ))}
              </ul>
              <p className="hint">
                Counted across the ten planets only, by the sign each one sits in. A missing element
                is not a flaw; it is a place where nothing pushes by default.
              </p>
              <ul className="balance modes">
                {(Object.keys(MODES) as (keyof typeof MODES)[]).map((key) => (
                  <li key={key}>
                    <span>{MODES[key].name}</span>
                    <div className="bar" aria-hidden="true">
                      <span style={{ width: `${(chart.modes[key] / 10) * 100}%` }} />
                    </div>
                    <small>{chart.modes[key]}</small>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <section className="panel">
            <h2>Aspects</h2>
            <p className="hint">
              An aspect is an angle between two planets. The tighter the orb — the distance from the
              exact angle — the louder it tends to read.
            </p>
            {chart.aspects.length ? (
              <ul className="aspects">
                {chart.aspects.map((aspect) => (
                  <li key={`${aspect.a}-${aspect.b}-${aspect.type}`}>
                    <span className={`aspect-dot aspect-${aspect.type}`} aria-hidden="true" />
                    <strong>
                      {PLANET_BY_KEY[aspect.a].name} {aspect.type} {PLANET_BY_KEY[aspect.b].name}
                    </strong>
                    <span className="aspect-orb">{aspect.orb.toFixed(1)}° orb</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="hint">No aspects within orb in this chart.</p>
            )}
          </section>

          <details className="method-details">
            <summary>How this chart was calculated</summary>
            <ol>
              <li>
                Birth clock <strong>{profile.birthTime || '12:00'}</strong> in{' '}
                <strong>{profile.tz}</strong> was converted to <strong>{chart.utcLabel}</strong> (
                {chart.offsetLabel}), using the zone's historical daylight-saving rules.
                {profile.timeKnown &&
                  (chart.localDate !== profile.birthDate ||
                    chart.localTime !== profile.birthTime) && (
                    <>
                      {' '}The clock skipped that reading, so the chart uses{' '}
                      {chart.localDate !== profile.birthDate ? `${chart.localDate} ` : ''}
                      {chart.localTime}.
                    </>
                  )}
              </li>
              <li>
                Planetary positions come from an ephemeris evaluated at that instant, converted to
                ecliptic longitude of date.
              </li>
              <li>
                The Ascendant is the ecliptic degree crossing the eastern horizon at{' '}
                {profile.lat.toFixed(3)}°, {profile.lon.toFixed(3)}° — solved from the local sidereal
                time and the obliquity of the ecliptic.
              </li>
              <li>
                Houses are whole-sign: the rising sign is the whole 1st house, the next sign the 2nd,
                and so on.
              </li>
              <li>
                Moon phase at birth: {chart.moon.name.toLowerCase()},{' '}
                {Math.round(chart.moon.illumination * 100)}% lit.
              </li>
            </ol>
          </details>
        </div>
      ) : progressLoaded ? (
        <div role="tabpanel" id="reading-panel" aria-labelledby="reading-tab-learn">
          <Learn
            chart={chart}
            chartId={profile.id}
            progress={progress}
            onProgress={update}
          />
        </div>
      ) : (
        <div role="tabpanel" id="reading-panel" aria-labelledby="reading-tab-learn">
          <p className="notice">Loading your progress…</p>
        </div>
      )}
    </>
  )
}

export function ProfilesPage({ session }: { session: Session | null }) {
  const [profiles, setProfiles] = useState<Profile[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState<string | null>(null)
  const heading = useRef<HTMLHeadingElement | null>(null)
  const keepButton = useRef<HTMLButtonElement | null>(null)
  const rowButtons = useRef<
    Record<string, { open: HTMLButtonElement | null; remove: HTMLButtonElement | null }>
  >({})
  // Where focus goes when a row's buttons are replaced or removed, since a
  // focused button that leaves the page drops the reader at the body.
  const [focusTarget, setFocusTarget] = useState<
    { kind: 'open' | 'delete'; id: string } | { kind: 'heading' } | null
  >(null)
  const known = sessionKnown(session)
  const local = typeof window === 'undefined' ? 0 : localProfileCount()
  // One region for what this page says on its own: the load state and the
  // result of bringing this device's charts over. A failed load speaks
  // through its own alert, so this region stays empty for it.
  const status =
    message ||
    (loading
      ? 'Loading your charts.'
      : loadError
        ? ''
        : profiles.length === 0
          ? 'No charts saved yet.'
          : 'Your charts are ready.')

  useEffect(() => {
    // As on the reading page: until the shell knows who the reader is, this
    // list can neither claim to be theirs nor claim to be empty.
    if (!session || session.mode === 'unavailable') return
    let live = true
    setLoading(true)
    setLoadError('')
    void (async () => {
      try {
        const list = await listProfiles(session)
        if (live) {
          setProfiles(list)
          setLoading(false)
        }
      } catch {
        // Keep the failure visible: an empty list here would read as "you have
        // no charts", which is a different and false statement.
        if (live) {
          setLoadError('Could not load your charts. Check your connection and try again.')
          setLoading(false)
        }
      }
    })()
    return () => {
      live = false
    }
  }, [session, attempt])

  // Asking first puts focus on the answer that changes nothing, so a second
  // Enter cannot delete a chart by accident.
  useEffect(() => {
    if (deleting) keepButton.current?.focus()
  }, [deleting])

  useEffect(() => {
    if (!focusTarget) return
    if (focusTarget.kind === 'heading') heading.current?.focus()
    else if (focusTarget.kind === 'open') rowButtons.current[focusTarget.id]?.open?.focus()
    else rowButtons.current[focusTarget.id]?.remove?.focus()
    setFocusTarget(null)
  }, [focusTarget])

  async function rename(profile: Profile) {
    const label = draft.trim()
    if (!label) return
    const input: ProfileInput = {
      label,
      birthDate: profile.birthDate,
      birthTime: profile.birthTime,
      timeKnown: profile.timeKnown,
      placeLabel: profile.placeLabel,
      lat: profile.lat,
      lon: profile.lon,
      tz: profile.tz,
    }
    try {
      const saved = await persistProfile(input, profile, session)
      setProfiles(profiles.map((entry) => (entry.id === profile.id ? saved : entry)))
      setRenaming(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not rename that chart.')
    }
  }

  async function remove(profile: Profile) {
    const index = profiles.findIndex((entry) => entry.id === profile.id)
    try {
      await deleteProfile(profile.id, session)
      const left = profiles.filter((entry) => entry.id !== profile.id)
      setProfiles(left)
      setDeleting(null)
      setError('')
      setMessage(`Deleted “${profile.label}”.`)
      // The row's own buttons go with it, so focus moves to the chart that
      // takes its place, or to the heading when none is left.
      const next = left[Math.min(index, left.length - 1)]
      setFocusTarget(next ? { kind: 'open', id: next.id } : { kind: 'heading' })
    } catch (e) {
      setDeleting(null)
      setFocusTarget({ kind: 'delete', id: profile.id })
      setError(e instanceof Error ? e.message : 'Could not delete that chart.')
    }
  }

  /** Backing out of the question returns focus to the button that asked it. */
  function keep(profile: Profile) {
    setDeleting(null)
    setFocusTarget({ kind: 'delete', id: profile.id })
  }

  async function bringOver() {
    setMessage('')
    setError('')
    try {
      const result = await importLocalProfiles(session)
      setProfiles(await listProfiles(session))
      if (result.imported > 0)
        setMessage(
          `Brought ${result.imported} chart${result.imported === 1 ? '' : 's'} into your account.`,
        )
      // Whatever is left is still on this device, so trying again picks it up
      // without copying what already arrived.
      if (result.failed)
        setError('Some charts are still on this device. Try again to bring the rest over.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not import those charts.')
    }
  }

  return (
    <>
      <Announce message={status} />
      <section className="reading-head">
        <div>
          <p className="eyebrow">Profiles</p>
          <h1 ref={heading} tabIndex={-1}>
            Your charts
          </h1>
          <p className="reading-meta">
            {canSync(session)
              ? 'Saved to your account, available on any device you sign in on.'
              : known
                ? 'Saved in this browser only. Sign in to keep them across devices.'
                : 'Waiting to check whether these charts are in your account.'}
          </p>
        </div>
        <div className="reading-actions">
          <button onClick={() => navigate('/')}>New chart</button>
        </div>
      </section>

      {message && <p className="notice">{message}</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {!session?.user && session?.mode === 'freebuff' && (
        <p className="notice">
          <a href="/auth/freebuff/signin?returnTo=%2Fprofiles">Sign in with Freebuff</a> to keep these
          charts in your account.
        </p>
      )}

      {canSync(session) && local > 0 && (
        <div className="notice import">
          <span>
            {local} chart{local === 1 ? '' : 's'} saved on this device before you signed in.
          </span>
          <button onClick={() => void bringOver()}>Bring them into my account</button>
        </div>
      )}

      {loading ? (
        <p className="notice">Loading…</p>
      ) : loadError ? (
        <div className="notice">
          <p role="alert">{loadError}</p>
          <button onClick={() => setAttempt((count) => count + 1)}>Try again</button>
        </div>
      ) : profiles.length === 0 ? (
        <div className="empty-profiles">
          <h2>No charts yet.</h2>
          <p>Add your birth details and the wheel appears in a second.</p>
          <button onClick={() => navigate('/')}>Add a chart</button>
        </div>
      ) : (
        <ul className="profile-list">
          {profiles.map((profile) => (
            <li key={profile.id}>
              <div>
                {renaming === profile.id ? (
                  <input
                    value={draft}
                    maxLength={80}
                    autoFocus
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void rename(profile)
                      if (event.key === 'Escape') setRenaming(null)
                    }}
                  />
                ) : (
                  <h3>{profile.label}</h3>
                )}
                <p>
                  {profile.birthDate}
                  {profile.timeKnown ? ` · ${profile.birthTime}` : ' · time unknown'} ·{' '}
                  {profile.placeLabel}
                </p>
              </div>
              <div className="profile-actions">
                {renaming === profile.id ? (
                  <>
                    <button onClick={() => void rename(profile)}>Save</button>
                    <button className="quiet" onClick={() => setRenaming(null)}>
                      Cancel
                    </button>
                  </>
                ) : deleting === profile.id ? (
                  <span
                    className="confirm-delete"
                    onKeyDown={(event) => {
                      if (event.key !== 'Escape') return
                      event.stopPropagation()
                      keep(profile)
                    }}
                  >
                    <span className="hint">Delete this chart?</span>
                    <button onClick={() => void remove(profile)}>Delete chart</button>
                    <button
                      className="quiet"
                      ref={(node) => {
                        keepButton.current = node
                      }}
                      onClick={() => keep(profile)}
                    >
                      Keep
                    </button>
                  </span>
                ) : (
                  <>
                    <button
                      ref={(node) => {
                        rowButtons.current[profile.id] = {
                          open: node,
                          remove: rowButtons.current[profile.id]?.remove ?? null,
                        }
                      }}
                      onClick={() => navigate(`/r/${profile.id}`)}
                    >
                      Open
                    </button>
                    <button
                      className="quiet"
                      onClick={() => {
                        setRenaming(profile.id)
                        setDraft(profile.label)
                      }}
                    >
                      Rename
                    </button>
                    <button
                      className="quiet"
                      ref={(node) => {
                        rowButtons.current[profile.id] = {
                          open: rowButtons.current[profile.id]?.open ?? null,
                          remove: node,
                        }
                      }}
                      onClick={() => {
                        setError('')
                        setDeleting(profile.id)
                      }}
                    >
                      Delete
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <section className="panel keep">
        <h2>What is stored</h2>
        <p>
          Your label, birth date, birth time, birth place and coordinates. That is all. Positions are
          recomputed from those inputs each time the chart opens, so there is no cached reading to go
          stale.
        </p>
        <p className="hint">
          {canSync(session)
            ? 'Only your account can read them: every query is scoped to your user id.'
            : known
              ? 'Signed out, everything stays in this browser and never leaves it.'
              : 'Until that check succeeds, nothing is read from or written to this browser.'}
        </p>
      </section>
    </>
  )
}
