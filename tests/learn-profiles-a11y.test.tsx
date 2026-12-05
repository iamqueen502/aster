import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { Profile, ProgressState, Session } from '../src/shared/types'

// What a keyboard or screen-reader user meets on the Learn tablist and the
// profiles page's notices, so these assertions run against the rendered DOM.
GlobalRegistrator.register({ url: 'http://localhost/' })
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { computeChart } = await import('../src/shared/astro')
const { SAMPLE_PROFILE } = await import('../src/shared/sample')
const { Learn } = await import('../src/client/Learn')
const { ProfilesPage } = await import('../src/client/pages')
const { ELEMENTS, MODES, SIGN_BY_INDEX } = await import('../src/shared/content')

const signedIn: Session = { user: { sub: 'alice' }, mode: 'freebuff', database: true }
const chart = computeChart(SAMPLE_PROFILE)
const progress: ProgressState = { lessons: {} }

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
  })

const saved: Profile = {
  id: 'local-1',
  label: 'A chart saved before signing in',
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

test('the Learn tabs name their panel and follow the arrow keys', async () => {
  await act(async () => {
    root.render(
      <Learn chart={chart} chartId="chart-1" progress={progress} onProgress={() => {}} />,
    )
  })

  const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
  expect(tabs).toHaveLength(3)
  for (const tab of tabs) {
    expect(tab.getAttribute('aria-controls')).toBe('lesson-panel')
  }
  // Only the selected tab is in the page's tab order.
  expect(tabs[0]!.getAttribute('aria-selected')).toBe('true')
  expect(tabs[0]!.tabIndex).toBe(0)
  expect(tabs[1]!.tabIndex).toBe(-1)

  const panel = container.querySelector<HTMLElement>('#lesson-panel')
  expect(panel).not.toBeNull()
  expect(panel!.getAttribute('role')).toBe('tabpanel')
  expect(panel!.getAttribute('aria-labelledby')).toBe(tabs[0]!.id)

  // ArrowRight selects the next lesson and takes focus with it.
  await act(async () => {
    tabs[0]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  expect(tabs[0]!.getAttribute('aria-selected')).toBe('false')
  expect(tabs[1]!.getAttribute('aria-selected')).toBe('true')
  expect(tabs[1]!.tabIndex).toBe(0)
  expect(tabs[0]!.tabIndex).toBe(-1)
  expect(document.activeElement).toBe(tabs[1])
  expect(panel!.getAttribute('aria-labelledby')).toBe(tabs[1]!.id)

  // End goes to the last lesson, and the next arrow wraps back to the first.
  await act(async () => {
    tabs[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
  })
  expect(tabs[2]!.getAttribute('aria-selected')).toBe('true')
  expect(document.activeElement).toBe(tabs[2])

  await act(async () => {
    tabs[2]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  })
  expect(tabs[0]!.getAttribute('aria-selected')).toBe('true')
  expect(document.activeElement).toBe(tabs[0])
})

test("a lesson answer's result is announced", async () => {
  await act(async () => {
    root.render(
      <Learn chart={chart} chartId="chart-1" progress={progress} onProgress={() => {}} />,
    )
  })

  const next = () =>
    [...container.querySelectorAll<HTMLButtonElement>('.lesson-actions button')].find(
      (button) => button.textContent === 'Continue' || button.textContent === 'Finish lesson',
    )!

  // The first step teaches; the next one asks about the Sun's element.
  await act(async () => {
    next().click()
  })
  const status = container.querySelector<HTMLElement>('[role="status"]')
  expect(status).not.toBeNull()
  expect(status!.getAttribute('aria-atomic')).toBe('true')
  expect(status!.textContent).toBe('')

  const sun = chart.bodies.find((body) => body.key === 'sun')!
  const answer = ELEMENTS[SIGN_BY_INDEX(sun.sign).element].name
  const options = [...container.querySelectorAll<HTMLButtonElement>('.option')]
  const wrong = options.find((option) => option.textContent !== answer)!
  await act(async () => {
    wrong.click()
  })
  // The colour on the options says nothing; the result is spoken instead.
  expect(status!.textContent).toBe(`Not quite — the answer is ${answer}.`)

  // The next question can be right, and the same region says so.
  await act(async () => {
    next().click()
  })
  expect(status!.textContent).toBe('')
  const moon = chart.bodies.find((body) => body.key === 'moon')!
  const right = MODES[SIGN_BY_INDEX(moon.sign).mode].name
  const rightOption = [...container.querySelectorAll<HTMLButtonElement>('.option')].find(
    (option) => option.textContent === right,
  )!
  await act(async () => {
    rightOption.click()
  })
  expect(status!.textContent).toBe('Right.')
})

test('the profiles notices reach a status region, loading included', async () => {
  window.localStorage.setItem('aster.profiles.v1', JSON.stringify([saved]))

  let release: () => void = () => {}
  let brought = false
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  globalThis.fetch = (async (raw: string | URL | Request, init?: RequestInit) => {
    const url = String(raw)
    if (url === '/api/profiles' && init?.method === 'POST') {
      brought = true
      return json({ profile: saved })
    }
    if (url.startsWith('/api/profiles')) {
      if (!brought) {
        await held
        return json({ profiles: [] })
      }
      return json({ profiles: [saved] })
    }
    throw new Error(`unexpected request ${url}`)
  }) as unknown as typeof fetch

  await act(async () => {
    root.render(<ProfilesPage session={signedIn} />)
  })

  const status = container.querySelector<HTMLElement>('[role="status"]')
  expect(status).not.toBeNull()
  expect(status!.getAttribute('aria-atomic')).toBe('true')
  expect(status!.textContent).toBe('Loading your charts.')

  release()
  await flush()
  await flush()
  expect(status!.textContent).toBe('No charts saved yet.')

  // The result of bringing this device's charts over is announced too.
  const bring = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === 'Bring them into my account',
  )
  expect(bring).toBeDefined()
  await act(async () => {
    bring!.click()
  })
  await flush()
  await flush()
  expect(status!.textContent).toBe('Brought 1 chart into your account.')
})
