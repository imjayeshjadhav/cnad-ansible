import { expect, test } from '@playwright/test'

const USERNAME = process.env.E2E_ADMIN_USERNAME ?? 'admin'
const PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'admin123'

test('an admin signs in, manages a course and exports enrollments', async ({ page }) => {
  const code = `QAE-${String(Date.now()).slice(-3)}` // codes are 2–4 letters, a dash, 3 digits

  // Guard: admin pages need a session
  await page.goto('/admin/courses')
  await expect(page).toHaveURL(/\/admin\/login/)

  await page.getByLabel('Username').fill(USERNAME)
  await page.getByLabel('Password').fill('definitely-wrong')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Incorrect username or password.')).toBeVisible()

  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('heading', { name: 'Courses' })).toBeVisible()

  // Add
  await page.getByRole('button', { name: 'Add course' }).click()
  const sheet = page.getByRole('dialog', { name: 'Add a course' })
  await sheet.getByLabel('Code', { exact: true }).fill(code)
  await sheet.getByLabel('Title', { exact: true }).fill('End-to-end Testing')
  await sheet.getByLabel('Description', { exact: true }).fill('Created by the Playwright suite.')
  await sheet.getByLabel('Category', { exact: true }).fill('DevOps')
  await sheet.getByLabel('Instructor', { exact: true }).fill('Prof. Playwright')
  await sheet.getByRole('button', { name: 'Add course' }).click()
  await expect(page.getByText('Course added')).toBeVisible()

  // It is in the public catalogue
  await page.goto(`/?q=${code}`)
  await expect(page.getByRole('link', { name: new RegExp(code) })).toBeVisible()

  // Edit
  await page.goto('/admin/courses')
  await page.getByLabel('Search courses').fill(code)
  await page.getByRole('button', { name: `Edit ${code}` }).click()
  await page.getByRole('dialog').getByLabel('Title', { exact: true }).fill('End-to-end Testing, revised')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Course updated')).toBeVisible()
  await expect(page.getByRole('cell', { name: /End-to-end Testing, revised/ })).toBeVisible()

  // Delete (with confirmation)
  await page.getByRole('button', { name: `Delete ${code}` }).click()
  await page.getByRole('dialog', { name: `Delete ${code}?` }).getByRole('button', { name: 'Delete course' }).click()
  await expect(page.getByText('Course deleted')).toBeVisible()
  await expect(page.getByText('No courses match')).toBeVisible()

  // Export. Playwright's own download handling raises a TargetClosedError at browser shutdown
  // (reproduced with Edge on Windows), so record what the app asks the browser to save instead:
  // the file name and the CSV text itself. This checks the content the server produced.
  await page.getByRole('link', { name: 'Enrollments', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Enrollments' })).toBeVisible()
  await page.evaluate(() => {
    const w = window as unknown as { __saved: { name: string; blob?: Blob }[]; __blob?: Blob }
    w.__saved = []
    const create = URL.createObjectURL.bind(URL)
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      w.__blob = blob as Blob
      return create(blob)
    }
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      w.__saved.push({ name: this.download, blob: w.__blob }) // swallow the click: no real download
    }
  })
  await page.getByRole('button', { name: 'Export CSV' }).click()
  await expect(page.getByText('Enrollments exported')).toBeVisible()
  const saved = await page.evaluate(async () => {
    const w = window as unknown as { __saved: { name: string; blob?: Blob }[] }
    const [file] = w.__saved
    return { count: w.__saved.length, name: file.name, text: await file.blob!.text() }
  })
  expect(saved.count).toBe(1)
  expect(saved.name).toMatch(/^learnhub-enrollments-\d{4}-\d{2}-\d{2}\.csv$/)
  const lines = saved.text.split(/\r?\n/).filter(Boolean) // the csv module ends lines with \r\n
  expect(lines[0]).toBe(
    'enrollment_id,enrollment_date,status,student_name,student_email,course_code,course_title,category',
  )
  expect(lines.length).toBeGreaterThan(1) // header plus at least one enrollment

  // Overview shows live health from the readiness probe
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByText('System health')).toBeVisible()
  await expect(page.getByText('Ready', { exact: true })).toBeVisible()

  // Sign out
  await page.getByRole('button', { name: /Sign out/ }).click()
  await expect(page).toHaveURL(/\/admin\/login/)
  await expect(page.getByRole('heading', { name: 'Sign in to admin' })).toBeVisible()
  await page.waitForLoadState('networkidle') // let the sign-in page finish loading before the browser closes
})
