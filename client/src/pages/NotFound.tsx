import { Link } from 'react-router-dom'

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-start px-4 py-24 sm:px-6">
      <p className="font-serif text-xl font-semibold text-slate tabular">404</p>
      <h1 className="mt-2 text-3xl font-semibold">This page isn't on the shelf</h1>
      <p className="mt-3 text-lg text-slate">The link may be old, or the course may have been removed.</p>
      <Link to="/" className="mt-8 inline-flex h-11 items-center rounded-control bg-bookcloth px-4 font-semibold text-paper transition-colors hover:bg-bookcloth-strong">
        Back to the catalogue
      </Link>
    </div>
  )
}
