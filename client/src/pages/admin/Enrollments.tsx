import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import { Download, Search, Users } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState, ErrorState } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { Badge, Panel, Skeleton } from '@/components/ui/misc'
import { useDebounce } from '@/hooks/useDebounce'
import { api } from '@/lib/api'
import { spineColor } from '@/lib/categories'
import { formatDate, plural } from '@/lib/format'
import { cn, downloadBlob } from '@/lib/utils'

export default function Enrollments() {
  const [text, setText] = useState('')
  const [courseId, setCourseId] = useState('')
  const q = useDebounce(text.trim(), 250)
  const filters = { q, course_id: courseId ? Number(courseId) : undefined }

  const courses = useQuery({ queryKey: ['courses', { q: '', category: '', difficulty: '' }], queryFn: ({ signal }) => api.courses({}, signal) })
  const rows = useQuery({
    queryKey: ['admin', 'enrollments', filters],
    queryFn: ({ signal }) => api.admin.enrollments(filters, signal),
    placeholderData: keepPreviousData,
  })

  const exportCsv = useMutation({
    mutationFn: () => api.admin.exportEnrollments(filters),
    onSuccess: (blob) => {
      downloadBlob(blob, `learnhub-enrollments-${new Date().toISOString().slice(0, 10)}.csv`)
      toast.success('Enrollments exported', { description: `${plural(rows.data?.length ?? 0, 'row')} saved as CSV` })
    },
    onError: (error) => toast.error('Export failed', { description: error.message }),
  })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Enrollments"
        description="Every enrollment across the catalogue, newest first."
        actions={
          <Button variant="secondary" onClick={() => exportCsv.mutate()} loading={exportCsv.isPending} disabled={!rows.data?.length}>
            <Download className="size-4" aria-hidden />
            Export CSV
          </Button>
        }
      />

      <Panel>
        <div className="flex flex-col gap-3 border-b border-rule p-4 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" aria-hidden />
            <Input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search student, email or course" aria-label="Search enrollments" className="pl-9" />
          </div>
          <Select value={courseId} onChange={(e) => setCourseId(e.target.value)} aria-label="Filter by course" className="sm:w-72">
            <option value="">All courses</option>
            {courses.data?.map((c) => (
              <option key={c.course_id} value={c.course_id}>{c.code} {c.title}</option>
            ))}
          </Select>
        </div>

        {rows.isError ? (
          <ErrorState error={rows.error} onRetry={() => rows.refetch()} />
        ) : rows.isPending ? (
          <div className="flex flex-col gap-3 p-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>
        ) : rows.data.length === 0 ? (
          <EmptyState icon={Users} title="No enrollments match">Try another search, or choose all courses.</EmptyState>
        ) : (
          <>
            <div className={cn('max-h-[640px] overflow-auto', rows.isPlaceholderData && 'opacity-70')}>
              <table className="w-full min-w-[720px] text-sm">
                <thead className="sticky top-0 z-10 bg-paper">
                  <tr className="border-b border-rule text-left text-slate">
                    <th scope="col" className="px-4 py-2.5 font-semibold">Enrolled</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Student</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Course</th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-rule">
                  {rows.data.map((e) => (
                    <tr key={e.enrollment_id} className="transition-colors hover:bg-chalk/70">
                      <td className="px-4 py-3 whitespace-nowrap text-slate tabular">{formatDate(e.enrollment_date)}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">{e.student.name}</p>
                        <p className="text-slate">{e.student.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <span className="h-8 w-1 shrink-0 rounded-full" style={{ background: spineColor(e.course.category) }} aria-hidden />
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-ink">{e.course.title}</p>
                            <p className="text-slate tabular">{e.course.code}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={e.status === 'active' ? 'green' : 'neutral'}>{e.status === 'active' ? 'In progress' : 'Completed'}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="border-t border-rule px-4 py-3 text-sm text-slate tabular">{plural(rows.data.length, 'enrollment')}</div>
          </>
        )}
      </Panel>
    </div>
  )
}
