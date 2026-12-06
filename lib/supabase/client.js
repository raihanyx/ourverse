import { createBrowserClient } from '@supabase/ssr'

// Upper bound for any single browser → Supabase HTTP request (auth, queries).
//
// WHY: supabase-js sets no timeout on fetch, and every call on the client
// (getSession, every query, realtime auth) waits behind one auth lock. When
// the token refresh request stalls — seen on the iOS PWA after it resumes, a
// dead pooled connection that never answers — the lock is held forever:
// the dashboard never loads (daily question stuck on the skeleton), the
// ledger never refreshes, and only a page that goes through proxy.js (which
// refreshes the session server-side) unsticks it.
//
// With a timeout the stalled request fails as AuthRetryableFetchError, auth-js
// retries it on a new request (within its 30s window, under the 60s refresh
// token reuse interval), and callers keep the on-device snapshot on failure.
const REQUEST_TIMEOUT_MS = 8_000

function fetchWithTimeout(input, init = {}) {
  const controller = new AbortController()
  const timer = setTimeout(
    () => controller.abort(new DOMException('Request timed out', 'TimeoutError')),
    REQUEST_TIMEOUT_MS,
  )
  const outer = init.signal
  if (outer) {
    if (outer.aborted) controller.abort(outer.reason)
    else outer.addEventListener('abort', () => controller.abort(outer.reason), { once: true })
  }
  // Bound only the wait for response headers (the stall seen in practice).
  // Aborting mid-body could hit auth-js's error-body parse, which reports a
  // non-retryable error and signs the user out.
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer))
}

let client = null

export function createClient() {
  if (client) return client
  client = createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { global: { fetch: fetchWithTimeout } }
  )
  return client
}

/**
 * Wait (bounded) for the browser session to be current before calling a
 * server action.
 *
 * On a day the access token has expired, the browser refreshes it on launch.
 * A server action sent before that finishes carries the expired cookie, so the
 * server refreshes the same refresh token in parallel — a race that can stall
 * the action or, past the reuse interval, revoke the session. Normally this
 * resolves in ~1ms (a cookie read).
 */
export function settleSession(maxWaitMs = 10_000) {
  return Promise.race([
    createClient().auth.getSession().catch(() => null),
    new Promise(resolve => setTimeout(resolve, maxWaitMs)),
  ])
}
