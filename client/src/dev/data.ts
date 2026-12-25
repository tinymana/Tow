import { TRUCKS, TRUCK_TYPES } from '../../../shared/data';
export const D = { types: TRUCK_TYPES, len: Object.fromEntries(TRUCK_TYPES.map(t => [t, TRUCKS[t].spec.len])) as Record<string, number>, paints: ['#f2b417', '#b5261f', '#1f4f9c', '#f2f2ee', '#d5571f', '#20242a', '#3c7a48', '#1f87a8'], accents: ['#20242a', '#ffffff', '#ffffff', '#1f3f7c', '#20242a', '#c8282a', '#f2b417', '#ffffff'] };
