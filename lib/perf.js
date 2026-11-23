// [perf] TEMPORARY launch-time instrumentation. Remove together with
// app/components/PerfBeacon.js, app/api/vitals/route.js, the [perf] lines in
// proxy.js and dashboard/DashboardClient.js, the timed() calls in
// lib/data/dashboardData.js, and the perf_logs table.

// Module scope lives as long as the function instance — a fresh value here
// means this request paid for a cold start.
const bootedAt = Date.now()
let requests = 0

/** { cold, ageMs } for the current function instance. */
export function instanceInfo() {
  requests += 1
  return { cold: requests === 1, ageMs: Date.now() - bootedAt }
}

/** Wall-clock ms. Wrapped so server components can call it without tripping
 *  the react-hooks/purity lint (a server render runs once — no instability). */
export const perfNow = () => Date.now()

/**
 * Resolve `promise` (or a thenable, e.g. a Supabase query builder) and record
 * how long it took into `sink[label]`.
 */
export function timed(label, promise, sink) {
  const start = Date.now()
  return Promise.resolve(promise).then(value => {
    sink[label] = Date.now() - start
    return value
  })
}

// [perf] Why did the browser find no session? Koko was signed out twice in
// Nov 2026 while the server still held a valid, unrevoked session, so the
// phone dropped its own copy. Record what the client saw at that moment; the
// next PerfBeacon report (after logging back in) carries it to perf_logs.
const AUTH_LOST_KEY = 'ourverse-auth-lost'

export function noteAuthLost(where, error) {
  try {
    const sbCookies = document.cookie
      .split('; ')
      .map(c => c.split('=')[0])
      .filter(n => n.startsWith('sb-')) // names only, never values
    localStorage.setItem(AUTH_LOST_KEY, JSON.stringify({
      at: new Date().toISOString(),
      where,
      error: error ? { name: error.name, message: error.message, status: error.status ?? null, code: error.code ?? null } : null,
      sbCookies,
      online: navigator.onLine,
    }))
  } catch {}
}

export function takeAuthLost() {
  try {
    const raw = localStorage.getItem(AUTH_LOST_KEY)
    if (!raw) return null
    localStorage.removeItem(AUTH_LOST_KEY)
    return JSON.parse(raw)
  } catch {
    return null
  }
}
