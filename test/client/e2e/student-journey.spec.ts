import { expect, test } from '@playwright/test'

test('a student finds a course, enrolls and sees it in My learning', async ({ page }, testInfo) => {
  const email = `e2e.${testInfo.project.name}.${Date.now()}@mitaoe.ac.in`

  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Find your next course' })).toBeVisible()
  await expect(page.getByText(/Served by/)).toBeVisible()

  // Search narrows the catalogue
  await page.getByLabel('Search courses').fill('kubernetes')
  await expect(page.getByText('1 course match your filters')).toBeVisible()
  await page.getByRole('link', { name: /Containers and Kubernetes/ }).click()

  // Enroll
  await expect(page.getByRole('heading', { level: 1, name: 'Containers and Kubernetes' })).toBeVisible()
  await page.getByLabel('Full name').fill('End To End')
  await page.getByLabel('University email').fill(email)
  await page.getByRole('button', { name: 'Enroll in course' }).click()
  await expect(page.getByRole('heading', { name: "You're enrolled" })).toBeVisible()

  // The same enrollment again is refused by the server
  await page.reload()
  await page.getByLabel('Full name').fill('End To End')
  await page.getByLabel('University email').fill(email)
  await page.getByRole('button', { name: 'Enroll in course' }).click()
  await expect(page.getByRole('alert')).toContainText('already enrolled')

  // My learning lists it
  await page.goto(`/my-learning?email=${encodeURIComponent(email)}`)
  await expect(page.getByRole('heading', { name: 'End To End' })).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: 'Containers and Kubernetes' })).toBeVisible()
})

test('the page never scrolls sideways', async ({ page }) => {
  for (const path of ['/', '/courses/1', '/my-learning']) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `horizontal overflow on ${path}`).toBeLessThanOrEqual(0)
  }
})
