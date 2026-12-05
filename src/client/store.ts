import type { Profile, ProfileInput, ProgressState, Session } from '../shared/types'

const PROFILES_KEY = 'aster.profiles.v1'
const PROGRESS_KEY = 'aster.progress.v1'
const EMPTY: ProgressState = { lessons: {} }

export function canSync(session: Session | null): boolean {
  return Boolean(session?.user && session.database && session.mode !== 'setup')
}

const UNKNOWN_SESSION =
  'We could not check whether you are signed in. Try again in a moment.'

/**
 * A session is known once `/api/session` has answered. `null` means it has not
 * answered yet and `unavailable` means it failed; in both cases the reader may
 * be signed in, so this device's storage must not answer for their account.
 */
export function sessionKnown(session: Session | null): session is Session {
  return session !== null && session.mode !== 'unavailable'
}

type StorageLike = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Reached through globalThis so this module also compiles without DOM types. */
const storage = (): StorageLike | null =>
  (globalThis as unknown as { localStorage?: StorageLike }).localStorage ?? null

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = storage()?.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function writeJson(key: string, value: unknown) {
  try {
    storage()?.setItem(key, JSON.stringify(value))
  } catch {
    /* a full or blocked store should not break the page */
  }
}

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  })
  const body = (await response.json().catch(() => ({
    error: 'Could not reach the server.',
  }))) as T & { error?: string }
  if (!response.ok) throw new Error(body.error || 'The request failed.')
  return body
}

export function localProfiles(): Profile[] {
  return readJson<Profile[]>(PROFILES_KEY, []).sort((a, b) => b.createdAt - a.createdAt)
}

export function localProfileCount(): number {
  return readJson<Profile[]>(PROFILES_KEY, []).length
}

export async function listProfiles(session: Session | null): Promise<Profile[]> {
  // A failed account request is not the same as an empty account: let the
  // caller say so and offer a retry instead of substituting this device's copy.
  if (canSync(session)) {
    const result = await api<{ profiles: Profile[] }>('/api/profiles')
    return result.profiles
  }
  // An unanswered session may belong to a signed-in reader, so refusing is
  // safer than showing them an empty browser store as if it were their account.
  if (!sessionKnown(session)) throw new Error(UNKNOWN_SESSION)
  return localProfiles()
}

export async function getProfile(
  id: string,
  session: Session | null,
): Promise<Profile | null> {
  const profiles = await listProfiles(session)
  return profiles.find((profile) => profile.id === id) ?? null
}

async function saveProfile(
  input: ProfileInput,
  session: Session | null,
): Promise<Profile> {
  if (canSync(session)) {
    const result = await api<{ profile: Profile }>('/api/profiles', {
      method: 'POST',
      body: JSON.stringify(input),
    })
    return result.profile
  }
  // Never write to this browser while it is still unclear who the reader is:
  // a chart saved there would look lost on the next signed-in visit.
  if (!sessionKnown(session)) throw new Error(UNKNOWN_SESSION)
  const now = Date.now()
  const profile: Profile = {
    ...input,
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
  }
  writeJson(PROFILES_KEY, [profile, ...localProfiles()].slice(0, 50))
  return profile
}

