'use client'

import { useState, useEffect, useTransition } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { bulkUndoDone, bulkDeleteMemories } from '@/app/actions/bucket'
import ConfirmSheet from '@/app/components/ConfirmSheet'
import MemoriesHelpSheet from './MemoriesHelpSheet'
import AddMemoryForm from './AddMemoryForm'
import { useTheme } from '@/app/ThemeProvider'

const CAT_PALETTE = {
  restaurant: { lightBg: '#FCE3DC', lightFg: '#B83820', darkBg: 'var(--v2-accentDim)', darkFg: 'var(--v2-accent)', label: 'Restaurant' },
  travel:     { lightBg: '#DDE9F5', lightFg: '#2E6FA8', darkBg: 'var(--v2-blueBg)', darkFg: 'var(--v2-blue)', label: 'Travel'     },
  activity:   { lightBg: '#DCEDC4', lightFg: '#527C24', darkBg: '#162404', darkFg: 'var(--v2-green)', label: 'Activity'   },
  movie:      { lightBg: '#ECE0F8', lightFg: '#6F3DAB', darkBg: '#271A36', darkFg: '#C084FC', label: 'Movie'      },
  other:      { lightBg: '#EEEEEE', lightFg: '#555555', darkBg: '#222222', darkFg: '#9CA3AF', label: 'Other'      },
}

function catPair(key, isDark) {
  const c = CAT_PALETTE[key] ?? CAT_PALETTE.other
  return { bg: isDark ? c.darkBg : c.lightBg, fg: isDark ? c.darkFg : c.lightFg, label: c.label }
}

function formatMemoryDate(iso) {
  if (!iso) return ''
  const d = new Date(iso + 'T00:00:00')
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
}

// ── MemoryCard ───────────────────────────────────────────────────────────────

function AuthorChip({ name, isMe }) {
  const color = isMe ? 'var(--v2-accent)' : 'var(--v2-pink)'
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        fontSize: 10, fontWeight: 600, color,
        whiteSpace: 'nowrap', minWidth: 0,
        overflow: 'hidden', textOverflow: 'ellipsis',
      }}
    >
      <span style={{ width: 5, height: 5, borderRadius: '50%', background: color, flexShrink: 0 }} />
      {name}
    </span>
  )
}

function MemoryCard({ memory, isSelecting, isSelected, onToggleSelect, isDark, currentUserId, currentUserName, partnerName }) {
  const hasAuthor = !!memory.added_by_user_id
  const isMe = hasAuthor && memory.added_by_user_id === currentUserId
  const authorName = hasAuthor ? (isMe ? (currentUserName || 'You') : (partnerName || 'Partner')) : null
  const c = catPair(memory.category, isDark)
  const accent = isDark ? 'var(--v2-accent)' : '#D8513E'
  const accentDim = isDark ? 'var(--v2-accentDim)' : '#FCE3DC'
  const innerBg = isDark
    ? (isSelected ? 'rgba(0,0,0,0.18)' : 'rgba(0,0,0,0.22)')
    : (isSelected ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.4)')

  return (
    <div
      onClick={isSelecting ? () => onToggleSelect(memory.id) : undefined}
      className={`rounded-2xl p-1 flex flex-col overflow-hidden transition-colors duration-150 ${isSelecting ? 'cursor-pointer' : ''}`}
      style={{
        background: isSelected ? accentDim : c.bg,
        border: `1px solid ${isSelected ? `${accent}88` : `${c.fg}22`}`,
      }}
    >
      <div className="flex items-center gap-1.5 px-2.5 py-2">
        {isSelecting ? (
          <div
            className="w-3.5 h-3.5 rounded-full flex items-center justify-center flex-shrink-0 transition-all"
            style={{
              border: `1.5px solid ${isSelected ? accent : `${c.fg}88`}`,
              background: isSelected ? accent : 'transparent',
            }}
          >
            {isSelected && (
              <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            )}
          </div>
        ) : (
          <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background: c.fg }} />
        )}
        <span
          className="text-[9.5px] font-bold uppercase tracking-[0.08em] whitespace-nowrap"
          style={{ color: c.fg }}
        >
          {c.label}
        </span>
      </div>

      <div
        className="rounded-xl px-3 pt-[11px] pb-2.5 flex flex-col gap-1.5"
        style={{ background: innerBg, minHeight: 78 }}
      >
        <p className="text-[14px] font-semibold leading-[1.3] text-[#2A1810] dark:text-[#FAF3F1]">
          {memory.name}
        </p>
        {memory.note && (
          <p
            className="text-[11px] italic leading-[1.4] flex-1"
            style={{ color: isDark ? 'var(--v2-t2)' : '#7A5C4E', opacity: 0.85 }}
          >
            “{memory.note}”
          </p>
        )}
        <div
          className="flex items-center justify-between gap-1.5"
          style={{ marginTop: memory.note ? 2 : 'auto' }}
        >
          {authorName ? <AuthorChip name={authorName} isMe={isMe} /> : <span />}
          <span
            className="inline-flex items-center gap-1 text-[10px] font-semibold tabular-nums flex-shrink-0"
            style={{ color: c.fg, opacity: 0.7 }}
          >
            <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="20 6 9 17 4 12" />
            </svg>
            {formatMemoryDate(memory.date)}
          </span>
        </div>
      </div>
    </div>
  )
}

