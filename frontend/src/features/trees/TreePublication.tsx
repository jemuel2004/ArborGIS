import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { EyeOff, Globe, Info } from 'lucide-react';
import type { TreePublication } from '@shared/constants';
import type { TreeDetail, TreeSummary } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { ChipGroup, Field, Textarea } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Modal';
import { useManage } from '@/hooks/auth';
import { fmt } from '@/lib/format';
import { api, errorMessage } from '@/services/api';

type TreeRef = Pick<TreeSummary, 'id' | 'code' | 'publication' | 'verification'>;

/** Common reasons, offered as one-tap starts for the note (it can still be edited). */
const REASONS = [
  'On private property – the owner asked not to show it',
  'Protect the tree from cutting or vandalism',
  'The location needs to be checked again',
] as const;

/** Lists and views that show tree records – refreshed after a change so every screen agrees at once. */
const AFFECTED = ['trees', 'tree', 'map-points', 'my-summary', 'species', 'stats', 'admin-summary', 'monitoring'];

/** Publish a record on the public map, or take it off with a reason (administrators: `records.publish`). */
function useTreePublication() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: ({ tree, publication, reason }: { tree: TreeRef; publication: TreePublication; reason?: string }) =>
      api.patch<{ tree: TreeDetail }>(`/api/trees/${tree.id}/publication`, { publication, reason: reason?.trim() || null }),
    onSuccess: async ({ tree }, { publication }) => {
      qc.setQueryData(['tree', tree.id], tree);
      toast.success(
        publication === 'unpublished'
          ? `${tree.code} was taken off the public map.`
          : tree.verification === 'verified'
            ? `${tree.code} is on the public map again.`
            : `${tree.code} will appear on the public map once it is verified.`,
      );
      await qc.invalidateQueries({ predicate: (q) => AFFECTED.includes(String(q.queryKey[0])) });
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
}

/**
 * Publish / Unpublish for one tree record – only for people who may do it (the API enforces the same rule).
 * Unpublishing asks for a reason, which the recorder sees.
 */
export function TreePublishButton({ tree, size = 'sm' }: { tree: TreeRef; size?: 'sm' | 'md' }) {
  const { can } = useManage();
  const confirm = useConfirm();
  const change = useTreePublication();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  if (!can('records.publish')) return null;
  // Records that never reached the public map have nothing to unpublish yet.
  if (tree.publication === 'published' && tree.verification !== 'verified') return null;

  const pending = change.isPending && change.variables?.tree.id === tree.id;
  if (tree.publication === 'unpublished') {
    return (
      <Button
        size={size}
        variant="primary"
        icon={<Globe />}
        loading={pending}
        onClick={async () => {
          const ok = await confirm({
            title: `Publish ${tree.code} again?`,
            message:
              tree.verification === 'verified'
                ? 'It will be back on the public map, in the lists and in the statistics.'
                : 'It will appear on the public map as soon as an expert verifies it.',
            confirmLabel: 'Publish',
            tone: 'primary',
          });
          if (ok) change.mutate({ tree, publication: 'published' });
        }}
      >
        Publish
      </Button>
    );
  }
  return (
    <>
      <Button size={size} icon={<EyeOff />} loading={pending} onClick={() => setOpen(true)}>
        Unpublish
      </Button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Take ${tree.code} off the public map?`}
        description="Visitors will no longer see it on the map, in lists or in the statistics. It stays verified, and staff, the person who recorded it and the people who adopted it can still open it."
        footer={
          <>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="danger"
              icon={<EyeOff />}
              loading={pending}
              onClick={() =>
                change.mutate(
                  { tree, publication: 'unpublished', reason },
                  {
                    onSuccess: () => {
                      setOpen(false);
                      setReason('');
                    },
                  },
                )
              }
            >
              Unpublish
            </Button>
          </>
        }
      >
        <div className="grid gap-3">
          <ChipGroup
            label="Common reasons"
            size="sm"
            multiple={false}
            options={REASONS.map((r) => ({ value: r, label: r }))}
            value={REASONS.filter((r) => r === reason)}
            onChange={(v) => setReason(v[0] ?? '')}
          />
          <Field label="Reason" htmlFor="unpublish-reason" optional hint="Shown to staff and to the person who recorded the tree.">
            <Textarea id="unpublish-reason" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
      </Modal>
    </>
  );
}

/**
 * Whether the record is on the public map – for staff in the Admin Panel (with the action, for those who may take
 * it), and for its recorder and adopters when an administrator took it off the map.
 */
export function TreePublicationNotice({ tree, className }: { tree: TreeDetail; className?: string }) {
  const { inAdmin } = useManage();
  const off = tree.publication === 'unpublished';
  // On the Public Portal only the hidden state needs explaining; in the Admin Panel, verified records show either way.
  if (!off && (!inAdmin || tree.verification !== 'verified')) return null;
  const by = tree.unpublishedBy ? ` by ${tree.unpublishedBy.fullName}` : '';
  return (
    <div
      role="status"
      className={cn(
        'mb-5 flex flex-wrap items-center gap-3 rounded-lg border px-4 py-3 text-[13.5px]',
        off ? 'border-warning-ink/25 bg-warning-soft text-warning-ink' : 'border-success-ink/20 bg-success-soft text-success-ink',
        className,
      )}
    >
      {off ? <EyeOff className="size-4 shrink-0" aria-hidden /> : <Info className="size-4 shrink-0" aria-hidden />}
      <span className="min-w-0 flex-1">
        {off ? (
          <>
            <strong className="font-semibold">Unpublished</strong> – taken off the public map
            {tree.unpublishedAt ? ` on ${fmt.date(tree.unpublishedAt)}` : ''}
            {inAdmin ? by : ' by an administrator'}.
            {tree.unpublishReason && <span className="block">Reason: {tree.unpublishReason}</span>}
            {!inAdmin && <span className="block">It stays verified; only you, staff and the people who adopted it can see it.</span>}
            {inAdmin && tree.verification !== 'verified' && <span className="block">It stays off the map even after it is verified.</span>}
          </>
        ) : (
          <>
            <strong className="font-semibold">Published</strong> – visible to everyone on the public map.
          </>
        )}
      </span>
      {inAdmin && <TreePublishButton tree={tree} />}
    </div>
  );
}
