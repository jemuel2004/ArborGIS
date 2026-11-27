/**
 * What a species profile still lacks before it is complete enough for the public and the identification key.
 * Each entry is a SQL condition on the species alias; used by the species list filter and the Admin Dashboard.
 */
export const PROFILE_GAPS = (a = 's') => ({
  description: `coalesce(${a}.description, '') = ''`,
  traits: `NOT EXISTS (SELECT 1 FROM species_traits gt WHERE gt.species_id = ${a}.id)`,
  photo: `NOT EXISTS (SELECT 1 FROM photos gp WHERE gp.species_id = ${a}.id)`,
});

/** True when any part of the profile is missing. */
export const INCOMPLETE_PROFILE_SQL = (a = 's') => `(${Object.values(PROFILE_GAPS(a)).join(' OR ')})`;
