import { validateAirportIcao } from '~/utils/server/vatsim';
import type { VatsimAirportInfo } from '~/utils/server/vatsim';
import { getVatsimAirportData } from '~/utils/server/vatsim/airport-data';
import type { VatsimBooking } from '~/types/data/vatsim';
import type { OzBaysBay } from '~/types/data/bays.ts';

export interface VatsimAirportData {
    metar?: string;
    taf?: string;
    vatInfo?: VatsimAirportInfo | null;
    bookings?: VatsimBooking[];
    hasBays?: boolean;
    activeBays?: OzBaysBay[];
}

export default defineEventHandler(async (event): Promise<VatsimAirportData | undefined> => {
    const validateAirport = await validateAirportIcao(event, true);
    if (!validateAirport) return;

    const { icao } = validateAirport;

    const query = getQuery(event);
    return getVatsimAirportData(icao, {
        includeWeather: query.includeWeather !== '0',
        includeBookings: query.includeBookings !== '0',
        includeInfo: query.includeInfo !== '0',
        includeBays: query.includeBays === '1',
    });
});
