import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CircleCheck, CircleX } from 'lucide-react';
import type { TreeDetail } from '@shared/types';
import { SpeciesCombobox } from '@/components/domain/SpeciesCombobox';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/feedback-context';
import { Field, Textarea } from '@/components/ui/Form';
import { api, errorMessage } from '@/services/api';

/** Expert review: confirm or correct the species, or reject the record with a reason. */
export function VerifyPanel({ tree, onDone }: { tree: TreeDetail; onDone?: () => void }) {
  const [speciesId, setSpeciesId] = useState<number | null>(tree.species?.id ?? null);
  const [note, setNote] = useState('');
  const toast = useToast();
  const qc = useQueryClient();
  const verify = useMutation({
    mutationFn: (decision: 'verified' | 'rejected') =>
      api.post<{ tree: TreeDetail }>(`/api/trees/${tree.id}/verify`, { decision, speciesId, note: note.trim() || null }),
    onSuccess: async ({ tree: updated }, decision) => {
      qc.setQueryData(['tree', tree.id], updated);
      await qc.invalidateQueries({ queryKey: ['trees'] });
      await qc.invalidateQueries({ queryKey: ['badge', 'review'] });
      await qc.invalidateQueries({ queryKey: ['admin-summary'] });
      await qc.invalidateQueries({ queryKey: ['map-points'] });
      toast.success(decision === 'verified' ? `${tree.code} verified.` : `${tree.code} rejected – the recorder has been notified.`);
      onDone?.();
    },
    onError: (err) => toast.error(errorMessage(err)),
  });
  return (
    <Card title="Expert review" description="Confirm the species from the photos and measurements, correct it, or reject the record." className="border-warning-ink/30">
      <div className="space-y-4">
        <Field label="Species" htmlFor={`verify-species-${tree.id}`}>
          <SpeciesCombobox id={`verify-species-${tree.id}`} value={speciesId} onChange={setSpeciesId} />
        </Field>
        {tree.suggestedName && <p className="text-[13px] text-ink-2">Recorder’s suggestion: “{tree.suggestedName}”</p>}
        <Field label="Note to the recorder" htmlFor={`verify-note-${tree.id}`} optional hint="Required when rejecting">
          <Textarea id={`verify-note-${tree.id}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" icon={<CircleCheck />} disabled={!speciesId} loading={verify.isPending && verify.variables === 'verified'} onClick={() => verify.mutate('verified')}>
            Verify
          </Button>
          <Button variant="danger" icon={<CircleX />} disabled={!note.trim()} loading={verify.isPending && verify.variables === 'rejected'} onClick={() => verify.mutate('rejected')}>
            Reject
          </Button>
        </div>
      </div>
    </Card>
  );
}
