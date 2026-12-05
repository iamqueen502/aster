import { afterEach, beforeEach, expect, test } from 'bun:test'
import type { Profile, ProgressState, Session } from '../src/shared/types'
import { importLocalProfiles, localProfileCount } from '../src/client/store'

// Moving this device's charts into an account is the one path that can run
// halfway: some charts land, then a request fails. These checks pin down what
// a retry does — nothing twice, and no lesson progress left behind.

const signedIn: Session = { user: { sub: 'alice' }, mode: 'freebuff', database: true }

const profile = (id: string): Profile => ({
  id,
  label: `Chart ${id}`,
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

/** What the account holds, and the id whose create should fail. */
let account: Profile[]
let progress: ProgressState
let refuse: string | null
let storage: Map<string, string>
const realFetch = globalThis.fetch

beforeEach(() => {
  account = []
  progress = { lessons: {} }
  refuse = null
  storage = new Map()
  ;(globalThis as unknown as { localStorage: unknown }).localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      storage.set(key, value)
    },
  }
  globalThis.fetch = (async (raw: string | URL | Request, init?: RequestInit) => {
    const url = String(raw)
    const method = (init?.method ?? 'GET').toUpperCase()
    if (url === '/api/profiles' && method === 'POST') {
      const body = JSON.parse(String(init?.body)) as Profile
      if (body.id === refuse) return json({ error: 'Service unavailable.' }, 503)
      // The account keeps a chart by id, so the same id is not a second copy.
      const found = account.find((entry) => entry.id === body.id)
      if (found) return json({ profile: found })
      const saved = { ...body, createdAt: 1, updatedAt: 1 }
      account = [saved, ...account]
      return json({ profile: saved }, 201)
    }
    if (url === '/api/profiles' && method === 'GET') return json({ profiles: account })
    if (url === '/api/progress' && method === 'PUT') {
      progress = (JSON.parse(String(init!.body)) as { progress: ProgressState }).progress
      return json({ progress })
    }
    if (url === '/api/progress') return json({ progress })
    throw new Error(`unexpected request ${method} ${url}`)
  }) as unknown as typeof fetch
})

afterEach(() => {
  globalThis.fetch = realFetch
})

const seedProfiles = (profiles: Profile[]) =>
  storage.set('aster.profiles.v1', JSON.stringify(profiles))

const seedProgress = (state: ProgressState) =>
  storage.set('aster.progress.v1', JSON.stringify(state))

const stored = () => JSON.parse(storage.get('aster.profiles.v1') ?? '[]') as Profile[]

const localProgress = () =>
  JSON.parse(storage.get('aster.progress.v1') ?? '{"lessons":{}}') as ProgressState

test('a failure partway leaves only the unsent charts, and a retry adds no copy', async () => {
  seedProfiles([profile('chart-a'), profile('chart-b'), profile('chart-c')])
  refuse = 'chart-c'

  expect(await importLocalProfiles(signedIn)).toEqual({ imported: 2, failed: true })
  expect(account.map((entry) => entry.id).sort()).toEqual(['chart-a', 'chart-b'])
  // The two that landed are no longer on this device, so nothing sends again.
  expect(stored().map((entry) => entry.id)).toEqual(['chart-c'])

  refuse = null
  expect(await importLocalProfiles(signedIn)).toEqual({ imported: 1, failed: false })
  expect(account.map((entry) => entry.id).sort()).toEqual(['chart-a', 'chart-b', 'chart-c'])
  expect(new Set(account.map((entry) => entry.id)).size).toBe(3)
  expect(localProfileCount()).toBe(0)
})

test('an imported chart keeps its id, so its lesson progress follows it', async () => {
  seedProfiles([profile('chart-a')])
  seedProgress({
    lessons: {
      'chart-a/signs': { step: 2, done: false },
      'chart-b/signs': { step: 1, done: true },
    },
  })

  expect(await importLocalProfiles(signedIn)).toEqual({ imported: 1, failed: false })

  expect(account.map((entry) => entry.id)).toEqual(['chart-a'])
  // Progress is keyed by chart id; the id did not change, so the step applies.
  expect(progress.lessons['chart-a/signs']).toEqual({ step: 2, done: false })
  // A chart that has not been imported keeps its steps here for when it is.
  expect(progress.lessons['chart-b/signs']).toBeUndefined()
  expect(localProgress().lessons).toEqual({ 'chart-b/signs': { step: 1, done: true } })

  // Nothing left to import, and the step is still the one the reader reached.
  expect(await importLocalProfiles(signedIn)).toEqual({ imported: 0, failed: false })
  expect(progress.lessons['chart-a/signs']).toEqual({ step: 2, done: false })
})
