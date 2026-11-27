import { useState } from 'react';
import {
  CircleAlert,
  CircleCheck,
  CircleDashed,
  CircleX,
  Clock,
  EyeOff,
  Flame,
  Globe,
  Landmark,
  Leaf,
  PencilLine,
  ShieldAlert,
  Sprout,
  TriangleAlert,
} from 'lucide-react';
import {
  DENR_LABELS,
  HEALTH_LABELS,
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_STATUS_LABELS,
  IUCN_LABELS,
  PUBLISH_STATUS_HINTS,
  PUBLISH_STATUS_LABELS,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  SPECIES_ORIGIN_LABELS,
  TREE_STATUS_LABELS,
  VERIFICATION_LABELS,
  type DenrStatus,
  type HealthState,
  type IncidentSeverity,
  type IncidentStatus,
  type IucnStatus,
  type PublishStatus,
  type Role,
  type SpeciesOrigin,
  type TreeStatus,
  type VerificationStatus,
} from '@shared/constants';
import { Badge, type Tone } from '@/components/ui/Badge';
import { ROLE_DISPLAY } from '@/lib/roles';

/** A person's role, e.g. "Expert validator", in its own colour; hovering explains what the role may do. */
export function RoleBadge({ role }: { role: Role }) {
  const display = ROLE_DISPLAY[role];
  return (
    <Badge tone={display.tone} icon={<display.icon aria-hidden />} title={ROLE_DESCRIPTIONS[role]}>
      {ROLE_LABELS[role]}
    </Badge>
  );
}

const IUCN_TONE: Record<IucnStatus, Tone> = {
  EX: 'danger',
  EW: 'danger',
  CR: 'danger',
  EN: 'danger',
  VU: 'warning',
  NT: 'info',
  LC: 'success',
  DD: 'neutral',
};

export function IucnBadge({ status }: { status: IucnStatus | null }) {
  if (!status) return null;
  return (
    <Badge tone={IUCN_TONE[status]} title={`IUCN Red List: ${IUCN_LABELS[status]}`}>
      IUCN {status}
    </Badge>
  );
}

export function DenrBadge({ status }: { status: DenrStatus | null }) {
  if (!status) return null;
  return (
    <Badge tone={status === 'OTS' ? 'warning' : status === 'VU' ? 'warning' : 'danger'} icon={<Landmark />} title={`DENR national list: ${DENR_LABELS[status]}`}>
      DENR {status}
    </Badge>
  );
}

export function ThreatenedBadge({ show = true }: { show?: boolean }) {
  if (!show) return null;
  return (
    <Badge tone="danger" icon={<ShieldAlert />} title="Threatened in the Philippines">
      Threatened
    </Badge>
  );
}

export function OriginBadge({ origin }: { origin: SpeciesOrigin }) {
  const tone: Record<SpeciesOrigin, Tone> = { endemic: 'accent', native: 'success', introduced: 'neutral', invasive: 'warning' };
  return (
    <Badge tone={tone[origin]} icon={origin === 'endemic' || origin === 'native' ? <Leaf /> : origin === 'invasive' ? <TriangleAlert /> : undefined}>
      {SPECIES_ORIGIN_LABELS[origin]}
    </Badge>
  );
}

export function VerificationBadge({ status }: { status: VerificationStatus }) {
  const map: Record<VerificationStatus, { tone: Tone; icon: React.ReactNode }> = {
    verified: { tone: 'success', icon: <CircleCheck /> },
    pending: { tone: 'warning', icon: <Clock /> },
    rejected: { tone: 'danger', icon: <CircleX /> },
  };
  return (
    <Badge tone={map[status].tone} icon={map[status].icon}>
      {VERIFICATION_LABELS[status]}
    </Badge>
  );
}

export function HealthBadge({ health }: { health: HealthState }) {
  const map: Record<HealthState, Tone> = { healthy: 'success', stressed: 'warning', diseased: 'warning', damaged: 'danger', dead: 'neutral' };
  return (
    <Badge tone={map[health]} icon={health === 'healthy' ? <Sprout /> : health === 'dead' ? <CircleX /> : <CircleAlert />}>
      {HEALTH_LABELS[health]}
    </Badge>
  );
}

export function TreeStatusBadge({ status }: { status: TreeStatus }) {
  if (status === 'alive') return null;
  return (
    <Badge tone="neutral" icon={<CircleDashed />}>
      {TREE_STATUS_LABELS[status]}
    </Badge>
  );
}

export function MaskedBadge({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <Badge tone="info" icon={<EyeOff />} title="The exact location of this sensitive species is hidden from the public">
      Location generalised
    </Badge>
  );
}

/** Draft / Published / Unpublished – the publishing state of content in the Admin Panel. */
export function PublishStatusBadge({ status }: { status: PublishStatus }) {
  const map: Record<PublishStatus, { tone: Tone; icon: React.ReactNode }> = {
    draft: { tone: 'warning', icon: <PencilLine /> },
    published: { tone: 'success', icon: <Globe /> },
    unpublished: { tone: 'neutral', icon: <EyeOff /> },
  };
  // Pops when the status changes (e.g. right after Publish), not on first render.
  const [shown, setShown] = useState(status);
  const [changed, setChanged] = useState(false);
  if (shown !== status) {
    setShown(status);
    setChanged(true);
  }
  return (
    <Badge key={status} tone={map[status].tone} icon={map[status].icon} title={PUBLISH_STATUS_HINTS[status]} className={changed ? 'animate-pop' : undefined}>
      {PUBLISH_STATUS_LABELS[status]}
    </Badge>
  );
}

export function IncidentStatusBadge({ status }: { status: IncidentStatus }) {
  const tone: Record<IncidentStatus, Tone> = { submitted: 'warning', verified: 'info', in_progress: 'info', resolved: 'success', rejected: 'neutral' };
  return <Badge tone={tone[status]}>{INCIDENT_STATUS_LABELS[status]}</Badge>;
}

export function SeverityBadge({ severity }: { severity: IncidentSeverity }) {
  const tone: Record<IncidentSeverity, Tone> = { low: 'neutral', medium: 'warning', high: 'danger', critical: 'danger' };
  return (
    <Badge tone={tone[severity]} icon={severity === 'critical' ? <Flame /> : severity === 'high' ? <TriangleAlert /> : undefined}>
      {INCIDENT_SEVERITY_LABELS[severity]}
    </Badge>
  );
}
