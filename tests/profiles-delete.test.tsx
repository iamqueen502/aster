import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { Profile, Session } from '../src/shared/types'

// Deleting a chart is the one thing on this page that cannot be undone, so
// these checks run against the rendered list: the question comes before the
// request, and focus stays somewhere the reader can use it.
GlobalRegistrator.register({ url: 'http://localhost/' })
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { ProfilesPage } = await import('../src/client/pages')

const signedIn: Session = { user: { sub: 'alice' }, mode: 'freebuff', database: true }

const chart = (id: string, label: string): Profile => ({
  id,
  label,
  birthDate: '1990-05-17',
  birthTime: '14:30',
  timeKnown: true,
  placeLabel: 'Lisbon, Portugal',
  lat: 38.72,
  lon: -9.14,
  tz: 'Europe/Lisbon',
  createdAt: 1,
  updatedAt: 1,
})

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

let rows: Profile[]
let methods: string[]
let realFetch: typeof fetch
let container: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  rows = [chart('chart-1', 'First chart'), chart('chart-2', 'Second chart')]
  methods = []
  realFetch = globalThis.fetch
  globalThis.fetch = (async (raw: string | URL | Request, init?: RequestInit) => {
    const url = String(raw)
    const method = (init?.method ?? 'GET').toUpperCase()
    methods.push(`${method} ${url}`)
    if (url === '/api/profiles' && method === 'GET') return json({ profiles: rows })
    const match = url.match(/^\/api\/profiles\/(.+)$/)
    if (match && method === 'DELETE') {
      rows = rows.filter((row) => row.id !== match[1])
      return json({ ok: true })
    }
    throw new Error(`unexpected request ${method} ${url}`)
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

const text = () => container.textContent!.replace(/\s+/g, ' ')

const rowFor = (label: string) =>
  [...container.querySelectorAll<HTMLLIElement>('.profile-list li')].find((row) =>
    row.textContent?.includes(label),
  )!

const inRow = (label: string, button: string) =>
  [...rowFor(label).querySelectorAll<HTMLButtonElement>('button')].find(
    (candidate) => candidate.textContent?.trim() === button,
  )!

const render = async () => {
  await act(async () => {
    root.render(<ProfilesPage session={signedIn} />)
  })
  await flush()
  await flush()
}

test('deleting a chart asks first, and Keep leaves it untouched', async () => {
  await render()

  await act(async () => {
    inRow('First chart', 'Delete').click()
  })

  expect(text()).toContain('Delete this chart?')
  expect(methods.some((call) => call.startsWith('DELETE'))).toBe(false)
  // The answer that changes nothing holds focus, so a second Enter is safe.
  expect(document.activeElement?.textContent).toBe('Keep')

  await act(async () => {
    inRow('First chart', 'Keep').click()
  })

  expect(text()).not.toContain('Delete this chart?')
  expect(methods.some((call) => call.startsWith('DELETE'))).toBe(false)
  expect(rows).toHaveLength(2)
  expect(text()).toContain('First chart')
  // Focus goes back to the button that asked the question.
  expect(document.activeElement).toBe(inRow('First chart', 'Delete'))
})

test('Escape backs out of the question too', async () => {
  await render()

  await act(async () => {
    inRow('First chart', 'Delete').click()
  })
  await act(async () => {
    inRow('First chart', 'Keep').dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
  })

  expect(text()).not.toContain('Delete this chart?')
  expect(methods.some((call) => call.startsWith('DELETE'))).toBe(false)
  expect(document.activeElement).toBe(inRow('First chart', 'Delete'))
})

test('a confirmed delete removes the chart and leaves focus on the next one', async () => {
  await render()

  await act(async () => {
    inRow('First chart', 'Delete').click()
  })
  await act(async () => {
    inRow('First chart', 'Delete chart').click()
  })
  await flush()
  await flush()

  expect(methods).toContain('DELETE /api/profiles/chart-1')
  expect(container.querySelectorAll('.profile-list li')).toHaveLength(1)
  expect(text()).toContain('Second chart')
  expect(text()).toContain('Deleted “First chart”.')
  expect(container.querySelector('[role="status"]')!.textContent).toBe('Deleted “First chart”.')

  // Focus lands on the chart that took the empty row, not on the page body.
  expect(document.activeElement?.textContent).toBe('Open')
  expect(document.activeElement!.closest('li')!.textContent).toContain('Second chart')

  // Removing the last chart leaves focus on the page's own heading.
  await act(async () => {
    inRow('Second chart', 'Delete').click()
  })
  await act(async () => {
    inRow('Second chart', 'Delete chart').click()
  })
  await flush()
  await flush()

  expect(rows).toHaveLength(0)
  expect(text()).toContain('No charts yet.')
  const heading = container.querySelector<HTMLElement>('h1')!
  expect(heading.textContent).toBe('Your charts')
  expect(document.activeElement).toBe(heading)
})
