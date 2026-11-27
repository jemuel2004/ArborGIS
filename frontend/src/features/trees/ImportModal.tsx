import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import type { ImportReport } from '@shared/types';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/feedback-context';
import { Checkbox } from '@/components/ui/Form';
import { Modal } from '@/components/ui/Modal';
import { api, errorMessage } from '@/services/api';
import { useAuth } from '@/hooks/auth';

/** Two-step bulk import: validate the whole file first, then import only when it is error-free. */
export function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [markVerified, setMarkVerified] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('data', JSON.stringify({ dryRun, markVerified }));
      const result = await api.upload<ImportReport>('/api/trees/import', form);
      setReport(result);
      if (!dryRun && result.created > 0) {
        toast.success(`${result.created.toLocaleString('en-PH')} trees imported.`);
        await qc.invalidateQueries({ queryKey: ['trees'] });
        await qc.invalidateQueries({ queryKey: ['map-points'] });
        close();
      }
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    setFile(null);
    setReport(null);
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Import trees"
      description="Upload a CSV (columns: latitude, longitude, scientific_name, dbh_cm, height_m, health, observed_on, origin, status, locality, notes) or a GeoJSON file of points."
      size="lg"
      footer={
        <>
          <Button onClick={close}>Cancel</Button>
          {report && report.errors.length === 0 && report.validRows > 0 ? (
            <Button variant="primary" loading={busy} onClick={() => void send(false)}>
              Import {report.validRows.toLocaleString('en-PH')} trees
            </Button>
          ) : (
            <Button variant="primary" disabled={!file} loading={busy} onClick={() => void send(true)}>
              Check file
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-4">
        <label className="flex cursor-pointer items-center gap-3 rounded-lg border-2 border-dashed border-line px-4 py-5 hover:border-accent hover:bg-accent-soft/40">
          <FileUp className="size-6 text-accent-ink" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-medium text-ink">{file ? file.name : 'Choose a .csv or .geojson file'}</span>
            <span className="text-[12.5px] text-ink-3">Up to 5 MB and 5,000 trees. Species must already be in the catalog.</span>
          </span>
          <input
            type="file"
            accept=".csv,.geojson,.json,text/csv,application/geo+json,application/json"
            className="sr-only"
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setReport(null);
            }}
          />
        </label>
        {can('records.verify') && (
          <Checkbox
            label="Mark imported trees as verified"
            description="Only for datasets already checked by an expert."
            checked={markVerified}
            onChange={(e) => {
              setMarkVerified(e.target.checked);
              setReport(null);
            }}
          />
        )}
        {report && (
          <div className="rounded-lg border border-line p-4" aria-live="polite">
            <p className="text-[14px] text-ink">
              <strong>{report.validRows.toLocaleString('en-PH')}</strong> of {report.totalRows.toLocaleString('en-PH')} rows are valid.
            </p>
            {report.errors.length > 0 ? (
              <>
                <p className="mt-1 text-[13px] text-danger-ink">Fix these rows and check the file again:</p>
                <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-[12.5px] text-ink-2">
                  {report.errors.map((e) => (
                    <li key={`${e.row}-${e.message}`}>
                      <span className="tabular font-medium text-ink">Row {e.row}:</span> {e.message}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p className="mt-1 text-[13px] text-success-ink">Everything looks good – ready to import.</p>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
