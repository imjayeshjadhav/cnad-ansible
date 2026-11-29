import { lazy, Suspense } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AdminLayout } from './components/AdminLayout'
import { PublicLayout } from './components/PublicLayout'
import Catalogue from './pages/Catalogue'
import CourseDetail from './pages/CourseDetail'
import MyLearning from './pages/MyLearning'
import NotFound from './pages/NotFound'
import { RequireAdmin } from './pages/admin/RequireAdmin'

// Admin screens (and the chart library) load only when an admin visits
const Login = lazy(() => import('./pages/admin/Login'))
const Overview = lazy(() => import('./pages/admin/Overview'))
const Courses = lazy(() => import('./pages/admin/Courses'))
const Enrollments = lazy(() => import('./pages/admin/Enrollments'))
const Monitoring = lazy(() => import('./pages/admin/Monitoring'))
const LoadBalancing = lazy(() => import('./pages/admin/LoadBalancing'))
const DatabasePage = lazy(() => import('./pages/admin/Database'))

/** The route table, separate from the router so tests can mount it in a MemoryRouter. */
export function AppRoutes() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-chalk" />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<Catalogue />} />
          <Route path="courses/:id" element={<CourseDetail />} />
          <Route path="my-learning" element={<MyLearning />} />
          <Route path="*" element={<NotFound />} />
        </Route>
        <Route path="admin/login" element={<Login />} />
        <Route path="admin" element={<RequireAdmin />}>
          <Route element={<AdminLayout />}>
            <Route index element={<Overview />} />
            <Route path="courses" element={<Courses />} />
            <Route path="enrollments" element={<Enrollments />} />
            <Route path="monitoring" element={<Monitoring />} />
            <Route path="load-balancing" element={<LoadBalancing />} />
            <Route path="database" element={<DatabasePage />} />
          </Route>
        </Route>
      </Routes>
    </Suspense>
  )
}

export default function App() {
  return (
    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppRoutes />
    </BrowserRouter>
  )
}
