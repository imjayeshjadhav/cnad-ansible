import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Activity, BookOpen, Database, ExternalLink, LayoutDashboard, LogOut, Menu, Network, Users, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { clearSession, getSession } from '@/lib/auth'
import { cn } from '@/lib/utils'
import { StatusBadge } from './StatusBadge'
import { Wordmark } from './Wordmark'

const nav = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/admin/courses', label: 'Courses', icon: BookOpen, end: false },
  { to: '/admin/enrollments', label: 'Enrollments', icon: Users, end: false },
  { to: '/admin/monitoring', label: 'Monitoring', icon: Activity, end: false },
  { to: '/admin/load-balancing', label: 'Load balancing', icon: Network, end: false },
  { to: '/admin/database', label: 'Database', icon: Database, end: false },
]

function SidebarContent({ onSignOut }: { onSignOut: () => void }) {
  const session = getSession()
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-5 pt-6 pb-8">
        <Wordmark tone="chalk" />
        <p className="mt-1 pl-[38px] text-xs text-chalk/60">Administration</p>
      </div>
      <nav aria-label="Admin" className="flex min-h-0 flex-col gap-1 overflow-y-auto px-3">
        {nav.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              cn(
                'relative flex h-11 items-center gap-3 rounded-control px-3 text-sm font-semibold transition-colors duration-150',
                isActive ? 'bg-ink-soft text-paper' : 'text-chalk/70 hover:bg-ink-soft/60 hover:text-paper',
              )
            }
          >
            {({ isActive }) => (
              <>
                <span
                  className={cn(
                    'absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-brass transition-opacity duration-150',
                    isActive ? 'opacity-100' : 'opacity-0',
                  )}
                  aria-hidden
                />
                <Icon className="size-[18px]" aria-hidden />
                {label}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="mt-auto flex flex-col gap-1 border-t border-ink-line px-3 py-4">
        <NavLink
          to="/"
          className="flex h-10 items-center gap-3 rounded-control px-3 text-sm text-chalk/70 transition-colors hover:bg-ink-soft/60 hover:text-paper"
        >
          <ExternalLink className="size-4" aria-hidden />
          View public site
        </NavLink>
        <button
          onClick={onSignOut}
          className="flex h-10 items-center gap-3 rounded-control px-3 text-left text-sm text-chalk/70 transition-colors hover:bg-ink-soft/60 hover:text-paper"
        >
          <LogOut className="size-4" aria-hidden />
          Sign out{session ? ` ${session.username}` : ''}
        </button>
      </div>
    </div>
  )
}

export function AdminLayout() {
  const navigate = useNavigate()
  const location = useLocation()
  const [menuOpen, setMenuOpen] = useState(false)

  useEffect(() => setMenuOpen(false), [location.pathname])

  const signOut = () => {
    clearSession()
    navigate('/admin/login', { replace: true })
  }

  return (
    <div className="min-h-dvh bg-chalk lg:grid lg:grid-cols-[248px_1fr]">
      {/* The column carries the ink so it runs the full page height; the content sticks */}
      <div className="hidden bg-ink lg:block">
        <aside className="sticky top-0 h-dvh">
          <SidebarContent onSignOut={signOut} />
        </aside>
      </div>

      {/* Phone and tablet: top bar with a slide-in menu */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-ink px-4 lg:hidden">
        <Wordmark tone="chalk" />
        <DialogPrimitive.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <DialogPrimitive.Trigger className="grid size-10 place-items-center rounded-control text-chalk hover:bg-ink-soft" aria-label="Open menu">
            <Menu className="size-5" aria-hidden />
          </DialogPrimitive.Trigger>
          <DialogPrimitive.Portal>
            <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-ink/50 data-[state=open]:animate-fade-in" />
            <DialogPrimitive.Content className="fixed inset-y-0 left-0 z-50 w-72 bg-ink data-[state=open]:animate-fade-in">
              <DialogPrimitive.Title className="sr-only">Admin menu</DialogPrimitive.Title>
              <DialogPrimitive.Close className="absolute top-4 right-3 grid size-10 place-items-center rounded-control text-chalk hover:bg-ink-soft" aria-label="Close menu">
                <X className="size-5" aria-hidden />
              </DialogPrimitive.Close>
              <SidebarContent onSignOut={signOut} />
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        </DialogPrimitive.Root>
      </header>

      <div className="flex min-w-0 flex-col">
        <div className="hidden h-14 items-center justify-end border-b border-rule bg-paper px-8 lg:flex">
          <StatusBadge />
        </div>
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
