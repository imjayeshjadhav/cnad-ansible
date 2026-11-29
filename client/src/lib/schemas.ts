import { z } from 'zod'

export const enrollSchema = z.object({
  name: z.string().trim().min(2, 'Enter your full name.').max(100, 'Name must be 100 characters or fewer.'),
  email: z.string().trim().email('Enter a valid email address, like name@university.edu.'),
})
export type EnrollValues = z.infer<typeof enrollSchema>

export const lookupSchema = z.object({
  email: z.string().trim().email('Enter the email you enrolled with.'),
})
export type LookupValues = z.infer<typeof lookupSchema>

export const loginSchema = z.object({
  username: z.string().trim().min(1, 'Enter your username.'),
  password: z.string().min(1, 'Enter your password.'),
})
export type LoginValues = z.infer<typeof loginSchema>

export const courseSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2,4}-\d{3}$/, 'Use a code like CND-401.'),
  title: z.string().trim().min(1, 'Enter a title.').max(150),
  description: z.string().trim().min(1, 'Describe what students will learn.').max(2000),
  category: z.string().trim().min(1, 'Enter a category.').max(60),
  instructor: z.string().trim().min(1, 'Enter the instructor.').max(100),
  difficulty: z.enum(['Beginner', 'Intermediate', 'Advanced']),
  duration_weeks: z.coerce.number().int('Enter whole weeks.').min(1, 'At least 1 week.').max(52, 'At most 52 weeks.'),
  capacity: z.coerce.number().int('Enter a whole number.').min(1, 'At least 1 seat.').max(500, 'At most 500 seats.'),
})
export type CourseValues = z.infer<typeof courseSchema>
