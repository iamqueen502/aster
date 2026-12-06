import { expect, test } from '@playwright/test'

// The import is covered by unit tests with a stubbed fetch. Only a browser
// proves the button, the request it sends and the report the page shows agree.
const chartId = '6f1d2c4a-1c6b-4f7e-9a51-2c0d3b7e8a44'
const label = 'Bring-over check'

test('the button brings this device’s chart and its lesson step into the account', async ({
  page,
}) => {
  // Seed once, before the app runs, so the reload after the import does not put
  // the chart back on this device.
  await page.addInitScript(
    ({ chartId, label }) => {
      if (localStorage.getItem('aster.e2e.seeded') === '1') return
      localStorage.setItem('aster.e2e.seeded', '1')
      localStorage.setItem(
        'aster.profiles.v1',
        JSON.stringify([
          {
            id: chartId,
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
          },
        ]),
      )
      localStorage.setItem(
        'aster.progress.v1',
        JSON.stringify({ lessons: { [`${chartId}/signs`]: { step: 2, done: false } } }),
      )
    },
    { chartId, label },
  )

  await page.goto('/profiles')
  const notice = page.locator('.notice.import')
  await expect(notice).toContainText('1 chart saved on this device before you signed in.')
  await notice.getByRole('button', { name: 'Bring them into my account' }).click()

  // The page reports what arrived, the chart is listed once, and nothing is
  // left waiting to be brought over.
  await expect(
    page.locator('p.notice').filter({ hasText: 'Brought 1 chart into your account.' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { name: label })).toHaveCount(1)
  await expect(notice).toHaveCount(0)
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('aster.profiles.v1')))
    .toBe('[]')

  // The import kept the chart's id, so the step taken on this device is in the
  // account rather than stranded under an id the server replaced.
  const saved = await page.evaluate(async () => {
    const response = await fetch('/api/progress')
    return (await response.json()) as { progress: { lessons: Record<string, unknown> } }
  })
  expect(saved.progress.lessons[`${chartId}/signs`]).toEqual({ step: 2, done: false })

  // Landing on the same chart id again neither duplicates the row nor offers
  // the import once more, which is what made a retry safe to advertise.
  await page.reload()
  await expect(page.getByRole('heading', { name: label })).toHaveCount(1)
  await expect(notice).toHaveCount(0)
})
