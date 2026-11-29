import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { api, ApiError } from '@/lib/api'
import { courseSchema, type CourseValues } from '@/lib/schemas'
import type { Course } from '@/lib/types'
import { InlineAlert } from './States'
import { Button } from './ui/button'
import { Sheet } from './ui/dialog'
import { Field, Input, Select, Textarea } from './ui/field'

const EMPTY: CourseValues = {
  code: '',
  title: '',
  description: '',
  category: '',
  instructor: '',
  difficulty: 'Beginner',
  duration_weeks: 8,
  capacity: 60,
}

interface CourseSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Course to edit; null to add a new one. */
  course: Course | null
  categories: string[]
}

export function CourseSheet({ open, onOpenChange, course, categories }: CourseSheetProps) {
  const queryClient = useQueryClient()
  const editing = Boolean(course)
  const form = useForm<CourseValues>({ resolver: zodResolver(courseSchema), defaultValues: EMPTY })
  const errors = form.formState.errors

  useEffect(() => {
    if (open) form.reset(course ? { ...EMPTY, ...course } : EMPTY)
  }, [open, course, form])

  const save = useMutation({
    mutationFn: (values: CourseValues) =>
      course ? api.admin.updateCourse(course.course_id, values) : api.admin.createCourse(values),
    onSuccess: (saved) => {
      queryClient.invalidateQueries({ queryKey: ['courses'] })
      queryClient.invalidateQueries({ queryKey: ['admin'] })
      queryClient.invalidateQueries({ queryKey: ['meta'] })
      queryClient.invalidateQueries({ queryKey: ['course', saved.course_id] })
      toast.success(editing ? 'Course updated' : 'Course added', { description: `${saved.code} ${saved.title}` })
      onOpenChange(false)
    },
    onError: (error) => {
      if (error instanceof ApiError) {
        for (const [field, message] of Object.entries(error.fields)) {
          if (field in EMPTY) form.setError(field as keyof CourseValues, { message })
        }
      }
    },
  })

  const formError = save.error instanceof ApiError && Object.keys(save.error.fields).length === 0 ? save.error.message : null

  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title={editing ? `Edit ${course?.code}` : 'Add a course'}
      description={editing ? 'Changes appear in the catalogue straight away.' : 'New courses appear in the catalogue straight away.'}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" form="course-form" loading={save.isPending}>
            {editing ? 'Save changes' : 'Add course'}
          </Button>
        </>
      }
    >
      <form id="course-form" onSubmit={form.handleSubmit((values) => save.mutate(values))} noValidate className="flex flex-col gap-5">
        {formError && <InlineAlert>{formError}</InlineAlert>}
        <div className="grid gap-5 sm:grid-cols-[140px_1fr]">
          <Field label="Code" error={errors.code?.message} hint={errors.code ? undefined : 'Like CND-401'}>
            {(props) => <Input {...props} className="uppercase" {...form.register('code')} />}
          </Field>
          <Field label="Title" error={errors.title?.message}>
            {(props) => <Input {...props} {...form.register('title')} />}
          </Field>
        </div>
        <Field label="Description" error={errors.description?.message}>
          {(props) => <Textarea {...props} rows={4} {...form.register('description')} />}
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label="Category" error={errors.category?.message}>
            {(props) => (
              <>
                <Input {...props} list="course-categories" {...form.register('category')} />
                <datalist id="course-categories">
                  {categories.map((name) => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Instructor" error={errors.instructor?.message}>
            {(props) => <Input {...props} {...form.register('instructor')} />}
          </Field>
        </div>
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Level" error={errors.difficulty?.message}>
            {(props) => (
              <Select {...props} {...form.register('difficulty')}>
                <option>Beginner</option>
                <option>Intermediate</option>
                <option>Advanced</option>
              </Select>
            )}
          </Field>
          <Field label="Weeks" error={errors.duration_weeks?.message}>
            {(props) => <Input {...props} type="number" min={1} max={52} inputMode="numeric" {...form.register('duration_weeks')} />}
          </Field>
          <Field label="Seats" error={errors.capacity?.message}>
            {(props) => <Input {...props} type="number" min={1} max={500} inputMode="numeric" {...form.register('capacity')} />}
          </Field>
        </div>
      </form>
    </Sheet>
  )
}
