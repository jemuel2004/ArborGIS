import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { PhotoPicker, type PickedPhoto } from '@/components/domain/PhotoPicker';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Modal } from '@/components/ui/Modal';
import { errorMessage } from '@/services/api';
import { apiFieldErrors } from '@/lib/forms';
import { submitOrQueue } from '@/services/offline';
import { emptyMeasurement, measurementPayload, validateMeasurement } from './measurement';
import { MeasurementEditor } from './MeasurementEditor';

/** Adds a monitoring visit to a tree (works offline: the visit is queued and uploaded later). */
export function MeasurementModal({ open, onClose, treeId, treeCode }: { open: boolean; onClose: () => void; treeId: number; treeCode: string }) {
  const [draft, setDraft] = useState(emptyMeasurement);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();

  const submit = async () => {
    const found = validateMeasurement(draft);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const res = await submitOrQueue<{ id: number }>({
        kind: 'measurement',
        path: `/api/trees/${treeId}/measurements`,
        label: `Measurement for ${treeCode}`,
        data: { ...measurementPayload(draft), photoParts: photos.map((p) => p.part), clientId: crypto.randomUUID() },
        photos: photos.map((p) => ({ blob: p.blob, name: p.name })),
      });
      if (res.queued) toast.info('Saved on this device. It will upload automatically when you are back online.');
      else {
        toast.success(`Measurement added to ${treeCode}.`);
        await qc.invalidateQueries({ queryKey: ['tree', treeId] });
        await qc.invalidateQueries({ queryKey: ['map-points'] });
      }
      setDraft(emptyMeasurement());
      setPhotos([]);
      onClose();
    } catch (err) {
      const fields = apiFieldErrors(err);
      if (Object.keys(fields).length) setErrors(fields);
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`New measurement · ${treeCode}`}
      description="Record what you observe today. Measure DBH at 1.3 m above the ground."
      size="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>
            Save measurement
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <MeasurementEditor value={draft} onChange={setDraft} errors={errors} idPrefix="mm" />
        <div>
          <p className="mb-2 text-[13px] font-medium text-ink">Photos (optional)</p>
          <PhotoPicker photos={photos} onChange={setPhotos} />
        </div>
      </div>
    </Modal>
  );
}
