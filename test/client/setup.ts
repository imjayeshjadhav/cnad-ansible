import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { server } from './handlers'

// The first visit to an admin page lazy-loads that page and the chart library
configure({ asyncUtilTimeout: 3000 })

// Browser APIs jsdom does not provide
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= ResizeObserverStub as unknown as typeof ResizeObserver
window.matchMedia ??= ((query: string) => ({
  matches: query.includes('reduce'), // behave like "reduced motion": count-ups snap to the value
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as typeof window.matchMedia
window.scrollTo = () => {}
Element.prototype.scrollIntoView ??= () => {}
Element.prototype.hasPointerCapture ??= () => false
Element.prototype.releasePointerCapture ??= () => {}

// Any request without a handler is a test bug
beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' })
  // jsdom replaces AbortSignal with its own class, which Node's fetch rejects.
  // Real browsers are unaffected; in tests, drop the signal before MSW sees the request.
  const interceptedFetch = globalThis.fetch
  globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) =>
    interceptedFetch(input, init ? { ...init, signal: undefined } : init)
})
afterEach(() => {
  server.resetHandlers()
  cleanup()
  sessionStorage.clear()
})
afterAll(() => server.close())
