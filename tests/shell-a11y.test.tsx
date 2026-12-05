import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { Profile, Session } from '../src/shared/types'

// What a keyboard user meets in the shell: the link that skips the header and
// the focus that follows a route change.
GlobalRegistrator.register({ url: 'http://localhost/' })
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { App } = await import('../src/client/App')
const { ReadingPage } = await import('../src/client/pages')

const signedIn: Session = { user: { sub: 'alice' }, mode: 'freebuff', database: true }

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
  })

const profile: Profile = {
  id: 'chart-1',
  label: 'Test chart',
  birthDate: '1990-05-17',
  birthTime: '14:30',
  timeKnown: true,
  placeLabel: 'New York, NY, United States',
  lat: 40.7128,
  lon: -74.006,
  tz: 'America/New_York',
  createdAt: 1,
  updatedAt: 1,
}

let realFetch: typeof fetch
let container: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  realFetch = globalThis.fetch
  globalThis.fetch = (async (raw: string | URL | Request) => {
    const url = String(raw)
    if (url === '/api/session') return json({ user: null, mode: 'setup', database: false })
    if (url === '/api/progress') return json({ progress: { lessons: {} } })
    if (url.startsWith('/api/profiles')) return json({ profiles: [profile] })
    throw new Error(`unexpected request ${url}`)
  }) as unknown as typeof fetch
  history.replaceState({}, '', '/')
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  globalThis.fetch = realFetch
})

afterAll(async () => {
  await GlobalRegistrator.unregister()
})

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

test('the skip link and a route change move focus to the page', async () => {
  await act(async () => {
    root.render(<App />)
  })
  await flush()

  // On load the page the reader asked for is already in front of them.
  expect(document.activeElement).toBe(document.body)

  const skip = container.querySelector<HTMLAnchorElement>('a.skip-link')
  expect(skip).not.toBeNull()
  expect(skip!.getAttribute('href')).toBe('#main-content')
  const main = container.querySelector<HTMLElement>('#main-content')
  expect(main).not.toBeNull()
  expect(main!.tabIndex).toBe(-1)

  await act(async () => {
    skip!.click()
  })
  expect(document.activeElement).toBe(main)

  // A route change lands focus on the new page's heading.
  const profilesLink = [...container.querySelectorAll<HTMLAnchorElement>('nav a')].find(
    (link) => link.textContent === 'Profiles',
  )
  expect(profilesLink).toBeDefined()
  await act(async () => {
    profilesLink!.click()
  })
  await flush()
  const heading = container.querySelector<HTMLElement>('main h1')
  expect(heading).not.toBeNull()
  expect(heading!.textContent).toBe('Your charts')
  expect(document.activeElement).toBe(heading)

  const chartLink = [...container.querySelectorAll<HTMLAnchorElement>('nav a')].find(
    (link) => link.textContent === 'Chart',
  )
  await act(async () => {
    chartLink!.click()
  })
  await flush()
  const hero = container.querySelector<HTMLElement>('main h1')
  expect(hero!.textContent).toContain('Your chart is not a horoscope')
  expect(document.activeElement).toBe(hero)
})

test('the reading page heading takes focus when its chart arrives', async () => {
  await act(async () => {
    root.render(<ReadingPage id={profile.id} session={signedIn} />)
  })
  await flush()
  await flush()

  const heading = container.querySelector<HTMLElement>('h1')
  expect(heading).not.toBeNull()
  expect(heading!.textContent).toBe('Test chart')
  expect(heading!.tabIndex).toBe(-1)
  expect(document.activeElement).toBe(heading)
})
