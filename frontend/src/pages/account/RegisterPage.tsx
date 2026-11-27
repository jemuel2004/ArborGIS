import { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { registerSchema } from '@shared/schemas';
import type { SessionUser } from '@shared/types';
import { PasswordStrength } from '@/components/domain/PasswordStrength';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Checkbox, Field, Input } from '@/components/ui/Form';
import { api, applyFieldErrors, errorMessage } from '@/services/api';
import { landingFor, useAuth, useSetSession } from '@/hooks/auth';
import { useTitle } from '@/hooks';
import { safeNext } from '@/lib/navigation';
import { AuthCard } from './AuthCard';
import { PasswordInput } from './PasswordInput';

export default function RegisterPage() {
  useTitle('Create an account');
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const { user } = useAuth();
  const setSession = useSetSession();
  const navigate = useNavigate();
  const toast = useToast();
  const [formError, setFormError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const { register, handleSubmit, setError, formState, control } = useForm({
    resolver: zodResolver(registerSchema),
    defaultValues: { fullName: '', email: '', password: '', organization: '', consent: false as unknown as true },
  });
  const password = useWatch({ control, name: 'password' });

  if (user) return <Navigate to={landingFor(user, next)} replace />;

  const onSubmit = handleSubmit(
    async (values) => {
      setFormError(null);
      try {
        const { user: created } = await api.post<{ user: SessionUser }>('/api/auth/register', values);
        await setSession(created);
        toast.success('Welcome to ArborGIS! Your account is ready.');
        void navigate(landingFor(created, next), { replace: true });
      } catch (err) {
        if (!applyFieldErrors(err, setError, ['fullName', 'email', 'password', 'organization', 'consent'])) setFormError(errorMessage(err));
        setShake((s) => s + 1);
      }
    },
    () => setShake((s) => s + 1),
  );

  const e = formState.errors;
  return (
    <AuthCard
      title="Create your account"
      description="Join the people mapping trees across the Philippines."
      shake={shake}
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-accent-ink hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={(ev) => void onSubmit(ev)} noValidate className="space-y-4">
        {formError && (
          <div role="alert" className="animate-enter rounded-lg border border-danger/30 bg-danger-soft px-3 py-2.5 text-[13.5px] text-danger-ink">
            {formError}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="fullName" error={e.fullName?.message} required>
            <Input id="fullName" autoComplete="name" autoFocus invalid={!!e.fullName} {...register('fullName')} />
          </Field>
          <Field label="Organization" htmlFor="organization" optional error={e.organization?.message}>
            <Input id="organization" autoComplete="organization" placeholder="School, LGU, NGO…" invalid={!!e.organization} {...register('organization')} />
          </Field>
        </div>
        <Field label="Email" htmlFor="email" error={e.email?.message} required>
          <Input id="email" type="email" autoComplete="email" invalid={!!e.email} {...register('email')} />
        </Field>
        <Field label="Password" htmlFor="password" error={e.password?.message} required>
          <PasswordInput id="password" autoComplete="new-password" invalid={!!e.password} {...register('password')} />
          <PasswordStrength password={password} />
        </Field>
        <div>
          <Checkbox
            {...register('consent')}
            label={
              <>
                I agree to the{' '}
                <Link to="/privacy" target="_blank" className="font-medium text-accent-ink underline-offset-2 hover:underline">
                  privacy notice
                </Link>
                .
              </>
            }
            description="Your name is shown with your contributions; your email never is."
          />
          {e.consent && (
            <p role="alert" className="mt-1.5 text-[12.5px] text-danger-ink">
              {e.consent.message}
            </p>
          )}
        </div>
        <Button type="submit" variant="primary" block size="lg" loading={formState.isSubmitting}>
          Create account
        </Button>
      </form>
    </AuthCard>
  );
}
