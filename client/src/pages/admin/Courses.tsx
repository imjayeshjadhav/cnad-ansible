import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, ArrowUpDown, BookPlus, ChevronLeft, ChevronRight, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { CourseSheet } from '@/components/CourseSheet'
import { PageHeader } from '@/components/PageHeader'
import { SeatMeter } from '@/components/SeatMeter'
import { EmptyState, ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input, Select } from '@/components/ui/field'
import { Panel, Skeleton, Tooltip } from '@/components/ui/misc'
import { useDebounce } from '@/hooks/useDebounce'
import { api } from '@/lib/api'
import { spineColor } from '@/lib/categories'
import { plural } from '@/lib/format'
import type { Course } from '@/lib/types'
import { cn } from '@/lib/utils'

type SortKey = 'code' | 'title' | 'enrolled' | 'duration_weeks'
const PAGE_SIZE = 8

function SortHeader({ label, column, sort, onSort, align = 'left' }: {
  label: string
  column: SortKey
  sort: { key: SortKey; dir: 'asc' | 'desc' }
  onSort: (key: SortKey) => void
  align?: 'left' | 'right'
}) {
  const active = sort.key === column
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <th scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={cn('px-4 py-2.5 font-semibold', align === 'right' && 'text-right')}>
      <button
        onClick={() => onSort(column)}
        className={cn('-mx-1.5 inline-flex items-center gap-1 rounded-control px-1.5 py-1 transition-colors hover:bg-chalk hover:text-ink', active && 'text-ink')}
      >
        {label}
        <Icon className={cn('size-3.5', !active && 'opacity-50')} aria-hidden />
      </button>
    </th>
  )
}