// ── IconBtn ──────────────────────────────────────────────────────────────────

function IconBtn({ onClick, active, ariaLabel, isDark, disabled, children }) {
  const accent = isDark ? 'var(--v2-accent)' : '#D8513E'
  const accentDim = isDark ? 'var(--v2-accentDim)' : '#FCE3DC'
  return (
    <button
      onClick={onClick}
      aria-label={ariaLabel}
      disabled={disabled}
      className="w-[30px] h-[30px] rounded-[9px] flex items-center justify-center transition-all flex-shrink-0"
      style={{
        border: `1px solid ${active ? `${accent}66` : (isDark ? 'var(--v2-border)' : '#ECDFD2')}`,
        background: active ? accentDim : (isDark ? 'var(--v2-surface)' : '#F8F2EB'),
        color: active ? accent : (isDark ? 'var(--v2-t2)' : '#7A5C4E'),
        opacity: disabled ? 0.4 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
      }}
    >
      {children}
    </button>
  )
}

// ── Main ────────────────────────────────────────────────────────────────────

export default function MemoriesClient({ initialMemories, coupleId, currentUserId, currentUserName, partnerName }) {
  const { theme } = useTheme()
  const isDark = theme === 'dark'

  const [memories, setMemories] = useState(initialMemories)
  const [isSelecting, setIsSelecting] = useState(false)
  const [selectedIds, setSelectedIds] = useState(new Set())
  const [, startTransition] = useTransition()
  const [, startDeleteTransition] = useTransition()
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [showHelp, setShowHelp] = useState(false)
  const [showAddForm, setShowAddForm] = useState(false)
  const [bulkError, setBulkError] = useState(null)

  // Realtime
  useEffect(() => {
    const supabase = createClient()
    const channel = supabase
      .channel('memories-' + coupleId)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'memories' },
        (payload) => {
          // DELETE: payload.new is {} (not null) and, under RLS, payload.old
          // carries only the id — no couple_id to check. Drop it by id.
          if (payload.eventType === 'DELETE') {
            setMemories(prev => prev.filter(m => m.id !== payload.old?.id))
            return
          }
          if (payload.new?.couple_id !== coupleId) return
          if (payload.eventType === 'INSERT') {
            setMemories(prev =>
              prev.some(m => m.id === payload.new.id) ? prev : [payload.new, ...prev]
            )
          } else if (payload.eventType === 'UPDATE') {
            setMemories(prev => prev.map(m => m.id === payload.new.id ? payload.new : m))
          }
        }
      )
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [coupleId])

  function handleSelect(id) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  function exitSelectMode() {
    setIsSelecting(false)
    setSelectedIds(new Set())
  }

  // Memories with origin='direct' have no plan/bucket to return to. Block move.
  const selectedMemories = memories.filter(m => selectedIds.has(m.id))
  const directSelected   = selectedMemories.filter(m => m.origin === 'direct')
  const hasDirect        = directSelected.length > 0
  const allDirect        = hasDirect && directSelected.length === selectedMemories.length
  const moveDisabled     = hasDirect

  function handleMoveToBucket() {
    const ids = [...selectedIds]
    if (ids.length === 0) return
    if (moveDisabled) return
    setBulkError(null)
    const removed = memories.filter(m => ids.includes(m.id))
    setMemories(prev => prev.filter(m => !ids.includes(m.id)))
    exitSelectMode()
    startTransition(async () => {
      const result = await bulkUndoDone(ids)
      if (result?.error) {
        setMemories(prev => [...removed, ...prev])
        setBulkError('Something went wrong. Please try again.')
      }
    })
  }

  function handleConfirmDelete() {
    const ids = [...selectedIds]
    if (ids.length === 0) return
    setBulkError(null)
    const removed = memories.filter(m => ids.includes(m.id))
    setShowDeleteConfirm(false)
    setMemories(prev => prev.filter(m => !ids.includes(m.id)))
    exitSelectMode()
    startDeleteTransition(async () => {
      const result = await bulkDeleteMemories(ids)
      if (result?.error) {
        setMemories(prev => [...removed, ...prev])
        setBulkError('Something went wrong. Please try again.')
      }
    })
  }

  return (
    <>
      <div>
        {/* ── Back pill ──────────────────────────────────────────────── */}
        <div style={{ marginBottom: 14 }}>
          <Link
            href="/bucket"
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 4,
              height: 28, padding: '0 11px 0 6px',
              borderRadius: 9999,
              background: 'var(--v2-surface)',
              border: '1px solid var(--v2-border)',
              color: 'var(--v2-t2)',
              fontSize: 12.5, fontWeight: 500,
              textDecoration: 'none',
            }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Bucket list
          </Link>
        </div>

        {/* ── Header ─────────────────────────────────────────────────── */}
        <div className="flex items-start gap-2.5 mb-5">
          <div className="flex-1 min-w-0">
            <h1 className="text-[24px] font-bold leading-tight tracking-[-0.4px] text-[#2A1810] dark:text-[#FAF3F1]">
              Memories
            </h1>
            <p className="text-[13px] mt-[3px] text-[#B19A8B] dark:text-[#7A5848]">
              {memories.length} {memories.length === 1 ? 'thing' : 'things'} you’ve done together
            </p>
          </div>
          <div className="flex items-center gap-1.5 mt-1 flex-shrink-0">
            <IconBtn
              onClick={() => setShowHelp(true)}
              ariaLabel="Memories tips"
              active={false}
              isDark={isDark}
              disabled={isSelecting || showAddForm}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="16" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12.01" y2="8" />
              </svg>
            </IconBtn>
            <IconBtn
              onClick={() => isSelecting ? exitSelectMode() : setIsSelecting(true)}
              ariaLabel={isSelecting ? 'Exit select mode' : 'Select memories'}
              active={isSelecting}
              isDark={isDark}
              disabled={showHelp || showAddForm}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4 12.5-12.5z" />
              </svg>
            </IconBtn>
            <button
              onClick={() => setShowAddForm(true)}
              disabled={isSelecting || showHelp}
              className="flex items-center gap-[5px] h-[30px] pl-[9px] pr-[11px] rounded-[9px] bg-[#D8513E] dark:bg-[#E8675A] text-white text-[12.5px] font-semibold cursor-pointer flex-shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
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
          <div className="text-sm text-[#D8513E] dark:text-[#F0907F] bg-[#FCE3DC] dark:bg-[#3D1E18] border border-[#ECDFD2] dark:border-[#3A2418] px-4 py-3 rounded-xl mb-4">
            {bulkError}
          </div>
        )}

        {memories.length === 0 ? (
          <div className="py-14 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#FCE3DC] dark:bg-[#3D1E18] flex items-center justify-center mx-auto mb-3">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="#D8513E" className="dark:fill-[#E8675A]" aria-hidden="true">
                <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
              </svg>
            </div>
            <p className="text-[15px] font-semibold mb-2 text-[#2A1810] dark:text-[#FAF3F1]">No memories yet</p>
            <p className="text-[13px] mb-5 leading-relaxed text-[#7A5C4E] dark:text-[#C89080]">
              Mark bucket list items as done to create your first memory together
            </p>
            <Link
              href="/bucket"
              className="inline-block h-10 px-5 rounded-xl bg-[#D8513E] dark:bg-[#E8675A] hover:bg-[#C04830] dark:hover:bg-[#D45849] text-white text-sm font-medium leading-10 transition-colors"
            >
              Go to bucket list
            </Link>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {memories.map(m => (
              <MemoryCard
                key={m.id}
                memory={m}
                isSelecting={isSelecting}
                isSelected={selectedIds.has(m.id)}
                onToggleSelect={handleSelect}
                isDark={isDark}
                currentUserId={currentUserId}
                currentUserName={currentUserName}
                partnerName={partnerName}
              />
            ))}
          </div>
        )}

        <div className="h-4" />
      </div>

      {/* ── Floating bulk-action bar ───────────────────────────────── */}
      {isSelecting && typeof document !== 'undefined' && createPortal(
        <div
          style={{
            position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 30,
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          <div className="max-w-lg mx-auto" style={{ padding: '0 12px 80px' }}>
            {selectedIds.size > 0 ? (
              <div
                style={{
                  background: 'var(--v2-cardHigh)', border: '1px solid var(--v2-border)',
                  borderRadius: 16, padding: '10px 10px 10px 14px',
                  display: 'flex', flexDirection: 'column', gap: 6,
                  boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--v2-t1)', flex: 1 }}>
                    {selectedIds.size} selected
                  </span>
                  <button
                    onClick={() => setShowDeleteConfirm(true)}
                    style={{
                      height: 32, padding: '0 12px', borderRadius: 9,
                      border: '1px solid var(--v2-border)', background: 'transparent',
                      color: 'var(--v2-t1)', fontSize: 12.5, fontWeight: 600,
                      fontFamily: 'inherit', cursor: 'pointer',
                    }}
                  >
                    Delete
                  </button>
                  {!allDirect && (
                    <button
                      onClick={handleMoveToBucket}
                      disabled={moveDisabled}
                      style={{
                        height: 32, padding: '0 12px', borderRadius: 9, border: 'none',
                        background: moveDisabled ? 'var(--v2-border)' : 'var(--v2-accent)',
                        color: moveDisabled ? 'var(--v2-t3)' : 'white',
                        fontSize: 12.5, fontWeight: 600,
                        fontFamily: 'inherit',
                        cursor: moveDisabled ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Move to bucket
                    </button>
                  )}
                </div>
                {allDirect && (
                  <p style={{ fontSize: 11, color: 'var(--v2-t2)', lineHeight: 1.4 }}>
                    Logged directly — can’t move to bucket.
                  </p>
                )}
                {hasDirect && !allDirect && (
                  <p style={{ fontSize: 11, color: 'var(--v2-t2)', lineHeight: 1.4 }}>
                    {directSelected.length === 1
                      ? `“${directSelected[0].name}” was logged directly and can’t move to bucket.`
                      : `${directSelected.length} selected items were logged directly and can’t move to bucket.`}
                  </p>
                )}
              </div>
            ) : (
              <div
                style={{
                  background: 'var(--v2-cardHigh)', border: '1px solid var(--v2-border)',
                  borderRadius: 16, padding: '10px 14px',
                  display: 'flex', alignItems: 'center', gap: 10,
                  boxShadow: '0 10px 30px rgba(0,0,0,0.55)',
                }}
              >
                <span style={{ fontSize: 13, color: 'var(--v2-t2)', flex: 1 }}>Tap items to select</span>
                <button
                  onClick={exitSelectMode}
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

      {/* ── Delete confirm ───────────────────────────────────────────── */}
      {showDeleteConfirm && typeof document !== 'undefined' && createPortal(
        <ConfirmSheet
          message={`Delete ${selectedIds.size} memor${selectedIds.size === 1 ? 'y' : 'ies'}? This can't be undone.`}
          confirmLabel="Delete"
          onConfirm={handleConfirmDelete}
          onCancel={() => setShowDeleteConfirm(false)}
        />,
        document.body
      )}

      {/* ── Add memory form ──────────────────────────────────────────── */}
      {showAddForm && typeof document !== 'undefined' && createPortal(
        <AddMemoryForm
          onSuccess={(row) => {
            if (row) setMemories(prev => prev.some(m => m.id === row.id) ? prev : [row, ...prev])
            setShowAddForm(false)
          }}
          onCancel={() => setShowAddForm(false)}
        />,
        document.body
      )}

      {/* ── Help sheet ───────────────────────────────────────────────── */}
      <MemoriesHelpSheet isOpen={showHelp} onClose={() => setShowHelp(false)} />
    </>
  )
}
