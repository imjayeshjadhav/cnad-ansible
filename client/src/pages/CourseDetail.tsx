import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router-dom'
import { SeatMeter } from '@/components/SeatMeter'
import { ErrorState, InlineAlert } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/misc'
import { api, ApiError } from '@/lib/api'
import { seatLevel, spineColor } from '@/lib/categories'
import { formatNumber } from '@/lib/format'
import { enrollSchema, type EnrollValues } from '@/lib/schemas'
import type { Course } from '@/lib/types'

function EnrollPanel({ course }: { course: Course }) {
  const queryClient = useQueryClient()
  const form = useForm<EnrollValues>({ resolver: zodResolver(enrollSchema), defaultValues: { name: '', email: '' } })
  const enroll = useMutation({
    mutationFn: (values: EnrollValues) => api.enroll({ ...values, course_id: course.course_id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['course', course.course_id] })
      queryClient.invalidateQueries({ queryKey: ['courses'] })
      queryClient.invalidateQueries({ queryKey: ['meta'] })
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        for (const [field, message] of Object.entries(error.fields)) {
          if (field === 'name' || field === 'email') form.setError(field, { message })
        }
      }
    },
  })

  const full = seatLevel(course.seats_left, course.capacity) === 'full'

  if (enroll.isSuccess) {
    const email = enroll.data.student.email
    return (
      <div className="flex flex-col items-start gap-4 p-6" role="status">
        <CheckCircle2 className="size-9 text-bookcloth" aria-hidden />
        <div>
          <h2 className="font-serif text-xl font-semibold">You're enrolled</h2>
          <p className="mt-1 text-base text-slate">
            {enroll.data.student.name}, your place in {course.code} {course.title} is confirmed.
          </p>
        </div>
        <div className="flex w-full flex-col gap-2 sm:flex-row">
          <Link
            to={`/my-learning?email=${encodeURIComponent(email)}`}
            className="inline-flex h-11 flex-1 items-center justify-center rounded-control bg-bookcloth px-4 font-semibold text-paper transition-colors hover:bg-bookcloth-strong"
          >
            View my learning
          </Link>
          <Link
            to="/"
            className="inline-flex h-11 flex-1 items-center justify-center rounded-control border border-rule-strong px-4 font-semibold text-ink transition-colors hover:border-slate hover:bg-chalk"
          >
            Browse more courses
          </Link>
        </div>
      </div>
    )
  }

  const serverError = enroll.error instanceof ApiError && Object.keys(enroll.error.fields).length === 0 ? enroll.error.message : null

  return (
    <form onSubmit={form.handleSubmit((values) => enroll.mutate(values))} noValidate className="flex flex-col gap-5 p-6">
      <div>
        <h2 className="font-serif text-xl font-semibold">Enroll in this course</h2>
        <p className="mt-1 text-sm text-slate">Use your university email. You can look up your courses with it later.</p>
      </div>
      {serverError && <InlineAlert>{serverError}</InlineAlert>}
      <Field label="Full name" error={form.formState.errors.name?.message}>
        {(props) => <Input {...props} autoComplete="name" disabled={full} {...form.register('name')} />}
      </Field>
      <Field label="University email" error={form.formState.errors.email?.message}>
        {(props) => <Input {...props} type="email" autoComplete="email" inputMode="email" disabled={full} {...form.register('email')} />}
      </Field>
      <Button type="submit" size="lg" loading={enroll.isPending} disabled={full}>
        {full ? 'Course full' : 'Enroll in course'}
      </Button>
    </form>
  )
}

export default function CourseDetail() {
  const id = Number(useParams().id)
  const course = useQuery({
    queryKey: ['course', id],
    queryFn: ({ signal }) => api.course(id, signal),
    enabled: Number.isFinite(id),
    retry: (count, error) => !(error instanceof ApiError && error.status === 404) && count < 2,
  })

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
      <Link to="/" className="inline-flex items-center gap-1.5 rounded-control py-1 text-sm font-semibold text-slate transition-colors hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden />
        All courses
      </Link>

      {course.isError ? (
        <ErrorState error={course.error} onRetry={() => course.refetch()} />
      ) : course.isPending ? (
        <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
          <Skeleton className="h-96 rounded-panel" />
          <Skeleton className="h-80 rounded-panel" />
        </div>
      ) : (
        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1fr_380px]">
          <article className="relative overflow-hidden rounded-panel border border-rule bg-paper animate-shelve">
            <span className="absolute inset-y-0 left-0 w-2.5" style={{ background: spineColor(course.data.category) }} aria-hidden />
            <div className="py-8 pr-6 pl-9 sm:py-10 sm:pr-10 sm:pl-12">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <span className="text-base font-semibold text-slate">{course.data.category}</span>
                <span className="font-serif text-xl font-semibold tracking-wide text-ink tabular">{course.data.code}</span>
              </div>
              <h1 className="mt-4 text-3xl font-semibold">{course.data.title}</h1>
              <p className="mt-4 measure text-lg leading-8 text-ink/85">{course.data.description}</p>

              <dl className="mt-8 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-rule pt-6 sm:grid-cols-4">
                {[
                  ['Instructor', course.data.instructor],
                  ['Level', course.data.difficulty],
                  ['Duration', `${course.data.duration_weeks} weeks`],
                  ['Enrolled', `${formatNumber(course.data.enrolled)} students`],
                ].map(([term, detail]) => (
                  <div key={term}>
                    <dt className="text-sm text-slate">{term}</dt>
                    <dd className="mt-0.5 text-base font-semibold text-ink tabular">{detail}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="border-t border-rule bg-chalk/50 py-4 pr-6 pl-9 sm:pr-10 sm:pl-12">
              <SeatMeter enrolled={course.data.enrolled} capacity={course.data.capacity} />
            </div>
          </article>

          <aside className="rounded-panel border border-rule bg-paper lg:sticky lg:top-24">
            <EnrollPanel key={course.data.course_id} course={course.data} />
          </aside>
        </div>
      )}
    </div>
  )
}