export default function Courses() {
  const queryClient = useQueryClient()
  const [text, setText] = useState('')
  const [category, setCategory] = useState('')
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'code', dir: 'asc' })
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<Course | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [deleting, setDeleting] = useState<Course | null>(null)
  const q = useDebounce(text.trim(), 250)

  const meta = useQuery({ queryKey: ['meta'], queryFn: ({ signal }) => api.meta(signal) })
  const courses = useQuery({
    queryKey: ['courses', { q, category, difficulty: '' }],
    queryFn: ({ signal }) => api.courses({ q, category }, signal),
  })

  const sorted = useMemo(() => {
    const rows = [...(courses.data ?? [])]
    rows.sort((a, b) => {
      const av = a[sort.key]
      const bv = b[sort.key]
      const cmp = typeof av === 'number' ? av - (bv as number) : String(av).localeCompare(String(bv))
      return sort.dir === 'asc' ? cmp : -cmp
    })
    return rows
  }, [courses.data, sort])

  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE))
  const current = Math.min(page, pages)
  const visible = sorted.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

  const onSort = (key: SortKey) =>
    setSort((prev) => ({ key, dir: prev.key === key && prev.dir === 'asc' ? 'desc' : 'asc' }))

  const remove = useMutation({
    mutationFn: (course: Course) => api.admin.deleteCourse(course.course_id),
    onSuccess: (_, course) => {
      queryClient.invalidateQueries({ queryKey: ['courses'] })
      queryClient.invalidateQueries({ queryKey: ['admin'] })
      queryClient.invalidateQueries({ queryKey: ['meta'] })
      toast.success('Course deleted', { description: `${course.code} ${course.title}` })
      setDeleting(null)
    },
    onError: (error) => toast.error('Could not delete the course', { description: error.message }),
  })

  const openEditor = (course: Course | null) => {
    setEditing(course)
    setSheetOpen(true)
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Courses"
        description="Add, edit and remove courses in the catalogue."
        actions={
          <Button onClick={() => openEditor(null)}>
            <Plus className="size-4" aria-hidden />
            Add course
          </Button>
        }
      />

      <Panel>
        <div className="flex flex-col gap-3 border-b border-rule p-4 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" aria-hidden />
            <Input
              type="search"
              value={text}
              onChange={(e) => { setText(e.target.value); setPage(1) }}
              placeholder="Search title, code or instructor"
              aria-label="Search courses"
              className="pl-9"
            />
          </div>
          <Select value={category} onChange={(e) => { setCategory(e.target.value); setPage(1) }} aria-label="Filter by category" className="sm:w-56">
            <option value="">All categories</option>
            {meta.data?.categories.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </Select>
        </div>

        {courses.isError ? (
          <ErrorState error={courses.error} onRetry={() => courses.refetch()} />
        ) : courses.isPending ? (
          <div className="flex flex-col gap-3 p-4">
            {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12" />)}
          </div>
        ) : sorted.length === 0 ? (
          <EmptyState
            icon={BookPlus}
            title={q || category ? 'No courses match' : 'No courses yet'}
            action={<Button variant="secondary" onClick={() => openEditor(null)}>Add a course</Button>}
          >
            {q || category ? 'Try another search or category.' : 'Add the first course to open the catalogue.'}
          </EmptyState>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
                <thead>
                  <tr className="border-b border-rule text-left text-slate">
                    <SortHeader label="Code" column="code" sort={sort} onSort={onSort} />
                    <SortHeader label="Course" column="title" sort={sort} onSort={onSort} />
                    <th scope="col" className="px-4 py-2.5 font-semibold">Level</th>
                    <SortHeader label="Weeks" column="duration_weeks" sort={sort} onSort={onSort} align="right" />
                    <SortHeader label="Seats taken" column="enrolled" sort={sort} onSort={onSort} />
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {visible.map((course) => (
                    <tr key={course.course_id} className="group transition-colors hover:bg-chalk/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span className="h-8 w-1 rounded-full" style={{ background: spineColor(course.category) }} aria-hidden />
                          <span className="font-semibold tabular">{course.code}</span>
                        </div>
                      </td>
                      <td className="max-w-xs px-4 py-3">
                        <p className="truncate font-semibold text-ink">{course.title}</p>
                        <p className="truncate text-slate">{course.category}, {course.instructor}</p>
                      </td>
                      <td className="px-4 py-3">{course.difficulty}</td>
                      <td className="px-4 py-3 text-right tabular">{course.duration_weeks}</td>
                      <td className="w-56 px-4 py-3">
                        <SeatMeter enrolled={course.enrolled} capacity={course.capacity} variant="compact" />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <Tooltip label={`Edit ${course.code}`}>
                            <Button variant="ghost" size="icon" onClick={() => openEditor(course)} aria-label={`Edit ${course.code}`}>
                              <Pencil className="size-4" aria-hidden />
                            </Button>
                          </Tooltip>
                          <Tooltip label={`Delete ${course.code}`}>
                            <Button variant="ghost" size="icon" onClick={() => setDeleting(course)} aria-label={`Delete ${course.code}`} className="hover:bg-brick-tint hover:text-brick">
                              <Trash2 className="size-4" aria-hidden />
                            </Button>
                          </Tooltip>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-4 border-t border-rule px-4 py-3 text-sm text-slate">
              <span className="tabular">
                {(current - 1) * PAGE_SIZE + 1}–{Math.min(current * PAGE_SIZE, sorted.length)} of {plural(sorted.length, 'course')}
              </span>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" disabled={current === 1} onClick={() => setPage(current - 1)} aria-label="Previous page">
                  <ChevronLeft className="size-4" aria-hidden />
                </Button>
                <span className="px-2 tabular">Page {current} of {pages}</span>
                <Button variant="ghost" size="icon" disabled={current === pages} onClick={() => setPage(current + 1)} aria-label="Next page">
                  <ChevronRight className="size-4" aria-hidden />
                </Button>
              </div>
            </div>
          </>
        )}
      </Panel>

      <CourseSheet open={sheetOpen} onOpenChange={setSheetOpen} course={editing} categories={meta.data?.categories ?? []} />

      <Dialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.code}?`}
        description={
          deleting && (
            <>
              This removes <strong className="font-semibold text-ink">{deleting.title}</strong>
              {deleting.enrolled > 0 && <> and its {plural(deleting.enrolled, 'enrollment')}</>}. This can't be undone.
            </>
          )
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDeleting(null)}>Keep course</Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => deleting && remove.mutate(deleting)}>
              Delete course
            </Button>
          </>
        }
      />
    </div>
  )
}
