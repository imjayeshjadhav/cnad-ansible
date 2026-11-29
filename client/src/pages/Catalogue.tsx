import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { SearchX, Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CatalogueCard, CatalogueCardSkeleton } from '@/components/CatalogueCard'
import { EmptyState, ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { useDebounce } from '@/hooks/useDebounce'
import { api } from '@/lib/api'
import { spineColor } from '@/lib/categories'
import { formatNumber, plural } from '@/lib/format'
import { cn } from '@/lib/utils'

export default function Catalogue() {
  const [params, setParams] = useSearchParams()
  const category = params.get('category') ?? ''
  const difficulty = params.get('level') ?? ''
  const [text, setText] = useState(params.get('q') ?? '')
  const q = useDebounce(text.trim(), 250)

  // Keep the URL in sync so a filtered catalogue can be shared or bookmarked
  useEffect(() => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (q) next.set('q', q)
        else next.delete('q')
        return next
      },
      { replace: true },
    )
  }, [q, setParams])

  const setFilter = (key: 'category' | 'level', value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value && next.get(key) !== value) next.set(key, value)
        else next.delete(key)
        return next
      },
      { replace: true },
    )

  const meta = useQuery({ queryKey: ['meta'], queryFn: ({ signal }) => api.meta(signal) })
  const courses = useQuery({
    queryKey: ['courses', { q, category, difficulty }],
    queryFn: ({ signal }) => api.courses({ q, category, difficulty }, signal),
    placeholderData: keepPreviousData,
  })

  const filtered = Boolean(q || category || difficulty)
  const clearAll = () => {
    setText('')
    setParams({}, { replace: true })
  }

  return (
    <>
      <section className="border-b border-rule bg-paper">
        <div className="mx-auto max-w-6xl px-4 pt-10 pb-8 sm:px-6 sm:pt-14">
          <h1 className="text-3xl font-semibold sm:text-[2.75rem] sm:leading-[3.25rem]">Find your next course</h1>
          <p className="mt-3 measure text-lg text-slate">
            {meta.data ? (
              <>
                {plural(meta.data.stats.courses, 'course')} from {plural(meta.data.stats.instructors, 'instructor')} this
                term, with {formatNumber(meta.data.stats.enrollments)} enrollments so far.
              </>
            ) : (
              <span className="inline-block h-6 w-80 max-w-full animate-pulse rounded bg-rule/70 align-middle" />
            )}
          </p>

          <div className="relative mt-8 max-w-2xl">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-slate" aria-hidden />
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Course, code or instructor"
              aria-label="Search courses"
              className="h-14 w-full rounded-panel border border-rule-strong bg-paper pr-12 pl-12 text-lg text-ink shadow-[0_1px_0_var(--color-rule)] transition-[border-color,box-shadow] duration-150 placeholder:text-slate/80 hover:border-slate focus:border-ink focus:ring-4 focus:ring-brass/20 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {text && (
              <button
                onClick={() => setText('')}
                className="absolute top-1/2 right-3 grid size-9 -translate-y-1/2 place-items-center rounded-control text-slate hover:bg-chalk hover:text-ink"
                aria-label="Clear search"
              >
                <X className="size-4" aria-hidden />
              </button>
            )}
          </div>

          <div className="mt-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by category">
              {(meta.data?.categories ?? []).map((name) => {
                const active = category === name
                return (
                  <button
                    key={name}
                    onClick={() => setFilter('category', name)}
                    aria-pressed={active}
                    className={cn(
                      'inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-semibold transition-colors duration-150',
                      active ? 'border-ink bg-ink text-paper' : 'border-rule-strong bg-paper text-ink hover:border-slate hover:bg-chalk',
                    )}
                  >
                    <span className="size-2.5 rounded-[2px]" style={{ background: active ? 'var(--color-paper)' : spineColor(name) }} aria-hidden />
                    {name}
                  </button>
                )
              })}
            </div>
            <div className="flex shrink-0 rounded-control border border-rule-strong bg-chalk p-0.5 sm:inline-flex sm:self-start" role="group" aria-label="Filter by level">
              {['', ...(meta.data?.difficulties ?? [])].map((level) => {
                const active = difficulty === level
                return (
                  <button
                    key={level || 'all'}
                    onClick={() => setFilter('level', level)}
                    aria-pressed={active}
                    className={cn(
                      'h-8 flex-1 rounded-[5px] px-2 text-sm font-semibold whitespace-nowrap transition-colors duration-150 sm:flex-none sm:px-3',
                      active ? 'bg-paper text-ink shadow-[0_1px_2px_rgb(22_36_58/0.12)]' : 'text-slate hover:text-ink',
                    )}
                  >
                    {level || 'All'}
                  </button>
                )
              })}
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10" aria-live="polite" aria-busy={courses.isFetching}>
        <div className="mb-5 flex min-h-9 items-center justify-between gap-4">
          <p className="text-sm text-slate">
            {courses.data && (filtered ? `${plural(courses.data.length, 'course')} match your filters` : `Showing all ${plural(courses.data.length, 'course')}`)}
          </p>
          {filtered && (
            <Button variant="ghost" size="sm" onClick={clearAll}>
              Clear filters
            </Button>
          )}
        </div>

        {courses.isError ? (
          <ErrorState error={courses.error} onRetry={() => courses.refetch()} />
        ) : courses.isPending ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <CatalogueCardSkeleton key={i} />
            ))}
          </div>
        ) : courses.data.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No courses match"
            action={<Button variant="secondary" onClick={clearAll}>Show all courses</Button>}
          >
            Try a different search term, or clear the category and level filters.
          </EmptyState>
        ) : (
          <div className={cn('grid gap-5 sm:grid-cols-2 lg:grid-cols-3', courses.isPlaceholderData && 'opacity-70 transition-opacity')}>
            {courses.data.map((course, index) => (
              <CatalogueCard key={course.course_id} course={course} index={index} />
            ))}
          </div>
        )}
      </section>
    </>
  )
}
