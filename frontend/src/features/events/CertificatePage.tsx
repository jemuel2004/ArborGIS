import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { Link, useParams } from 'react-router';
import type { CertificateDTO } from '@shared/types';
import { LogoMark } from '@/layouts/Logo';
import { Button } from '@/components/ui/Button';
import { ErrorState, LoadingPage } from '@/components/ui/States';
import { api } from '@/services/api';
import { fmt } from '@/lib/format';
import { useTitle } from '@/hooks';

/** Printable certificate of participation (A4 landscape). */
export default function CertificatePage() {
  const id = Number(useParams().id);
  useTitle('Certificate of participation');
  const { data, isLoading, error } = useQuery({
    queryKey: ['certificate', id],
    queryFn: async () => (await api.get<{ certificate: CertificateDTO }>(`/api/events/${id}/certificate`)).certificate,
  });
  if (isLoading) return <LoadingPage />;
  if (error || !data) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <ErrorState error={error} />
        <p className="text-center">
          <Link to={`/events/${id}`} className="text-accent-ink hover:underline">
            Back to the event
          </Link>
        </p>
      </div>
    );
  }
  const c = data;
  return (
    <div className="min-h-dvh bg-canvas p-4 sm:p-8">
      <style>{'@media print { @page { size: A4 landscape; margin: 0; } }'}</style>
      <div className="no-print mx-auto mb-4 flex max-w-4xl justify-between">
        <Link to={`/events/${id}`} className="inline-flex items-center gap-1 text-[14px] text-ink-2 hover:text-ink">
          <ArrowLeft className="size-4" aria-hidden /> Back to event
        </Link>
        <Button variant="primary" icon={<Printer />} onClick={() => window.print()}>
          Print or save as PDF
        </Button>
      </div>
      <article className="mx-auto aspect-[1.414] max-w-4xl rounded-xl border-[10px] border-double border-[#18794e] bg-white p-8 text-center text-[#141413] shadow-lg print:max-w-none print:rounded-none print:shadow-none sm:p-14">
        <div className="flex h-full flex-col items-center justify-between">
          <div className="flex flex-col items-center">
            <LogoMark className="size-14" />
            <p className="mt-3 text-[13px] font-semibold uppercase tracking-[0.3em] text-[#18794e]">ArborGIS</p>
          </div>
          <div>
            <h1 className="text-[2rem] font-semibold tracking-tight sm:text-[2.6rem]">Certificate of Participation</h1>
            <p className="mt-4 text-[15px] text-[#52514e]">This certifies that</p>
            <p className="mt-2 text-[1.8rem] font-semibold sm:text-[2.2rem]">{c.participant}</p>
            {c.organization && <p className="text-[15px] text-[#52514e]">{c.organization}</p>}
            <p className="mx-auto mt-4 max-w-2xl text-[15px] leading-relaxed text-[#52514e]">
              took part in <strong className="text-[#141413]">{c.event.title}</strong> held at {c.event.locationName} on {fmt.date(c.event.startsAt)}
              {c.treesPlanted > 0 && <>, where {fmt.number(c.treesPlanted)} native seedlings were planted</>}.
            </p>
          </div>
          <div className="flex w-full flex-wrap items-end justify-between gap-6 text-left text-[13px] text-[#52514e]">
            <div>
              <div className="mb-1 h-px w-56 bg-[#141413]" />
              {c.organizer ?? 'Event organizer'}
              <br />
              Organizer
            </div>
            <div className="text-right">
              Certificate no. {c.certificateNo}
              <br />
              Issued {fmt.date(c.issuedAt)}
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}
