import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { BookMarked, UserRoundSearch } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router-dom'
import { EmptyState, ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/field'
import { Badge, Skeleton } from '@/components/ui/misc'
import { api, ApiError } from '@/lib/api'
import { spineColor } from '@/lib/categories'
import { formatDate, plural } from '@/lib/format'
import { lookupSchema, type LookupValues } from '@/lib/schemas'

export default function MyLearning() {
  const [params, setParams] = useSearchParams()
  const email = params.get('email') ?? ''
  const form = useForm<LookupValues>({ resolver: zodResolver(lookupSchema), defaultValues: { email } })

  const record = useQuery({
    queryKey: ['student', email.toLowerCase()],
    queryFn: ({ signal }) => api.student(email, signal),
    enabled: Boolean(email),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  })

  const notFound = record.error instanceof ApiError && record.error.status === 404
  const enrollments = record.data?.enrollments ?? []
  const totalWeeks = enrollments.reduce((sum, e) => sum + e.course.duration_weeks, 0)
  const active = enrollments.filter((e) => e.status === 'active').length

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
      <h1 className="text-3xl font-semibold">My learning</h1>
      <p className="mt-2 measure text-lg text-slate">Enter the email you enrolled with to see your courses.</p>

      <form
        onSubmit={form.handleSubmit((values) => setParams({ email: values.email.trim().toLowerCase() }))}
        noValidate
        className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-start"
      >
        <Field label="Email address" error={form.formState.errors.email?.message} className="flex-1">
          {(props) => <Input {...props} type="email" autoComplete="email" placeholder="name@mitaoe.ac.in" {...form.register('email')} />}
        </Field>
        <Button type="submit" className="sm:mt-[30px]" loading={record.isFetching}>
          Show my courses
        </Button>
      </form>

      <div className="mt-10" aria-live="polite">
        {!email ? null : notFound ? (
          <div className="rounded-panel border border-rule bg-paper">
            <EmptyState
              icon={UserRoundSearch}
              title="No student found with that email"
              action={
                <Link to="/" className="inline-flex h-11 items-center rounded-control bg-bookcloth px-4 font-semibold text-paper transition-colors hover:bg-bookcloth-strong">
                  Browse courses
                </Link>
              }
            >
              Check the spelling, or enroll in a course first. Your record is created when you enroll.
            </EmptyState>
          </div>
        ) : record.isError ? (
          <ErrorState error={record.error} onRetry={() => record.refetch()} />
        ) : record.isPending ? (
          <div className="flex flex-col gap-4">
            <Skeleton className="h-24 rounded-panel" />
            <Skeleton className="h-20 rounded-panel" />
            <Skeleton className="h-20 rounded-panel" />
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-6 rounded-panel border border-rule bg-paper p-6 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <span className="grid size-14 shrink-0 place-items-center rounded-full bg-ink font-serif text-xl font-semibold text-paper" aria-hidden>
                  {record.data.student.name
                    .split(' ')
                    .map((part) => part[0])
                    .slice(0, 2)
                    .join('')}
                </span>
                <div className="min-w-0">
                  <h2 className="truncate text-xl font-semibold">{record.data.student.name}</h2>
                  <p className="truncate text-sm text-slate">
                    {record.data.student.email}, student since {formatDate(record.data.student.created_at)}
                  </p>
                </div>
              </div>
              <dl className="grid grid-cols-3 gap-6 sm:gap-8">
                {[
                  ['Courses', enrollments.length],
                  ['In progress', active],
                  ['Weeks of study', totalWeeks],
                ].map(([term, value]) => (
                  <div key={term}>
                    <dt className="text-sm text-slate">{term}</dt>
                    <dd className="font-serif text-2xl font-semibold tabular">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <h2 className="mt-10 mb-4 font-sans text-lg font-semibold">Enrolled courses</h2>
            {enrollments.length === 0 ? (
              <EmptyState icon={BookMarked} title="No courses yet">
                Courses you enroll in will appear here.
              </EmptyState>
            ) : (
              <ul className="flex flex-col gap-3">
                {enrollments.map((enrollment, index) => (
                  <li key={enrollment.enrollment_id} className="animate-shelve" style={{ animationDelay: `${index * 40}ms` }}>
                    <Link
                      to={`/courses/${enrollment.course.course_id}`}
                      className="group relative flex flex-col gap-3 overflow-hidden rounded-panel border border-rule bg-paper py-4 pr-5 pl-7 transition-[border-color,box-shadow] duration-200 hover:border-rule-strong hover:shadow-lift sm:flex-row sm:items-center sm:justify-between"
                    >
                      <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: spineColor(enrollment.course.category) }} aria-hidden />
                      <div className="min-w-0">
                        <p className="text-sm text-slate">
                          <span className="font-semibold text-ink tabular">{enrollment.course.code}</span> in {enrollment.course.category}
                        </p>
                        <p className="mt-0.5 font-serif text-lg font-semibold group-hover:text-bookcloth-strong">{enrollment.course.title}</p>
                        <p className="text-sm text-slate">
                          {enrollment.course.instructor}, {plural(enrollment.course.duration_weeks, 'week')}
                        </p>
                      </div>
                      <div className="flex items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                        <Badge tone={enrollment.status === 'active' ? 'green' : 'neutral'}>
                          {enrollment.status === 'active' ? 'In progress' : 'Completed'}
                        </Badge>
                        <span className="text-sm text-slate tabular">Enrolled {formatDate(enrollment.enrollment_date)}</span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  )
}
