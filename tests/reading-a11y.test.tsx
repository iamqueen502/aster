import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { Profile, Session } from '../src/shared/types'

// These assertions are about what a keyboard or screen-reader user meets on the
// rendered reading page, so they run against the DOM rather than the chart.
GlobalRegistrator.register({ url: 'http://localhost/' })
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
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
  // The page loads the profile by id from the account, then its progress.
  globalThis.fetch = (async (raw: string | URL | Request) => {
    const url = String(raw)
    if (url.startsWith('/api/profiles')) return json({ profiles: [profile] })
    if (url === '/api/progress') return json({ progress: { lessons: {} } })
    throw new Error(`unexpected request ${url}`)
  }) as unknown as typeof fetch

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

async function renderReading(): Promise<void> {
  await act(async () => {
    root.render(<ReadingPage id={profile.id} session={signedIn} />)
  })
  await flush()
  await flush()
}

const buttonText = (text: string) =>
  [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === text)

test('the reading tabs name their panel and follow the arrow keys', async () => {
  await renderReading()

  const chartTab = container.querySelector<HTMLButtonElement>('#reading-tab-chart')
  const learnTab = container.querySelector<HTMLButtonElement>('#reading-tab-learn')
  expect(chartTab).not.toBeNull()
  expect(learnTab).not.toBeNull()
  expect(chartTab!.getAttribute('role')).toBe('tab')
  expect(chartTab!.getAttribute('aria-controls')).toBe('reading-panel')
  expect(learnTab!.getAttribute('aria-controls')).toBe('reading-panel')
  // Only the selected tab is in the page's tab order.
  expect(chartTab!.tabIndex).toBe(0)
  expect(learnTab!.tabIndex).toBe(-1)

  const panel = container.querySelector<HTMLElement>('#reading-panel')
  expect(panel).not.toBeNull()
  expect(panel!.getAttribute('role')).toBe('tabpanel')
  expect(panel!.getAttribute('aria-labelledby')).toBe('reading-tab-chart')

  // ArrowRight selects the next tab and takes focus with it.
  await act(async () => {
    chartTab!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  expect(chartTab!.getAttribute('aria-selected')).toBe('false')
  expect(learnTab!.getAttribute('aria-selected')).toBe('true')
  expect(learnTab!.tabIndex).toBe(0)
  expect(chartTab!.tabIndex).toBe(-1)
  expect(document.activeElement).toBe(learnTab)
  expect(panel!.getAttribute('aria-labelledby')).toBe('reading-tab-learn')

  // ArrowLeft wraps back rather than stranding focus off the tablist.
  await act(async () => {
    learnTab!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
  })
  expect(chartTab!.getAttribute('aria-selected')).toBe('true')
  expect(document.activeElement).toBe(chartTab)
})

test('the load state reaches a status region instead of arriving silently', async () => {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  globalThis.fetch = (async (raw: string | URL | Request) => {
    const url = String(raw)
    if (url.startsWith('/api/profiles')) {
      await held
      return json({ profiles: [profile] })
    }
    if (url === '/api/progress') return json({ progress: { lessons: {} } })
    throw new Error(`unexpected request ${url}`)
  }) as unknown as typeof fetch

  await act(async () => {
    root.render(<ReadingPage id={profile.id} session={signedIn} />)
  })

  const status = container.querySelector<HTMLElement>('[role="status"]')
  expect(status).not.toBeNull()
  expect(status!.getAttribute('aria-atomic')).toBe('true')
  expect(status!.textContent).toBe('Loading this chart.')

  release()
  await flush()
  await flush()
  expect(status!.textContent).toBe('This chart is ready.')
})

test('the details toggle says whether its panel is open', async () => {
  await renderReading()

  const toggle = buttonText('Edit details')
  expect(toggle).toBeDefined()
  expect(toggle!.getAttribute('aria-expanded')).toBe('false')
  expect(toggle!.getAttribute('aria-controls')).toBe('edit-details')
  expect(container.querySelector('#edit-details')).toBeNull()

  await act(async () => {
    toggle!.click()
  })
  expect(toggle!.textContent).toBe('Close')
  expect(toggle!.getAttribute('aria-expanded')).toBe('true')
  expect(container.querySelector('#edit-details')).not.toBeNull()
})
