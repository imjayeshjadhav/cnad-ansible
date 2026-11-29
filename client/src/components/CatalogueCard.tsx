import { Link } from 'react-router-dom'
import { spineColor } from '@/lib/categories'
import type { Course } from '@/lib/types'
import { cn } from '@/lib/utils'
import { SeatMeter } from './SeatMeter'

/**
 * A library catalogue card: coloured spine on the left (by category),
 * course code in the corner like a call number, seat meter along the foot.
 */
export function CatalogueCard({ course, index = 0 }: { course: Course; index?: number }) {
  return (
    <Link
      to={`/courses/${course.course_id}`}
      className={cn(
        'group relative flex h-full flex-col overflow-hidden rounded-panel border border-rule bg-paper',
        'transition-[transform,box-shadow,border-color] duration-200 ease-out',
        'hover:-translate-y-0.5 hover:border-rule-strong hover:shadow-lift',
        'focus-visible:-translate-y-0.5 focus-visible:shadow-lift',
        'animate-shelve',
      )}
      style={{ animationDelay: `${Math.min(index, 11) * 40}ms` }}
    >
      <span
        className="absolute inset-y-0 left-0 w-1.5 transition-[width] duration-200 group-hover:w-2"
        style={{ background: spineColor(course.category) }}
        aria-hidden
      />
      <div className="flex flex-1 flex-col gap-3 py-5 pr-5 pl-7">
        <div className="flex items-baseline justify-between gap-3 text-sm">
          <span className="font-semibold text-slate">{course.category}</span>
          <span className="font-semibold tracking-wide text-ink tabular">{course.code}</span>
        </div>
        <h3 className="font-serif text-lg leading-snug font-semibold text-ink group-hover:text-bookcloth-strong">
          {course.title}
        </h3>
        <p className="text-sm text-slate">{course.instructor}</p>
        <dl className="mt-auto flex gap-4 pt-1 text-sm text-ink">
          <div className="flex gap-1">
            <dt className="sr-only">Level</dt>
            <dd>{course.difficulty}</dd>
          </div>
          <div className="flex gap-1">
            <dt className="sr-only">Duration</dt>
            <dd className="tabular">{course.duration_weeks} weeks</dd>
          </div>
        </dl>
      </div>
      <div className="border-t border-rule bg-chalk/50 py-3 pr-5 pl-7">
        <SeatMeter enrolled={course.enrolled} capacity={course.capacity} />
      </div>
    </Link>
  )
}

export function CatalogueCardSkeleton() {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-panel border border-rule bg-paper" aria-hidden>
      <div className="flex flex-1 flex-col gap-3 py-5 pr-5 pl-7">
        <div className="flex justify-between">
          <div className="h-4 w-24 animate-pulse rounded bg-rule/70" />
          <div className="h-4 w-14 animate-pulse rounded bg-rule/70" />
        </div>
        <div className="h-6 w-4/5 animate-pulse rounded bg-rule/70" />
        <div className="h-4 w-1/2 animate-pulse rounded bg-rule/70" />
        <div className="mt-6 h-4 w-1/3 animate-pulse rounded bg-rule/70" />
      </div>
      <div className="border-t border-rule py-3 pr-5 pl-7">
        <div className="h-3 w-full animate-pulse rounded bg-rule/70" />
      </div>
    </div>
  )
}
