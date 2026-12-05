import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { Profile, Session } from '../src/shared/types'

// A failed /api/session is not a signed-out visitor. These checks drive the
// real shell, because the mistake only shows up in what the whole app does:
// an empty account, a chart written to this browser, or no way to ask again.
GlobalRegistrator.register({ url: 'http://localhost/' })
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { App } = await import('../src/client/App')

const signedIn: Session = { user: { sub: 'alice' }, mode: 'freebuff', database: true }

const saved: Profile = {
  id: 'chart-1',
  label: 'Lisbon, 1990',
  birthDate: '1990-05-17',
  birthTime: '14:30',
  timeKnown: true,
  placeLabel: 'Lisbon, Portugal',
  lat: 38.72,
  lon: -9.14,
  tz: 'Europe/Lisbon',
  createdAt: 1,
  updatedAt: 1,
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

let realFetch: typeof fetch
let sessionDown: boolean
let container: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  sessionDown = true
  realFetch = globalThis.fetch
  globalThis.fetch = (async (raw: string | URL | Request) => {
    const url = String(raw)
    if (url === '/api/session') {
      if (sessionDown) throw new TypeError('Network connection lost.')
      return json(signedIn)
    }
    if (url === '/api/profiles') return json({ profiles: [saved] })
    if (url === '/api/progress') return json({ progress: { lessons: {} } })
    throw new Error(`unexpected request ${url}`)
  }) as unknown as typeof fetch
  history.replaceState({}, '', '/')
  window.localStorage.clear()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  globalThis.fetch = realFetch
  window.localStorage.clear()
})

afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

const text = () => container.textContent!.replace(/\s+/g, ' ')

const button = (label: string) =>
  [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.replace(/\s+/g, ' ').trim() === label,
  )

test('a failed session check says so and offers a retry instead of signing the reader out', async () => {
  await act(async () => {
    root.render(<App />)
  })
  await flush()

  expect(text()).toContain('could not check whether you are signed in')
  expect(text()).toContain('not the same as being signed out')
  expect(button('Check again')).toBeDefined()

  // Nothing was read from or written to this browser as if it were the account.
  expect(window.localStorage.getItem('aster.profiles.v1')).toBeNull()

  // The profiles page does not claim an empty account either.
  const profilesLink = [...container.querySelectorAll<HTMLAnchorElement>('nav a')].find(
    (link) => link.textContent === 'Profiles',
  )
  expect(profilesLink).toBeDefined()
  await act(async () => {
    profilesLink!.click()
  })
  await flush()
  expect(text()).not.toContain('No charts yet')
  expect(text()).not.toContain('Could not load your charts')
  expect(text()).toContain('Waiting to check whether these charts are in your account.')

  // Asking again recovers the real session and the page it was showing.
  sessionDown = false
  await act(async () => {
    button('Check again')!.click()
  })
  await flush()
  await flush()

  expect(text()).not.toContain('could not check whether you are signed in')
  expect(text()).toContain('Lisbon, 1990')
  expect(text()).toContain('Saved to your account')
})
