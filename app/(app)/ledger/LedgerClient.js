'use client'

import { useState, useEffect, useTransition, useRef, useCallback, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from 'next/navigation'
import { isAuthRetryableFetchError } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'
import { createPageSnapshot, clearPageSnapshots } from '@/lib/pageSnapshot'
import { fetchLedgerRaw } from '@/lib/data/ledgerData'
import { noteAuthLost } from '@/lib/perf' // [perf]
import LedgerLoading from './loading'
import { togglePaid, bulkSetPaid, bulkDeleteExpenses } from '@/app/actions/expenses'
import { formatAmount, sumByCurrency, formatDate } from '@/lib/currency'
import { computeUnifiedTotal, getRateLines } from '@/lib/exchangeRates'
import AddExpenseForm from './AddExpenseForm'
import EditExpenseForm from './EditExpenseForm'
import ExpenseSheet from './ExpenseSheet'
import ExpenseDetailSheet from './ExpenseDetailSheet'
import LedgerHelpSheet from './LedgerHelpSheet'
import ConfirmSheet from '@/app/components/ConfirmSheet'
import Link from 'next/link'

// Category box colors for expense categories
const EXPENSE_CAT = {
  food:          { bg: 'var(--cat-food-bg)',     fg: 'var(--cat-food-fg)',     label: 'Food' },
  transport:     { bg: 'var(--cat-travel-bg)',   fg: 'var(--cat-travel-fg)',   label: 'Transport' },
  accommodation: { bg: 'var(--cat-movie-bg)',    fg: 'var(--cat-movie-fg)',    label: 'Accommodation' },
  shopping:      { bg: 'var(--cat-shopping-bg)', fg: 'var(--cat-shopping-fg)', label: 'Shopping' },
  other:         { bg: 'var(--cat-other-bg)',    fg: 'var(--cat-other-fg)',    label: 'Other' },
}

function CatBox({ category }) {
  const c = EXPENSE_CAT[category] ?? EXPENSE_CAT.other
  return (
    <div
      style={{
        width: 40,
        height: 40,
        borderRadius: 12,
        background: c.bg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <span
        style={{
          width: 16,
          height: 16,
          borderRadius: '50%',
          background: c.fg,
          display: 'block',
          opacity: 0.85,
        }}
      />
    </div>
  )
}

function CatChip({ category }) {
  const c = EXPENSE_CAT[category] ?? EXPENSE_CAT.other
  return (
    <span
      style={{
        background: c.bg,
        color: c.fg,
        fontSize: 10,
        fontWeight: 600,
        padding: '2px 7px',
        borderRadius: 5,
        letterSpacing: '0.02em',
      }}
    >
      {c.label}
    </span>
  )
}

function TotalsBadges({ expenses, baseCurrency, rates }) {
  const unpaid = expenses.filter(e => !e.is_paid)
  const totals = sumByCurrency(unpaid)
  const entries = Object.entries(totals).filter(([, v]) => v > 0)
  const unifiedTotal = computeUnifiedTotal(totals, baseCurrency, rates)
  const rateLines = getRateLines(baseCurrency, rates)

  if (entries.length === 0) {
    return <p style={{ fontSize: 13, color: 'var(--v2-t3)' }}>Nothing owed</p>
  }

  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {entries.map(([currency, amount]) => (
          <span
            key={currency}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              background: 'var(--v2-accentDim)',
              color: 'var(--v2-accent)',
              fontSize: 12,
              fontWeight: 600,
              padding: '4px 12px',
              borderRadius: 9999,
              border: '1px solid rgba(var(--v2-accentRgb), 0.27)',
            }}
          >
            {formatAmount(amount, currency)}
          </span>
        ))}
      </div>
      {rates && unifiedTotal !== null && unifiedTotal > 0 && (
        <p style={{ fontSize: 11, color: 'var(--v2-t3)', marginTop: 6 }}>
          ≈ {formatAmount(unifiedTotal, baseCurrency)} at current rates
        </p>
      )}
      {rates && rateLines.length > 0 && (
        <p style={{ fontSize: 11, color: 'var(--v2-t3)', marginTop: 3, lineHeight: 1.5 }}>
          {rateLines.join(' · ')}
        </p>
      )}
    </div>
  )
}

// Group an array of expenses by date (YYYY-MM-DD) into [{label, items}]
function groupByDate(expenses) {
  const groups = []
  let lastDate = null
  for (const e of expenses) {
    if (e.date !== lastDate) {
      groups.push({ date: e.date, label: formatDateLabel(e.date), items: [] })
      lastDate = e.date
    }
    groups[groups.length - 1].items.push(e)
  }
  return groups
}