async function updateProfile(
  id: string,
  input: ProfileInput,
  session: Session | null,
): Promise<Profile> {
  if (canSync(session)) {
    const result = await api<{ profile: Profile }>(`/api/profiles/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    })
    return result.profile
  }
  if (!sessionKnown(session)) throw new Error(UNKNOWN_SESSION)
  const existing = localProfiles().find((profile) => profile.id === id)
  if (!existing) throw new Error('That chart is not on this device.')
  const updated: Profile = { ...existing, ...input, updatedAt: Date.now() }
  writeJson(
    PROFILES_KEY,
    localProfiles().map((profile) => (profile.id === id ? updated : profile)),
  )
  return updated
}

export async function deleteProfile(id: string, session: Session | null): Promise<void> {
  if (canSync(session)) {
    await api(`/api/profiles/${id}`, { method: 'DELETE' })
    return
  }
  if (!sessionKnown(session)) throw new Error(UNKNOWN_SESSION)
  writeJson(
    PROFILES_KEY,
    localProfiles().filter((profile) => profile.id !== id),
  )
}

/**
 * Progress the account has not accepted yet, kept so a failed write can be
 * retried instead of disappearing when the page reloads.
 */
const PENDING_KEY = 'aster.pending-progress.v1'

function pendingProgress(): ProgressState | null {
  const value = readJson<ProgressState | null>(PENDING_KEY, null)
  return value && typeof value === 'object' && value.lessons ? value : null
}

/**
 * The pending copy covers only what the account has not taken, so it goes on
 * top: those are the steps this device would otherwise lose.
 */
function mergeProgress(
  base: ProgressState,
  over: ProgressState | null,
): ProgressState {
  return over ? { lessons: { ...base.lessons, ...over.lessons } } : base
}

/**
 * Sends progress to the account, carrying any earlier unsent step with it.
 * Returns null once the account has it, or the state still owed so the caller
 * can keep a local copy.
 */
async function pushProgress(progress: ProgressState): Promise<ProgressState | null> {
  const body = mergeProgress(progress, pendingProgress())
  try {
    await api('/api/progress', { method: 'PUT', body: JSON.stringify({ progress: body }) })
    writeJson(PENDING_KEY, null)
    return null
  } catch {
    writeJson(PENDING_KEY, body)
    return body
  }
}

export async function loadProgress(session: Session | null): Promise<ProgressState> {
  if (canSync(session)) {
    // A write that failed last time is retried before the account is read, so
    // the step reaches the server rather than being dropped on the next load.
    const pending = pendingProgress()
    if (pending) await pushProgress(pending)
    try {
      const result = await api<{ progress: ProgressState }>('/api/progress')
      // Anything the account still has not accepted stays visible, so a
      // second failed attempt cannot hide the step either.
      return mergeProgress(result.progress ?? EMPTY, pendingProgress())
    } catch {
      return mergeProgress(readJson<ProgressState>(PROGRESS_KEY, EMPTY), pendingProgress())
    }
  }
  if (!sessionKnown(session)) throw new Error(UNKNOWN_SESSION)
  return readJson<ProgressState>(PROGRESS_KEY, EMPTY)
}

export async function saveProgress(
  progress: ProgressState,
  session: Session | null,
): Promise<void> {
  if (canSync(session)) {
    const unsent = await pushProgress(progress)
    if (!unsent) return
    /* keep the step on this device so the next load or save can retry it */
    writeJson(PROGRESS_KEY, unsent)
    return
  }
  writeJson(PROGRESS_KEY, progress)
}

/**
 * The only exported way to write a chart. An open profile is updated in place
 * and a new one is created, so no caller can add a duplicate by choosing the
 * wrong function: there is nothing else to import.
 */
export function persistProfile(
  input: ProfileInput,
  profile: Profile | null,
  session: Session | null,
): Promise<Profile> {
  return profile ? updateProfile(profile.id, input, session) : saveProfile(input, session)
}

export type ImportResult = { imported: number; failed: boolean }

/** The chart fields the account accepts, plus the id an import must keep. */
function importBody(profile: Profile) {
  return {
    id: profile.id,
    label: profile.label,
    birthDate: profile.birthDate,
    birthTime: profile.birthTime,
    timeKnown: profile.timeKnown,
    placeLabel: profile.placeLabel,
    lat: profile.lat,
    lon: profile.lon,
    tz: profile.tz,
  }
}

/**
 * Copies a device chart into the account under its own id. Repeating the call
 * finds the chart already there instead of adding a second one, so a retry
 * after a partway failure cannot copy what already arrived.
 */
async function saveImportedProfile(profile: Profile): Promise<Profile> {
  const result = await api<{ profile: Profile }>('/api/profiles', {
    method: 'POST',
    body: JSON.stringify(importBody(profile)),
  })
  return result.profile
}

/**
 * Lessons are keyed by chart id, so an import that took a new id would strand
 * every step taken on this device. The id is kept, and this carries that
 * chart's steps into the account before the local copy goes.
 */
async function carryProgress(chartId: string, session: Session | null): Promise<void> {
  const local = readJson<ProgressState>(PROGRESS_KEY, EMPTY)
  const prefix = `${chartId}/`
  const mine = Object.entries(local.lessons).filter(([key]) => key.startsWith(prefix))
  if (mine.length === 0) return
  const moved: ProgressState = { lessons: Object.fromEntries(mine) }
  // A failed write is queued as pending by saveProgress and retried on the next
  // load, so a network blip here does not drop the steps.
  await saveProgress(mergeProgress(await loadProgress(session), moved), session)
  writeJson(PROGRESS_KEY, {
    lessons: Object.fromEntries(
      Object.entries(local.lessons).filter(([key]) => !key.startsWith(prefix)),
    ),
  })
}

/**
 * Moves the charts saved on this device into the signed-in account. Each chart
 * leaves this device as soon as the account has it, and its progress travels
 * with it, so a failure partway through leaves only the charts still owing —
 * a retry repeats the same ids rather than copying anything twice.
 */
export async function importLocalProfiles(session: Session | null): Promise<ImportResult> {
  if (!canSync(session)) return { imported: 0, failed: false }
  let imported = 0
  for (const profile of localProfiles()) {
    try {
      await saveImportedProfile(profile)
      // Before the local copy goes, so a failure here retries both steps.
      await carryProgress(profile.id, session)
      writeJson(
        PROFILES_KEY,
        localProfiles().filter((entry) => entry.id !== profile.id),
      )
      imported += 1
    } catch {
      return { imported, failed: true }
    }
  }
  return { imported, failed: false }
}
