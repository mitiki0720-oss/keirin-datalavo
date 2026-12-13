export function verifiedKdreamsGroupedLineup(race: unknown, context?: { date?: string; venueCode?: string }): string;
export function sameLineupRiderIdentity(left: unknown, right: unknown): boolean;
export function lineupRosterSnapshot(riders: unknown): { carNo: string; registrationNo: string; name: string }[];
export function lineupRosterMatches(left: unknown, right: unknown): boolean;
export function kdreamsRaceIdMatches(raceId: unknown, date: string, venueCode: string, raceNo: number): boolean;

export type LineupCorroboration = {
  version: number; provider: string; date: string; venueCode: string; raceNo: number;
  checkedAt: string; kdreamsRaw: string; kdreamsSourceUrl: string; kdreamsFetchedAt: string;
  entryUrl: string; entryFetchedAt: string; lineupUrl: string; lineupFetchedAt: string;
  positions: { position: number; carNo: string; className?: string }[];
  officialOrder: string; officialGroupedRaw: string;
  officialRoster: { carNo: string; registrationNo: string; name: string }[];
};
export function officialPositionGroups(positions: unknown, officialOrder: unknown, riders: unknown): string;
export function verifiedCorroboratedLineup(race: unknown, context?: { date?: string; venueCode?: string }): string;
export function createLineupCorroboration(race: unknown, officialRace: unknown, context?: { date?: string; venueCode?: string; checkedAt?: string }): LineupCorroboration | null;

export type OfficialLineupReference = Omit<LineupCorroboration, "kdreamsRaw" | "kdreamsSourceUrl" | "kdreamsFetchedAt"> & { startTime: string };
export function officialLineupReferenceRaw(race: unknown, context?: { date?: string; venueCode?: string }): string;
export function createOfficialLineupReference(race: unknown, officialRace: unknown, context?: { date?: string; venueCode?: string; checkedAt?: string }): OfficialLineupReference | null;
export function officialLineupComparison(race: unknown, context?: { date?: string; venueCode?: string }): string;
export function officialPreferredVerifiedLineup(race: unknown, context?: { date?: string; venueCode?: string }): string;
