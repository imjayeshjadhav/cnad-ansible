import { NavLink, Outlet } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { StatusBadge } from './StatusBadge'
import { Wordmark } from './Wordmark'

const links = [
  { to: '/', label: 'Courses', end: true },
  { to: '/my-learning', label: 'My learning', end: false },
]

export function PublicLayout() {
  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-control focus:bg-paper focus:px-4 focus:py-2">
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-rule bg-paper/95 backdrop-blur supports-[backdrop-filter]:bg-paper/85">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 sm:gap-6 sm:px-6">
          <NavLink to="/" aria-label="LearnHub home" className="shrink-0 rounded-control">
            <Wordmark />
          </NavLink>
          <nav aria-label="Main" className="flex min-w-0 flex-1 items-center gap-0.5 sm:gap-1">
            {links.map((link) => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) =>
                  cn(
                    'relative rounded-control px-2.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors duration-150 sm:px-3',
                    isActive ? 'text-ink' : 'text-slate hover:bg-chalk hover:text-ink',
                    isActive && 'after:absolute after:inset-x-2.5 after:-bottom-[13px] after:h-0.5 after:rounded-full after:bg-brass sm:after:inset-x-3',
                  )
                }
              >
                {link.label}
              </NavLink>
            ))}
          </nav>
          <NavLink to="/admin" className="hidden rounded-control px-3 py-2 text-sm font-semibold text-slate transition-colors hover:bg-chalk hover:text-ink sm:block">
            Admin
          </NavLink>
        </div>
      </header>

      <main id="main" className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-rule bg-paper">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-6 text-sm text-slate sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p>
            LearnHub, the university course catalogue. Deployed on AWS with Ansible.{' '}
            <NavLink to="/admin" className="font-semibold text-ink underline-offset-2 hover:underline sm:hidden">
              Admin sign-in
            </NavLink>
          </p>
          <StatusBadge className="self-start sm:self-auto" />
        </div>
      </footer>
    </div>
  )
}
