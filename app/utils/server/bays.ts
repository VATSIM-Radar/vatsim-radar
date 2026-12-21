import { getRedisSync, setRedisSync } from '~/utils/server/redis.ts';
import type { OzBaysAirport, OzBaysAirportExtended, OzBaysBay } from '~/types/data/bays.ts';

export async function getBaysAirports(): Promise<OzBaysAirport[]> {
    const cache = await getRedisSync('bays-airports');
    if (cache) return JSON.parse(cache);

    try {
        const { airports } = await $fetch<{ airports: OzBaysAirport[] }>('https://ozbays.org/api/v1/radar/airports');
        await setRedisSync('bays-airports', JSON.stringify(airports), 1000 * 60 * 60 * 24);

        return airports;
    }
    catch (e) {
        await setRedisSync('bays-airports', '[]', 1000 * 60 * 5);
        console.error(e);
        return [];
    }
}

export async function getBaysAirport(icao: string): Promise<OzBaysAirportExtended | null> {
    const cache = await getRedisSync(`bays-airport-${ icao }`);
    if (cache) return JSON.parse(cache);

    try {
        const airport = await $fetch<OzBaysAirportExtended>(`https://ozbays.org/api/v1/radar/airports/${ icao }`);
        await setRedisSync(`bays-airport-${ icao }`, JSON.stringify(airport), 1000 * 60 * 60 * 24);

        return airport;
    }
    catch (e) {
        await setRedisSync('bays-airports', 'null', 1000 * 60 * 5);
        console.error(e);
        return null;
    }
}

export async function getBaysStatuses(icao: string): Promise<OzBaysBay[]> {
    const cache = await getRedisSync(`bays-${ icao }`);
    if (cache) return JSON.parse(cache);

    try {
        let { airports: { icao: bays } } = await $fetch<{ airports: Record<string, OzBaysBay[]> }>(`https://ozbays.org/api/v1/radar/bays/${ icao }`);
        bays = bays.filter(x => x.status !== 'available');
        await setRedisSync(`bays-${ icao }`, JSON.stringify(bays), 1000 * 60);

        return bays;
    }
    catch (e) {
        await setRedisSync(`bays-${ icao }`, '[]', 1000 * 60);
        console.error(e);
        return [];
    }
}
