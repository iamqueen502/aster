import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test'
import { GlobalRegistrator } from '@happy-dom/global-registrator'
import type { Selection } from '../src/client/ChartWheel'

// What a keyboard or screen-reader user meets on the wheel and in the birth
// form, so these assertions run against the rendered DOM.
GlobalRegistrator.register({ url: 'http://localhost/' })
;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const { act, useState } = await import('react')
const { createRoot } = await import('react-dom/client')
const { computeChart } = await import('../src/shared/astro')
const { SAMPLE_PROFILE } = await import('../src/shared/sample')
const { ChartWheel } = await import('../src/client/ChartWheel')
const { BirthForm } = await import('../src/client/BirthForm')

const chart = computeChart(SAMPLE_PROFILE)

const json = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json' },
  })

let realFetch: typeof fetch
let container: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  realFetch = globalThis.fetch
  globalThis.fetch = (async () => {
    throw new Error('unexpected request')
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

const setValue = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function WheelHarness() {
  const [selected, setSelected] = useState<Selection | null>({ kind: 'planet', key: 'sun' })
  return <ChartWheel chart={chart} selected={selected} onSelect={setSelected} />
}

async function renderForm() {
  await act(async () => {
    root.render(<BirthForm session={null} onCreated={() => {}} />)
  })
}

async function submitForm() {
  await act(async () => {
    container
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await flush()
}

test('the wheel is one tab stop and the arrow keys move between sectors', async () => {
  await act(async () => {
    root.render(<WheelHarness />)
  })

  const sectors = [...container.querySelectorAll<SVGGElement>('svg [role="button"]')]
  expect(sectors.length).toBeGreaterThan(20)
  for (const sector of sectors) {
    expect(sector.getAttribute('aria-label')?.length ?? 0).toBeGreaterThan(0)
  }

  const tabStops = () => sectors.filter((sector) => sector.getAttribute('tabindex') === '0')
  const pressed = () => sectors.find((sector) => sector.getAttribute('aria-pressed') === 'true')

  // Dozens of stops would make the wheel a keyboard maze.
  expect(tabStops()).toHaveLength(1)
  expect(pressed()).toBe(tabStops()[0])

  const step = async (key: string) => {
    const from = tabStops()[0]!
    await act(async () => {
      from.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    })
  }

  await step('Home')
  expect(pressed()).toBe(sectors[0])
  expect(document.activeElement).toBe(sectors[0])

  await step('ArrowRight')
  expect(pressed()).toBe(sectors[1])
  expect(document.activeElement).toBe(sectors[1])
  expect(tabStops()).toHaveLength(1)

  await step('End')
  expect(pressed()).toBe(sectors[sectors.length - 1])
  expect(document.activeElement).toBe(sectors[sectors.length - 1])

  // The next arrow wraps back rather than stranding focus off the wheel.
  await step('ArrowRight')
  expect(pressed()).toBe(sectors[0])
  expect(document.activeElement).toBe(sectors[0])
})

test('a new wheel selection is announced, but the first one is not', async () => {
  await act(async () => {
    root.render(<WheelHarness />)
  })

  const status = container.querySelector<HTMLElement>('[role="status"]')
  expect(status).not.toBeNull()
  expect(status!.getAttribute('aria-atomic')).toBe('true')
  // The sector the wheel opens on is already on screen.
  expect(status!.textContent).toBe('')

  const aries = [...container.querySelectorAll<HTMLButtonElement>('.legend-item')].find((button) =>
    button.textContent?.includes('Aries'),
  )!
  await act(async () => {
    aries.click()
  })
  expect(status!.textContent).toBe('Selected: Aries sign.')

  const sectors = [...container.querySelectorAll<SVGGElement>('svg [role="button"]')]
  const house = sectors.find((sector) => sector.getAttribute('aria-label')?.startsWith('1st house'))!
  await act(async () => {
    house.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  expect(status!.textContent).toBe(`Selected: ${house.getAttribute('aria-label')}.`)

  const sun = sectors.find((sector) => sector.getAttribute('aria-label')?.startsWith('Sun in'))!
  await act(async () => {
    sun.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
  expect(status!.textContent).toMatch(/^Selected: Sun in /)
})

test('the birth form marks the field it rejected and says why there', async () => {
  await renderForm()
  const date = container.querySelector<HTMLInputElement>('input[type="date"]')!
  const time = container.querySelector<HTMLInputElement>('input[type="time"]')!
  const place = container.querySelector<HTMLInputElement>('.place-field input')!
  const toggle = [...container.querySelectorAll('button')].find(
    (button) => button.textContent === 'Enter coordinates instead',
  )!
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(toggle.getAttribute('aria-controls')).toBe('manual-coords')

  await submitForm()
  expect(date.getAttribute('aria-invalid')).toBe('true')
  expect(date.getAttribute('aria-describedby')).toBe('birth-date-error')
  const dateError = container.querySelector<HTMLElement>('#birth-date-error')
  expect(dateError).not.toBeNull()
  expect(dateError!.getAttribute('role')).toBe('alert')
  expect(dateError!.textContent).toBe('Choose a birth date.')
  // One announcement for validation, not also the form-level alert.
  expect(container.querySelector('.birth-form > .error')).toBeNull()

  await act(async () => setValue(date, '1990-05-17'))
  await submitForm()
  expect(date.getAttribute('aria-invalid')).toBeNull()
  expect(container.querySelector('#birth-date-error')).toBeNull()
  expect(time.getAttribute('aria-invalid')).toBe('true')
  expect(container.querySelector('#birth-time-error')!.textContent).toBe(
    'Enter a birth time, or tick “I don’t know my birth time”.',
  )

  await act(async () => setValue(time, '14:30'))
  await submitForm()
  expect(place.getAttribute('aria-invalid')).toBe('true')
  expect(place.getAttribute('aria-describedby')).toBe('place-error')
  expect(container.querySelector('#place-error')!.textContent).toBe(
    'Search for a birth place and pick a result.',
  )
})

test('the place search announces itself and its result', async () => {
  let release: () => void = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  globalThis.fetch = (async (raw: string | URL | Request) => {
    if (String(raw).startsWith('/api/places')) {
      await held
      return json({
        places: [
          { name: 'Lisbon', region: 'Lisboa', country: 'Portugal', lat: 38.7223, lon: -9.1393, tz: 'Europe/Lisbon' },
        ],
      })
    }
    throw new Error(`unexpected request ${String(raw)}`)
  }) as unknown as typeof fetch

  await renderForm()
  const place = container.querySelector<HTMLInputElement>('.place-field input')!
  await act(async () => {
    setValue(place, 'Lisbon')
    await new Promise((resolve) => setTimeout(resolve, 420))
  })

  const status = container.querySelector<HTMLElement>('[role="status"]')
  expect(status).not.toBeNull()
  expect(status!.textContent).toBe('Searching for places.')

  release()
  await flush()
  await flush()
  expect(status!.textContent).toBe('Found 1 place.')
  expect(container.querySelector('.place-list')).not.toBeNull()
})
