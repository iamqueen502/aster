import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { Session } from '../shared/types'
import { HomePage, ProfilesPage, ReadingPage } from './pages'
import { navigate, parseRoute, type Route } from './router'

export function App() {
  const [route, setRoute] = useState<Route>(() => parseRoute(location.pathname))
  const [session, setSession] = useState<Session | null>(null)
  const [sessionAttempt, setSessionAttempt] = useState(0)
  const main = useRef<HTMLElement | null>(null)
  const first = useRef(true)

  useEffect(() => {
    const onPop = () => setRoute(parseRoute(location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    let live = true
    setSession(null)
    fetch('/api/session')
      .then((response) => response.json() as Promise<Session>)
      .then((data) => {
        if (live) setSession(data)
      })
      .catch(() => {
        // A failed session check is not a signed-out visitor: it may be a
        // signed-in one we could not ask about. Say so and offer a retry,
        // rather than showing an empty account or saving to this browser.
        if (live) setSession({ user: null, mode: 'unavailable', database: false })
      })
    return () => {
      live = false
    }
  }, [sessionAttempt])

  // A route change replaces the page, so focus moves to its heading rather
  // than staying on the link that opened it. The first render is left alone:
  // on load the page the reader asked for is already in front of them. The
  // reading page's heading arrives with its chart, so it takes focus then.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const heading = main.current?.querySelector<HTMLElement>('h1')
    if (heading) {
      heading.focus()
      return
    }
    main.current?.focus()
  }, [route])

  const link = (to: string) => (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()
    navigate(to)
  }

  return (
    <div className="shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          main.current?.focus()
        }}
      >
        Skip to content
      </a>
      <header className="site-head">
        <a className="wordmark" href="/" onClick={link('/')}>
          <span aria-hidden="true">✦</span> Aster
        </a>
        <nav aria-label="Main">
          <a href="/" onClick={link('/')} aria-current={route.name === 'home' ? 'page' : undefined}>
            Chart
          </a>
          <a
            href="/profiles"
            onClick={link('/profiles')}
            aria-current={route.name === 'profiles' ? 'page' : undefined}
          >
            Profiles
          </a>
        </nav>
        <div className="account">
          {session?.mode === 'local' ? (
            <span className="badge">Local preview</span>
          ) : session?.user ? (
            <>
              <span className="who">{session.user.name || session.user.email || 'Signed in'}</span>
              <form method="post" action="/auth/freebuff/signout">
                <button className="quiet">Sign out</button>
              </form>
            </>
          ) : session?.mode === 'freebuff' ? (
            <a className="button small" href="/auth/freebuff/signin?returnTo=%2F">
              Sign in
            </a>
          ) : null}
        </div>
      </header>

      <main id="main-content" ref={main} tabIndex={-1}>
        {session?.mode === 'unavailable' && (
          <div className="notice session-unavailable">
            <p role="alert">
              We could not check whether you are signed in, so your charts are not shown or
              saved yet. That is not the same as being signed out.
            </p>
            <button onClick={() => setSessionAttempt((count) => count + 1)}>Check again</button>
          </div>
        )}
        {route.name === 'home' && <HomePage session={session} />}
        {route.name === 'profiles' && <ProfilesPage session={session} />}
        {route.name === 'reading' && <ReadingPage id={route.id} session={session} />}
      </main>

      <footer className="site-foot">
        <p>
          Positions are computed from an astronomical ephemeris; meanings are one reading of an old
          tradition. For reflection, not medical, legal or financial advice.
        </p>
        <p className="hint">Aster · learn to read your own chart</p>
      </footer>
    </div>
  )
}