function formatDateLabel(dateStr) {
  // dateStr is YYYY-MM-DD
  const today = new Date()
  const d = new Date(dateStr + 'T00:00:00')
  const todayStr = [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, '0'),
    String(today.getDate()).padStart(2, '0'),
  ].join('-')
  const yesterdayDate = new Date(today)
  yesterdayDate.setDate(today.getDate() - 1)
  const yesterdayStr = [
    yesterdayDate.getFullYear(),
    String(yesterdayDate.getMonth() + 1).padStart(2, '0'),
    String(yesterdayDate.getDate()).padStart(2, '0'),
  ].join('-')
  if (dateStr === todayStr) return 'Today'
  if (dateStr === yesterdayStr) return 'Yesterday'
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function ExpenseRow({ expense, onToggle, isPending, isSelecting, isSelected, onSelect, onOpen }) {
  const isPaid = expense.is_paid
  const muted = isPaid && !isSelected

  return (
    <div
      onClick={isSelecting ? () => onSelect(expense.id) : () => onOpen(expense.id)}
      className="expense-row-transition"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: isSelecting ? '10px 10px' : '10px 0',
        margin: isSelecting ? '0 -10px' : 0,
        borderRadius: isSelecting ? 12 : 0,
        background: isSelected ? 'var(--v2-accentDim)' : 'transparent',
        opacity: muted ? 0.45 : 1,
        cursor: 'pointer',
      }}
    >
      <CatBox category={expense.category} />

      <div style={{ flex: 1, minWidth: 0 }}>
        <p
          style={{
            fontSize: 14,
            fontWeight: 500,
            color: 'var(--v2-t1)',
            textDecoration: isPaid ? 'line-through' : 'none',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            marginBottom: 4,
          }}
        >
          {expense.name}
        </p>
        <CatChip category={expense.category} />
      </div>

      <div style={{ textAlign: 'right', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 10 }}>
        <div>
          <p
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: 'var(--v2-t1)',
              fontVariantNumeric: 'tabular-nums',
              marginBottom: isSelecting ? 0 : 6,
              textAlign: 'right',
            }}
          >
            {formatAmount(expense.amount, expense.currency)}
          </p>
          {!isSelecting && (
            <button
              onClick={(e) => { e.stopPropagation(); onToggle(expense.id) }}
              disabled={isPending}
              style={{
                height: 24,
                padding: '0 10px',
                borderRadius: 7,
                border: isPaid ? '1px solid var(--v2-border)' : '1px solid rgba(var(--v2-accentRgb), 0.53)',
                color: isPaid ? 'var(--v2-t3)' : 'var(--v2-accent)',
                background: isPaid ? 'transparent' : 'var(--v2-accentDim)',
                fontSize: 10,
                fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'inherit',
                transition: 'all 150ms',
              }}
            >
              {isPaid ? 'Undo' : 'Mark paid'}
            </button>
          )}
        </div>
        {isSelecting && (
          <div
            style={{
              width: 22,
              height: 22,
              borderRadius: '50%',
              border: `1.5px solid ${isSelected ? 'var(--v2-accent)' : 'var(--v2-border)'}`,
              background: isSelected ? 'var(--v2-accent)' : 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              transition: 'all 150ms',
            }}
          >
            {isSelected && (
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/**
 * /ledger is a static page (see page.js), so this component owns its data:
 *
 * - On mount it shows the last-seen ledger from the device (lib/pageSnapshot)
 *   immediately, or the skeleton on a first-ever open.
 * - It then checks the session and loads fresh data from the browser straight
 *   to Supabase (lib/data/ledgerData), and swaps it in. Realtime + tab focus
 *   keep it fresh while open.
 *
 * A fresh load must never undo an optimistic change. Every local change bumps
 * `epoch`, and every server action runs through `track()`, which counts it as
 * pending. A load whose rows may predate a local change (epoch moved, or an
 * action still in flight) is thrown away and redone once nothing is pending.
 */

const ledgerSnapshot = createPageSnapshot('ledger')
// Retry a failed fresh load (network / token refresh failure) a few times
// instead of waiting for the next app switch. The snapshot stays on screen.
const RETRY_DELAYS_MS = [2_000, 5_000, 15_000]

const subscribeNoop = () => () => {}
const serverSnapshot = () => null

export default function LedgerClient() {
  const router = useRouter()

  // null during prerender/hydration (no localStorage on the server), then the
  // stored value right after — no hydration mismatch.
  const snapshot = useSyncExternalStore(subscribeNoop, ledgerSnapshot.read, serverSnapshot)

  // Who/what from this session's fresh load: { userId, coupleId, profile, partner, rates }.
  const [fresh, setFresh] = useState(null)
  // The live expense list once anything has touched it; null → the snapshot's.
  const [localExpenses, setLocalExpenses] = useState(null)
  // Set once auth resolves; hides a snapshot that belongs to another account.
  const [sessionUserId, setSessionUserId] = useState(null)

  const epoch = useRef(0)
  const pending = useRef(0)
  const staleAfterPending = useRef(false)
  const loading = useRef(false)
  const rerun = useRef(false)
  const retryTimer = useRef(null)
  const retryCount = useRef(0)

  const load = useCallback(async () => {
    if (loading.current) {
      rerun.current = true
      return
    }
    loading.current = true
    let failed = false
    try {
      const supabase = createClient()
      // Local cookie read; only touches the network when the access token has
      // expired and needs refreshing (about once a day).
      const { data: { session }, error } = await supabase.auth.getSession()
      if (!session) {
        // Offline / Supabase unreachable: keep showing the snapshot.
        if (error && isAuthRetryableFetchError(error)) {
          failed = true
          return
        }
        noteAuthLost('ledger', error) // [perf]
        clearPageSnapshots()
        router.replace('/login')
        return
      }
      const user = session.user
      setSessionUserId(user.id)

      let coupleId = user.user_metadata?.couple_id ?? null
      if (!coupleId) {
        const { data: row } = await supabase.from('users').select('couple_id').eq('id', user.id).single()
        coupleId = row?.couple_id ?? null
      }
      if (!coupleId) {
        router.replace('/onboarding')
        return
      }

      const startEpoch = epoch.current
      const raw = await fetchLedgerRaw(supabase, { userId: user.id, coupleId })
      if (!raw.profile?.couple_id) {
        router.replace('/onboarding')
        return
      }
      // Keep the last good rates if the rates endpoint had nothing this time.
      const rates = raw.rates ?? ledgerSnapshot.read()?.rates ?? null

      setFresh({ userId: user.id, coupleId, profile: raw.profile, partner: raw.partner, rates })
      if (pending.current > 0) {
        // An action is still saving; these rows may not include it yet.
        staleAfterPending.current = true
      } else if (epoch.current !== startEpoch) {
        // Something changed locally while loading; these rows may predate it.
        rerun.current = true
      } else {
        setLocalExpenses(raw.expenses)
      }
    } catch (err) {
      // Network or query failure: keep whatever is on screen.
      console.error('[ledger] refresh failed:', err)
      failed = true
    } finally {
      loading.current = false
      clearTimeout(retryTimer.current)
      if (rerun.current) {
        rerun.current = false
        load()
      } else if (!failed) {
        retryCount.current = 0
      } else if (retryCount.current < RETRY_DELAYS_MS.length) {
        retryTimer.current = setTimeout(load, RETRY_DELAYS_MS[retryCount.current++])
      }
    }
  }, [router])

  // Initial load.
  useEffect(() => {
    load()
    return () => clearTimeout(retryTimer.current)
  }, [load])

  // Backstop for missed realtime events: refresh on return to the app.
  useEffect(() => {
    let last = Date.now()
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - last < 30_000) return
      last = Date.now()
      load()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [load])

  // Every local change to the list goes through here (optimistic updates,
  // rollbacks, add/edit results, realtime events).
  const setExpenses = useCallback(update => {
    epoch.current++
    setLocalExpenses(prev => {
      const base = prev ?? ledgerSnapshot.read()?.expenses ?? []
      return typeof update === 'function' ? update(base) : update
    })
  }, [])

  // Wrap every server action call: `await track(togglePaid(id))`.
  const track = useCallback(async promise => {
    pending.current++
    epoch.current++
    try {
      return await promise
    } finally {
      pending.current--
      epoch.current++
      if (pending.current === 0 && staleAfterPending.current) {
        staleAfterPending.current = false
        load()
      }
    }
  }, [load])

  // Never show another account's data, e.g. after switching users.
  const snapshotOk = !!snapshot && (!sessionUserId || snapshot.userId === sessionUserId)
  const meta = fresh ?? (snapshotOk ? snapshot : null)
  const expenses = localExpenses ?? (snapshotOk ? snapshot.expenses : null)
  const ready = !!meta && !!expenses

  // Keep the device snapshot in step with what is on screen, so leaving and
  // coming back never flashes a pre-change state. Only once this session's
  // user is known.
  useEffect(() => {
    if (!fresh || !localExpenses) return
    ledgerSnapshot.write({ v: 1, ...fresh, expenses: localExpenses, savedAt: Date.now() })
  }, [fresh, localExpenses])

  if (!ready) return <LedgerLoading />

  return (
    <LedgerView
      expenses={expenses}
      setExpenses={setExpenses}
      track={track}
      currentUserId={meta.userId}
      currentUserName={meta.profile?.name}
      partnerId={meta.partner?.id ?? null}
      partnerName={meta.partner?.name ?? 'your partner'}
      coupleId={meta.coupleId}
      baseCurrency={meta.profile?.base_currency ?? 'IDR'}
      rates={meta.rates ?? null}
    />
  )
}

function LedgerView({
  expenses,
  setExpenses,
  track,
  currentUserId,
  currentUserName,
  partnerId,
  partnerName,
  coupleId,
  baseCurrency,
  rates,
}) {
  const [activeTab, setActiveTab] = useState('owe_me')
  const [tabAnimClass, setTabAnimClass] = useState('')
  const prevTabRef = useRef('owe_me')
  const [showForm, setShowForm] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [isPending, startTransition] = useTransition()

  const [isSelecting, setIsSelecting] = useState(false)
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [deleteIds, setDeleteIds] = useState(null)
  const [isDeleting, startDeleteTransition] = useTransition()
  const [bulkError, setBulkError] = useState(null)

  // Detail / edit sheets hold an id — the row is read live from `expenses`
  const [detailId, setDetailId] = useState(null)
  const [editId, setEditId] = useState(null)
  const [isSheetClosing, setIsSheetClosing] = useState(false)

  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel('expenses-' + coupleId)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, (payload) => {
        // DELETE: payload.new is {} (not null) and, under RLS, payload.old
        // carries only the id — so there is no couple_id to check. Dropping an
        // id we do not hold is a no-op.
        if (payload.eventType === 'DELETE') {
          const id = payload.old?.id
          setExpenses(prev => prev.some(e => e.id === id) ? prev.filter(e => e.id !== id) : prev)
          return
        }
        if (payload.new?.couple_id !== coupleId) return
        if (payload.eventType === 'INSERT') {
          setExpenses(prev => prev.some(e => e.id === payload.new.id) ? prev : [payload.new, ...prev])
        } else if (payload.eventType === 'UPDATE') {
          setExpenses(prev => prev.map(e => e.id === payload.new.id ? payload.new : e))
        }
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [coupleId, setExpenses])

  function handleClose() {
    setIsClosing(true)
    setTimeout(() => { setShowForm(false); setIsClosing(false) }, 220)
  }

  function handleAddSuccess(row) {
    if (row) setExpenses(prev => prev.some(e => e.id === row.id) ? prev : [row, ...prev])
    handleClose()
  }

  function handleTabChange(tabKey) {
    const tabOrder = ['owe_me', 'i_owe']
    const newIndex = tabOrder.indexOf(tabKey)
    const prevIndex = tabOrder.indexOf(prevTabRef.current)
    setTabAnimClass(newIndex > prevIndex ? 'animate-tab-right' : 'animate-tab-left')
    prevTabRef.current = tabKey
    setActiveTab(tabKey)
    setSelectedIds(new Set())
  }

  function handleToggle(expenseId) {
    setBulkError(null)
    setExpenses(prev => prev.map(e => e.id === expenseId ? { ...e, is_paid: !e.is_paid } : e))
    startTransition(async () => {
      const result = await track(togglePaid(expenseId))
      if (result?.error) {
        setExpenses(prev => prev.map(e => e.id === expenseId ? { ...e, is_paid: !e.is_paid } : e))
        setBulkError('Something went wrong. Please try again.')
      }
    })
  }

  function handleSelect(id) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  function handleStartSelecting() { setIsSelecting(true); setSelectedIds(new Set()) }
  function handleCancelSelecting() { setIsSelecting(false); setSelectedIds(new Set()) }

  function handleBulkMarkPaid() {
    const ids = visibleExpenses.filter(e => selectedIds.has(e.id) && !e.is_paid).map(e => e.id)
    if (ids.length === 0) return
    setBulkError(null)
    setExpenses(prev => prev.map(e => ids.includes(e.id) ? { ...e, is_paid: true } : e))
    setIsSelecting(false); setSelectedIds(new Set())
    startTransition(async () => {
      const result = await track(bulkSetPaid(ids, true))
      if (result?.error) {
        setExpenses(prev => prev.map(e => ids.includes(e.id) ? { ...e, is_paid: false } : e))
        setBulkError('Something went wrong. Please try again.')
      }
    })
  }

  function handleBulkUndo() {
    const ids = visibleExpenses.filter(e => selectedIds.has(e.id) && e.is_paid).map(e => e.id)
    if (ids.length === 0) return
    setBulkError(null)
    setExpenses(prev => prev.map(e => ids.includes(e.id) ? { ...e, is_paid: false } : e))
    setIsSelecting(false); setSelectedIds(new Set())
    startTransition(async () => {
      const result = await track(bulkSetPaid(ids, false))
      if (result?.error) {
        setExpenses(prev => prev.map(e => ids.includes(e.id) ? { ...e, is_paid: true } : e))
        setBulkError('Something went wrong. Please try again.')
      }
    })
  }

  function handleOpenDetail(id) { setDetailId(id); setIsSheetClosing(false) }

  function closeSheets() {
    setIsSheetClosing(true)
    setTimeout(() => {
      setDetailId(null)
      setEditId(null)
      setIsSheetClosing(false)
    }, 220)
  }

  function handleEditFromDetail() {
    setEditId(detailId)
    setDetailId(null)
  }

  function handleEditSuccess(row) {
    if (row) setExpenses(prev => prev.map(e => e.id === row.id ? row : e))
    closeSheets()
  }

  function handleStartEditSelected() {
    const [id] = [...selectedIds]
    if (!id) return
    setIsSelecting(false)
    setSelectedIds(new Set())
    setIsSheetClosing(false)
    setEditId(id)
  }

  function handleDeleteFromDetail() {
    const id = detailId
    setDetailId(null)
    setDeleteIds([id])
  }

  function handleToggleFromDetail() {
    handleToggle(detailId)
  }

  function handleBulkDelete() { if (selectedIds.size > 0) setDeleteIds([...selectedIds]) }

  function handleConfirmDelete() {
    const ids = deleteIds ?? []
    setBulkError(null)
    const removed = expenses.filter(e => ids.includes(e.id))
    setDeleteIds(null)
    setExpenses(prev => prev.filter(e => !ids.includes(e.id)))
    setIsSelecting(false); setSelectedIds(new Set())
    startDeleteTransition(async () => {
      const result = await track(bulkDeleteExpenses(ids))
      if (result?.error) {
        setExpenses(prev => [...removed, ...prev])
        setBulkError('Something went wrong. Please try again.')
      }
    })
  }

  const theyOweMe = expenses.filter(e => e.paid_by_user_id === currentUserId)
  const iOweThem = expenses.filter(e => e.paid_by_user_id === partnerId)
  const activeList = activeTab === 'owe_me' ? theyOweMe : iOweThem

  const unpaidSorted = [...activeList]
    .filter(e => !e.is_paid)
    .sort((a, b) => new Date(b.date) - new Date(a.date) || new Date(b.created_at) - new Date(a.created_at))

  const paidSorted = [...activeList]
    .filter(e => e.is_paid)
    .sort((a, b) => new Date(b.date) - new Date(a.date) || new Date(b.created_at) - new Date(a.created_at))

  const PAID_PREVIEW_LIMIT = 5
  const paidPreview = paidSorted.slice(0, PAID_PREVIEW_LIMIT)
  const hasMorePaid = paidSorted.length > PAID_PREVIEW_LIMIT

  const visibleExpenses = [...unpaidSorted, ...paidPreview]
  const hasSelectedUnpaid = visibleExpenses.some(e => selectedIds.has(e.id) && !e.is_paid)
  const hasSelectedPaid = visibleExpenses.some(e => selectedIds.has(e.id) && e.is_paid)
  const unpaidCount = expenses.filter(e => !e.is_paid).length

  const detailExpense = detailId ? expenses.find(e => e.id === detailId) : null
  const editExpense = editId ? expenses.find(e => e.id === editId) : null

  // Group visible expenses by date for rendering
  const unpaidGroups = groupByDate(unpaidSorted)
  const paidGroups = groupByDate(paidPreview)

  const totalLabel = activeTab === 'owe_me' ? `${partnerName} owes you` : `You owe ${partnerName}`
  const tabLabels = {
    owe_me: `${partnerName} owes me`,
    i_owe: `I owe ${partnerName}`,
  }

  return (
    <>
      <div style={{ paddingBottom: isSelecting ? 150 : 24 }}>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 18 }}>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 700, color: 'var(--v2-t1)', letterSpacing: '-0.4px', lineHeight: 1.2 }}>
              Ledger
            </h1>
            <p style={{ fontSize: 13, color: 'var(--v2-t3)', marginTop: 3 }}>
              {unpaidCount > 0 ? `${unpaidCount} unsettled` : 'All settled up ✓'}
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {/* Info button */}
            <button
              onClick={() => setShowHelp(true)}
              aria-label="Ledger tips"
              disabled={isSelecting || showForm}
              style={{
                width: 30, height: 30, borderRadius: 9,
                border: '1px solid var(--v2-border)',
                background: 'var(--v2-surface)',
                cursor: (isSelecting || showForm) ? 'not-allowed' : 'pointer',
                opacity: (isSelecting || showForm) ? 0.4 : 1,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--v2-t2)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
            </button>
            {/* Select/Cancel button */}
            {(unpaidSorted.length > 0 || paidPreview.length > 0) && (
              <button
                onClick={isSelecting ? handleCancelSelecting : handleStartSelecting}
                aria-label={isSelecting ? 'Cancel selection' : 'Select items'}
                disabled={showHelp || showForm}
                style={{
                  width: 30, height: 30, borderRadius: 9,
                  border: `1px solid ${isSelecting ? 'rgba(var(--v2-accentRgb), 0.4)' : 'var(--v2-border)'}`,
                  background: isSelecting ? 'var(--v2-accentDim)' : 'var(--v2-surface)',
                  cursor: (showHelp || showForm) ? 'not-allowed' : 'pointer',
                  opacity: (showHelp || showForm) ? 0.4 : 1,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0,
                  transition: 'all 150ms',
                }}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={isSelecting ? 'var(--v2-accent)' : 'var(--v2-t2)'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4 12.5-12.5z" />
                </svg>
              </button>
            )}
            {/* Add button */}
            <button
              onClick={() => setShowForm(true)}
              disabled={isSelecting || showHelp}
              style={{
                display: 'flex', alignItems: 'center', gap: 5,
                height: 30, padding: '0 11px 0 9px',
                background: 'var(--v2-accent)', color: 'white',
                borderRadius: 9, border: 'none',
                fontSize: 12.5, fontWeight: 600,
                fontFamily: 'inherit',
                cursor: (isSelecting || showHelp) ? 'not-allowed' : 'pointer',
                opacity: (isSelecting || showHelp) ? 0.4 : 1,
                flexShrink: 0,
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                <line x1="12" y1="5" x2="12" y2="19" />
                <line x1="5" y1="12" x2="19" y2="12" />
              </svg>
              Add
            </button>
          </div>
        </div>

        {bulkError && (
          <div
            style={{
              fontSize: 13, color: 'var(--v2-accent)',
              background: 'var(--v2-accentDim)', border: '1px solid rgba(var(--v2-accentRgb), 0.27)',
              padding: '10px 14px', borderRadius: 12, marginBottom: 14,
            }}
          >
            {bulkError}
          </div>
        )}

        {/* Balance summary */}
        <div
          style={{
            background: 'var(--v2-surface)',
            borderRadius: 20,
            padding: '16px 18px',
            border: '1px solid var(--v2-border)',
            marginBottom: 14,
          }}
        >
          <p
            style={{
              fontSize: 11, color: 'var(--v2-t3)', fontWeight: 700,
              textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: 10,
            }}
          >
            {totalLabel}
          </p>
          <TotalsBadges expenses={activeList} baseCurrency={baseCurrency} rates={rates} />
        </div>

        {/* Tab switcher */}
        <div
          key={activeTab + '-tabs'}
          style={{
            display: 'flex',
            background: 'var(--v2-surface)',
            borderRadius: 14,
            padding: 4,
            gap: 4,
            border: '1px solid var(--v2-border)',
            marginBottom: 8,
          }}
        >
          {(['owe_me', 'i_owe']).map(key => (
            <button
              key={key}
              onClick={() => handleTabChange(key)}
              style={{
                flex: 1, height: 36, borderRadius: 10, border: 'none',
                background: activeTab === key ? 'var(--v2-accentDim)' : 'transparent',
                color: activeTab === key ? 'var(--v2-accent)' : 'var(--v2-t3)',
                fontSize: 13, fontWeight: activeTab === key ? 600 : 400,
                cursor: 'pointer', fontFamily: 'inherit', transition: 'all 150ms',
              }}
            >
              {tabLabels[key]}
            </button>
          ))}
        </div>

        {/* Expense list — date grouped */}
        <div key={activeTab} className={tabAnimClass}>
          {visibleExpenses.length === 0 ? (
            <div style={{ padding: '60px 0', textAlign: 'center' }}>
              <p style={{ fontSize: 32, marginBottom: 12 }}>🧾</p>
              <p style={{ fontSize: 15, fontWeight: 600, color: 'var(--v2-t2)', marginBottom: 6 }}>
                Nothing here yet
              </p>
              <p style={{ fontSize: 13, color: 'var(--v2-t3)' }}>Tap Add to log an expense</p>
            </div>
          ) : (
            <>
              {/* Unpaid groups */}
              {unpaidGroups.map((group, gi) => (
                <div key={`u-${gi}`} style={{ marginTop: 20 }}>
                  <p
                    style={{
                      fontSize: 11, fontWeight: 700,
                      textTransform: 'uppercase', letterSpacing: '0.1em',
                      color: 'var(--v2-t3)', marginBottom: 8,
                    }}
                  >
                    {group.label}
                  </p>
                  {group.items.map((expense, i) => (
                    <div key={expense.id}>
                      <ExpenseRow
                        expense={expense}
                        onToggle={handleToggle}
                        isPending={isPending}
                        isSelecting={isSelecting}
                        isSelected={selectedIds.has(expense.id)}
                        onSelect={handleSelect}
                        onOpen={handleOpenDetail}
                      />
                      {!isSelecting && i < group.items.length - 1 && (
                        <div style={{ height: 1, background: 'var(--v2-divider)', margin: '0' }} />
                      )}
                    </div>
                  ))}
                </div>
              ))}

              {/* Paid groups */}
              {paidGroups.length > 0 && (
                <>
                  {paidGroups.map((group, gi) => (
                    <div key={`p-${gi}`} style={{ marginTop: 20 }}>
                      <p
                        style={{
                          fontSize: 11, fontWeight: 700,
                          textTransform: 'uppercase', letterSpacing: '0.1em',
                          color: 'var(--v2-t3)', marginBottom: 8,
                        }}
                      >
                        {group.label}
                      </p>
                      {group.items.map((expense, i) => (
                        <div key={expense.id}>
                          <ExpenseRow
                            expense={expense}
                            onToggle={handleToggle}
                            isPending={isPending}
                            isSelecting={isSelecting}
                            isSelected={selectedIds.has(expense.id)}
                            onSelect={handleSelect}
                            onOpen={handleOpenDetail}
                          />
                          {!isSelecting && i < group.items.length - 1 && (
                            <div style={{ height: 1, background: 'var(--v2-divider)' }} />
                          )}
                        </div>
                      ))}
                    </div>
                  ))}

                </>
              )}
            </>
          )}
        </div>

        {/* Settled-up CTA — entry to PaidExpensesScreen */}
        {!isSelecting && paidSorted.length > 0 && (
          <div style={{ paddingTop: 12 }}>
            <Link
              href={`/ledger/paid?tab=${activeTab}`}
              style={{
                display: 'flex', alignItems: 'center', gap: 12,
                width: '100%',
                background: 'var(--v2-surface)',
                border: '1px solid var(--v2-border)',
                borderRadius: 14,
                padding: '12px 14px',
                textDecoration: 'none',
              }}
            >
              <div
                style={{
                  width: 34, height: 34, borderRadius: 10,
                  background: 'rgba(74, 167, 87, 0.18)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--v2-green)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <p style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--v2-t1)' }}>
                  Settled up · {paidSorted.length}
                </p>
                <p style={{ fontSize: 11.5, color: 'var(--v2-t3)', marginTop: 2 }}>
                  Expenses you’ve marked paid
                </p>
              </div>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--v2-t3)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </Link>
          </div>
        )}

      </div>

      {/* Floating bulk action bar */}
      {isSelecting && typeof document !== 'undefined' && createPortal(
        <div
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            zIndex: 30,
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          <div
            className="max-w-lg mx-auto"
            style={{ padding: '0 12px 80px' }}
          >
            {selectedIds.size > 0 ? (
              <div
                style={{
                  background: 'var(--v2-cardHigh)',
                  border: '1px solid var(--v2-border)',
                  borderRadius: 16,
                  padding: '8px 8px 8px 14px',
                  display: 'flex', alignItems: 'center', gap: 8,
                  boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--v2-t1)', flex: 1 }}>
                  {selectedIds.size} selected
                </span>
                <button
                  onClick={handleBulkDelete}
                  disabled={isDeleting}
                  style={{
                    height: 32, padding: '0 12px', borderRadius: 9,
                    border: '1px solid var(--v2-border)', background: 'transparent',
                    color: 'var(--v2-t1)', fontSize: 12.5, fontWeight: 600,
                    fontFamily: 'inherit', cursor: 'pointer',
                  }}
                >
                  {isDeleting ? 'Deleting…' : 'Delete'}
                </button>
                {selectedIds.size === 1 && (
                  <button
                    onClick={handleStartEditSelected}
                    style={{
                      height: 32, padding: '0 12px', borderRadius: 9,
                      border: '1px solid var(--v2-border)', background: 'transparent',
                      color: 'var(--v2-t1)', fontSize: 12.5, fontWeight: 600,
                      fontFamily: 'inherit', cursor: 'pointer',
                    }}
                  >
                    Edit
                  </button>
                )}
                {hasSelectedUnpaid && !hasSelectedPaid && (
                  <button
                    onClick={handleBulkMarkPaid}
                    disabled={isPending}
                    style={{
                      height: 32, padding: '0 12px', borderRadius: 9, border: 'none',
                      background: 'var(--v2-accent)', color: 'white',
                      fontSize: 12.5, fontWeight: 600,
                      fontFamily: 'inherit', cursor: 'pointer',
                    }}
                  >
                    Mark paid
                  </button>
                )}
                {hasSelectedPaid && !hasSelectedUnpaid && (
                  <button
                    onClick={handleBulkUndo}
                    disabled={isPending}
                    style={{
                      height: 32, padding: '0 12px', borderRadius: 9, border: 'none',
                      background: 'var(--v2-accent)', color: 'white',
                      fontSize: 12.5, fontWeight: 600,
                      fontFamily: 'inherit', cursor: 'pointer',
                    }}
                  >
                    Undo paid
                  </button>
                )}
              </div>
            ) : (
              <div
                style={{
                  background: 'var(--v2-cardHigh)',
                  border: '1px solid var(--v2-border)',
                  borderRadius: 16,
                  padding: '10px 14px',
                  display: 'flex', alignItems: 'center', gap: 10,
                  boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
                }}
              >
                <span style={{ fontSize: 13, color: 'var(--v2-t2)', flex: 1 }}>Tap items to select</span>
                <button
                  onClick={handleCancelSelecting}
                  style={{
                    height: 28, padding: '0 12px', borderRadius: 8,
                    border: '1px solid var(--v2-border)', background: 'transparent',
                    color: 'var(--v2-t2)', fontSize: 12, fontWeight: 600,
                    fontFamily: 'inherit', cursor: 'pointer',
                  }}
                >
                  Done
                </button>
              </div>
            )}
          </div>
        </div>,
        document.body
      )}

      {/* Delete confirmation */}
      {deleteIds && typeof document !== 'undefined' && createPortal(
        <ConfirmSheet
          message={`Delete ${deleteIds.length} expense${deleteIds.length === 1 ? '' : 's'}? This can't be undone.`}
          confirmLabel="Delete"
          onConfirm={handleConfirmDelete}
          onCancel={() => setDeleteIds(null)}
        />,
        document.body
      )}

      {/* Expense detail sheet */}
      {detailExpense && (
        <ExpenseDetailSheet
          expense={detailExpense}
          currentUserId={currentUserId}
          currentUserName={currentUserName}
          partnerName={partnerName}
          isClosing={isSheetClosing}
          onClose={closeSheets}
          onEdit={handleEditFromDetail}
          onToggle={handleToggleFromDetail}
          onDelete={handleDeleteFromDetail}
        />
      )}

      {/* Edit expense sheet */}
      {editExpense && (
        <ExpenseSheet title="Edit expense" isClosing={isSheetClosing} onClose={closeSheets}>
          <EditExpenseForm
            expense={editExpense}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            partnerName={partnerName}
            onSuccess={handleEditSuccess}
          />
        </ExpenseSheet>
      )}

      {/* Help sheet */}
      <LedgerHelpSheet isOpen={showHelp} onClose={() => setShowHelp(false)} baseCurrency={baseCurrency} />

      {/* Add expense sheet */}
      {showForm && (
        <div className="fixed inset-0 z-30 flex flex-col justify-end">
          <div
            className={`absolute inset-0 ${isClosing ? 'animate-fade-out' : 'animate-fade-in'}`}
            style={{ background: 'rgba(var(--v2-overlayBase), 0.70)' }}
            onClick={handleClose}
          />
          <div
            className={`relative max-h-[92vh] overflow-y-auto ${isClosing ? 'animate-slide-down' : 'animate-slide-up'}`}
            style={{
              background: 'var(--v2-card)',
              borderRadius: '24px 24px 0 0',
              padding: '10px 20px 26px',
            }}
          >
            <div style={{ width: 36, height: 3, borderRadius: 9999, background: 'var(--v2-border)', margin: '0 auto 14px' }} />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <span style={{ fontSize: 17, fontWeight: 600, color: 'var(--v2-t1)' }}>Add expense</span>
              <button
                onClick={handleClose}
                style={{ background: 'none', border: 'none', color: 'var(--v2-t3)', cursor: 'pointer', padding: 4 }}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <line x1="18" y1="6" x2="6" y2="18" />
                  <line x1="6" y1="6" x2="18" y2="18" />
                </svg>
              </button>
            </div>
            <AddExpenseForm
              currentUserName={currentUserName}
              partnerId={partnerId}
              partnerName={partnerName}
              onSuccess={handleAddSuccess}
              onCancel={handleClose}
            />
          </div>
        </div>
      )}
    </>
  )
}
