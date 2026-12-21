import { handleH3Exception } from '~/utils/server/h3';
import { validateAirportIcao } from '~/utils/server/vatsim';
import { getBaysAirport } from '~/utils/server/bays.ts';
import type { OzBaysAirportExtended } from '~/types/data/bays.ts';

export default defineEventHandler(async (event): Promise<OzBaysAirportExtended | null | undefined> => {
    const icao = await validateAirportIcao(event);
    if (!icao) return;

    try {
        return await getBaysAirport(icao);
    }
    catch (e) {
        handleH3Exception(event, e);
        return;
    }
});
