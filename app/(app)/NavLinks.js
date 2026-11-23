'use client'

import { useEffect } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'

function HomeIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9.5L12 3l9 6.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5z" />
      <polyline points="9 21 9 12 15 12 15 21" />
    </svg>
  )
}

function ReceiptIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 3 2V2l-3 2-3-2-3 2-3-2-3 2-3-2z" />
      <line x1="9" y1="9" x2="15" y2="9" />
      <line x1="9" y1="13" x2="15" y2="13" />
    </svg>
  )
}

function ChecklistIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="11" y1="5" x2="22" y2="5" />
      <line x1="11" y1="12" x2="22" y2="12" />
      <line x1="11" y1="19" x2="22" y2="19" />
      <polyline points="3 5 5 7 8 3" />
      <polyline points="3 12 5 14 8 10" />
      <polyline points="3 19 5 21 8 17" />
    </svg>
  )
}

function CartIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="20" r="1.5" />
      <circle cx="18" cy="20" r="1.5" />
      <path d="M2 3h2.5l2.2 11.2a1.5 1.5 0 0 0 1.5 1.2h8.9a1.5 1.5 0 0 0 1.5-1.2L21 7H5.2" />
    </svg>
  )
}

function CalendarIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  )
}

function UserIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
      <circle cx="12" cy="7" r="4" />
    </svg>
  )
}

const tabs = [
  { href: '/dashboard',  label: 'Home',     Icon: HomeIcon     },
  { href: '/ledger',     label: 'Ledger',   Icon: ReceiptIcon  },
  { href: '/bucket',     label: 'Bucket',   Icon: ChecklistIcon },
  { href: '/shopping',   label: 'Shop',     Icon: CartIcon     },
  { href: '/calendar',   label: 'Calendar', Icon: CalendarIcon },
  { href: '/profile',    label: 'Profile',  Icon: UserIcon     },
]

export default function NavLinks() {
  const pathname = usePathname()
  const router = useRouter()

  // Prefetch the tabs only once the browser's Supabase session is settled.
  // Since /dashboard skips proxy.js, an expired access token is refreshed by
  // the browser client on launch. Auto-prefetching on mount would race that:
  // each prefetch would hit proxy.js with the old refresh token and refresh it
  // again, and a cold start could push that past the reuse window (60s), which
  // revokes the session. Waiting for getSession() means prefetches carry the
  // refreshed cookie. They also wake the server in the background, so the
  // first tab switch is less likely to hit a cold start.
  // Runs once per page load — the layout persists across navigations.
  useEffect(() => {
    let cancelled = false
    createClient().auth.getSession().finally(() => {
      if (cancelled) return
      for (const { href, disabled } of tabs) {
        if (!disabled) router.prefetch(href)
      }
    })
    return () => { cancelled = true }
  }, [router])

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 z-20 bg-[#F8F2EB] dark:bg-[#1A1210] border-t border-[#ECDFD2] dark:border-[#2E1E1A]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="max-w-lg mx-auto flex items-center justify-around h-16 px-2">
        {tabs.map(({ href, label, Icon, disabled }) => {
          const active = !disabled && (pathname === href || (href !== '/dashboard' && pathname.startsWith(href + '/')))
          return (
            <Link
              key={href}
              href={disabled ? '#' : href}
              prefetch={false}
              onClick={disabled ? e => e.preventDefault() : undefined}
              className={`flex flex-col items-center gap-0.5 min-w-[44px] min-h-[44px] justify-center relative px-2.5 py-1
                          ${disabled ? 'opacity-30 cursor-not-allowed pointer-events-none' : ''}`}
            >
              {active && (
                <span className="absolute inset-0 rounded-xl bg-[#D8513E]/10 dark:bg-[#E8675A]/10" aria-hidden="true" />
              )}
              <span className={`relative transition-colors duration-200 ${active ? 'text-[#D8513E] dark:text-[#E8675A]' : 'text-[#7A5C4E] dark:text-[#C49080]'}`}>
                <Icon />
              </span>
              <span className={`relative text-[10px] font-medium tracking-wide transition-colors duration-200 ${active ? 'text-[#D8513E] dark:text-[#E8675A]' : 'text-[#7A5C4E] dark:text-[#C49080]'}`}>
                {label}
              </span>
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
