import { useEffect } from 'react'
import { Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { SESSION_EXPIRED_EVENT } from '@/lib/api'
import { getSession } from '@/lib/auth'

/** Guards admin routes and sends the user back to sign-in when the token expires. */
export function RequireAdmin() {
  const location = useLocation()
  const navigate = useNavigate()

  useEffect(() => {
    const onExpired = () => navigate('/admin/login?expired', { replace: true, state: { from: location.pathname } })
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired)
  }, [navigate, location.pathname])

  if (!getSession()) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />
  return <Outlet />
}
