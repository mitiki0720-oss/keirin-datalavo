export function verifiedKdreamsGroupedLineup(race: unknown, context?: { date?: string; venueCode?: string }): string;
export function sameLineupRiderIdentity(left: unknown, right: unknown): boolean;
export function lineupRosterSnapshot(riders: unknown): { carNo: string; registrationNo: string; name: string }[];
export function lineupRosterMatches(left: unknown, right: unknown): boolean;
export function kdreamsRaceIdMatches(raceId: unknown, date: string, venueCode: string, raceNo: number): boolean;
