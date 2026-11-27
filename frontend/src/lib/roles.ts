import { BadgeCheck, Binoculars, ShieldCheck, UserRound, type LucideIcon } from 'lucide-react';
import type { Role } from '@shared/constants';
import type { Tone } from '@/components/ui/Badge';

/**
 * How each role is shown everywhere – sidebar tag, profile card, account menu, settings: a short name for tight
 * spots, its own colour and an icon, so an Expert validator or Field monitor never looks like an Administrator.
 */
export const ROLE_DISPLAY: Record<Role, { short: string; tone: Tone; icon: LucideIcon }> = {
  admin: { short: 'Admin', tone: 'warning', icon: ShieldCheck },
  expert: { short: 'Expert', tone: 'info', icon: BadgeCheck },
  monitor: { short: 'Monitor', tone: 'accent', icon: Binoculars },
  contributor: { short: 'Contributor', tone: 'neutral', icon: UserRound },
};
