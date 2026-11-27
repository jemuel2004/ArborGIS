import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, Users } from 'lucide-react';
import { ROLE_DESCRIPTIONS, ROLE_LABELS, ROLES, type Role } from '@shared/constants';
import type { AdminUser, Paginated } from '@shared/types';
import { Avatar, Badge } from '@/components/ui/Badge';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { SearchInput, Select } from '@/components/ui/Form';
import { Page, PageHeader, Pagination } from '@/components/ui/Layout';
import { Modal } from '@/components/ui/Modal';
import { EmptyState, ErrorState, LoadingRows } from '@/components/ui/States';
import { api, errorMessage } from '@/services/api';
import { useAuth } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { useDebounced } from '@/hooks';

const PAGE_SIZE = 25;

export default function UsersPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [tempPassword, setTempPassword] = useState<{ name: string; password: string } | null>(null);
  const debounced = useDebounced(q, 300);
  const query = { q: debounced, role, page, pageSize: PAGE_SIZE };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['users', query],
    queryFn: () => api.get<Paginated<AdminUser>>('/api/users', query),
    placeholderData: keepPreviousData,
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: number; body: { role?: Role; isActive?: boolean } }) => api.patch<{ user: AdminUser }>(`/api/users/${id}`, body),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['users'] });
      toast.success('User updated.');
    },
    onError: (err) => toast.error(errorMessage(err)),
  });

  const resetPassword = async (u: AdminUser) => {
    if (!(await confirm({ title: `Reset ${u.fullName}’s password?`, message: 'A temporary password will be generated and all their sessions signed out.', confirmLabel: 'Reset password', tone: 'primary' }))) return;
    try {
      const res = await api.post<{ temporaryPassword: string }>(`/api/users/${u.id}/reset-password`);
      setTempPassword({ name: u.fullName, password: res.temporaryPassword });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const toggleActive = async (u: AdminUser) => {
    if (u.isActive && !(await confirm({ title: `Deactivate ${u.fullName}?`, message: 'They will be signed out and unable to sign in until reactivated.', confirmLabel: 'Deactivate' }))) return;
    update.mutate({ id: u.id, body: { isActive: !u.isActive } });
  };

  return (
    <Page wide>
      <PageHeader title="Users" />
      <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Name, email or organisation" label="Search users" />
        <Select aria-label="Role" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
          <option value="">All roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
      </div>
      <Card padded={false}>
        {error ? (
          <ErrorState error={error} onRetry={() => void refetch()} />
        ) : isLoading ? (
          <LoadingRows className="p-5" />
        ) : !data?.items.length ? (
          <EmptyState icon={<Users />} title="No users found" />
        ) : (
          <ul className="divide-y divide-line">
            {data.items.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <Avatar name={u.fullName} className="size-9" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-medium text-ink">
                    {u.fullName}
                    {u.id === me?.id && <Badge>You</Badge>}
                    {!u.isActive && <Badge tone="danger">Deactivated</Badge>}
                  </p>
                  <p className="truncate text-[12.5px] text-ink-3">
                    {u.email}
                    {u.organization && ` · ${u.organization}`} · {fmt.plural(u.treeCount, 'tree')} · last sign-in {u.lastLoginAt ? fmt.relative(u.lastLoginAt) : 'never'}
                  </p>
                </div>
                <Select
                  aria-label={`Role of ${u.fullName}`}
                  title={ROLE_DESCRIPTIONS[u.role]}
                  value={u.role}
                  disabled={u.id === me?.id || update.isPending}
                  onChange={(e) => update.mutate({ id: u.id, body: { role: e.target.value as Role } })}
                  className="w-44"
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </Select>
                <IconButton label="Issue a temporary password" icon={<KeyRound />} disabled={u.id === me?.id} onClick={() => void resetPassword(u)} />
                <Button size="sm" variant={u.isActive ? 'ghost' : 'soft'} disabled={u.id === me?.id} onClick={() => void toggleActive(u)}>
                  {u.isActive ? 'Deactivate' : 'Reactivate'}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {data && <Pagination page={page} pageSize={PAGE_SIZE} total={data.total} onChange={setPage} />}
      <Modal
        open={!!tempPassword}
        onClose={() => setTempPassword(null)}
        title="Temporary password"
        description={`Share this securely with ${tempPassword?.name}. It is shown only once; ask them to change it after signing in.`}
        size="sm"
        footer={<Button variant="primary" onClick={() => setTempPassword(null)}>Done</Button>}
      >
        <div className="flex items-center gap-2 rounded-md bg-subtle p-3">
          <code className="flex-1 break-all font-mono text-[15px] text-ink">{tempPassword?.password}</code>
          <IconButton
            label="Copy password"
            icon={<Copy />}
            onClick={() => {
              void navigator.clipboard.writeText(tempPassword?.password ?? '').then(
                () => toast.success('Copied.'),
                () => toast.error('Could not copy.'),
              );
            }}
          />
        </div>
      </Modal>
    </Page>
  );
}
