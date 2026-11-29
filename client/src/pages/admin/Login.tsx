import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { InlineAlert } from '@/components/States'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/field'
import { Wordmark } from '@/components/Wordmark'
import { api } from '@/lib/api'
import { getSession, setSession } from '@/lib/auth'
import { loginSchema, type LoginValues } from '@/lib/schemas'

export default function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string } | null)?.from ?? '/admin'
  const expired = new URLSearchParams(location.search).has('expired')
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { username: '', password: '' } })

  const login = useMutation({
    mutationFn: (values: LoginValues) => api.admin.login(values.username, values.password),
    onSuccess: (data) => {
      setSession(data)
      navigate(from, { replace: true })
    },
  })

  // Already signed in (or just signed in): go where the admin was heading
  if (getSession()) return <Navigate to={from} replace />

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_520px]">
      <div className="relative hidden overflow-hidden bg-ink lg:block" aria-hidden>
        {/* A shelf of spines, drawn from the category colours */}
        <div className="absolute inset-x-12 bottom-24 flex items-end gap-2">
          {[
            ['spine-blue', 62], ['spine-green', 74], ['spine-navy', 58], ['spine-mustard', 80], ['spine-plum', 66],
            ['spine-oxblood', 70], ['spine-grey', 54], ['spine-green', 78], ['spine-blue', 60], ['spine-mustard', 68],
            ['spine-plum', 76], ['spine-oxblood', 56],
          ].map(([color, height], i) => (
            <div
              key={i}
              className="w-10 rounded-t-[3px] border border-paper/10"
              style={{
                height: `${height as number * 3}px`,
                background: `var(--color-${color})`,
                filter: color === 'spine-navy' ? 'brightness(1.6)' : undefined,
                // One book leans into the gap it left on the shelf
                transform: i === 7 ? 'rotate(10deg)' : undefined,
                transformOrigin: 'bottom left',
                marginRight: i === 7 ? '44px' : undefined,
              }}
            />
          ))}
        </div>
        <div className="absolute inset-x-8 bottom-[92px] h-2 rounded-full bg-paper/15" />
        <div className="absolute top-12 left-12">
          <Wordmark tone="chalk" />
        </div>
        <p className="absolute top-28 left-12 max-w-sm font-serif text-2xl leading-snug text-chalk">
          Manage the catalogue and see who is enrolling this term.
        </p>
      </div>

      <div className="flex flex-col justify-center bg-paper px-6 py-12 sm:px-12">
        <div className="mx-auto w-full max-w-sm">
          <div className="lg:hidden">
            <Wordmark />
          </div>
          <h1 className="mt-8 text-2xl font-semibold lg:mt-0">Sign in to admin</h1>
          <p className="mt-1 text-base text-slate">Course management and enrollment reports.</p>

          <form onSubmit={form.handleSubmit((values) => login.mutate(values))} noValidate className="mt-8 flex flex-col gap-5">
            {expired && !login.error && <InlineAlert>Your session expired. Sign in again to continue.</InlineAlert>}
            {login.error && <InlineAlert>{login.error.message}</InlineAlert>}
            <Field label="Username" error={form.formState.errors.username?.message}>
              {(props) => <Input {...props} autoComplete="username" autoFocus {...form.register('username')} />}
            </Field>
            <Field label="Password" error={form.formState.errors.password?.message}>
              {(props) => <Input {...props} type="password" autoComplete="current-password" {...form.register('password')} />}
            </Field>
            <Button type="submit" size="lg" loading={login.isPending}>
              Sign in
            </Button>
          </form>
          <Link to="/" className="mt-8 inline-block rounded-control text-sm font-semibold text-slate transition-colors hover:text-ink">
            Back to the course catalogue
          </Link>
        </div>
      </div>
    </div>
  )
}
