import { expect, test } from '@playwright/test'

// A DOM test can assert focus as a property of the document. Only a browser
// proves the Tab order and the focus a route change really lands on.
test('the skip link and a route change move focus to the page', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('main#main-content')).toBeVisible()

  // The first Tab stop is the skip link, not something in the header.
  await page.keyboard.press('Tab')
  const skip = page.locator('a.skip-link:focus')
  await expect(skip).toHaveText('Skip to content')
  await expect(skip).toHaveAttribute('href', '#main-content')

  // Enter on it lands focus on the main region, past the header.
  await page.keyboard.press('Enter')
  await expect(page.locator('#main-content')).toBeFocused()

  // A route change replaces the page, so its heading takes focus.
  await page.getByRole('link', { name: 'Profiles' }).click()
  const heading = page.locator('main h1')
  await expect(heading).toBeFocused()
  await expect(heading).toHaveText('Your charts')
  await expect(heading).toHaveAttribute('tabindex', '-1')
})
