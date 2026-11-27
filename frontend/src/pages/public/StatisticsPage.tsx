import { Page, PageHeader } from '@/components/ui/Layout';
import { StatsOverview } from '@/features/stats/StatsOverview';

export default function StatisticsPage() {
  return (
    <Page wide>
      <PageHeader
        title="Statistics"
        description="What the community has recorded so far – counted from tree records verified by experts and from published planting sites."
      />
      <StatsOverview source="public" />
    </Page>
  );
}
