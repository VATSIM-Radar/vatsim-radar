import { getTransceiverData } from '~/utils/server/vatsim/index';
import { useFacilitiesIds } from '~/utils/data/vatsim';
import { request } from 'undici';
import type {
    DataImagesType,
    DatasetSector,
    RadarDataAirline,
    RadarDataAirlineAll,
    RadarDataAirlinesList,
} from '~/utils/server/storage';
import { radarStorage } from '~/utils/server/storage';
import { wss } from '~/utils/server/vatsim/ws';
import type {
    VatsimAchievementList,
    VatsimBooking,
    VatsimBookingData,
    VatsimController,
    VatsimDivision,
    VatsimExtendedPilot,
    VatsimMandatoryData,
    VatsimNattrak,
    VatsimPrefile,
    VatsimShortenedAircraft,
    VatsimShortenedController,
    VatsimSubDivision,
    VatsimTransceiver,
} from '~/types/data/vatsim';
import { getAircraftIcon } from '~/utils/icons';
import { getFacilityByCallsign, getPilotTrueAltitude } from '~/utils/shared/vatsim';
import {
    calculateArrivalTime,
    calculateDistanceInNauticalMiles,
    calculateProgressPercentage,
} from '~/utils/shared/flight';
import { $fetch } from 'ofetch';
import { XMLParser } from 'fast-xml-parser';
import { getVATSIMIdentHeaders } from '~/utils/server';
import { setRedisData } from '~/utils/server/redis';
import { isDebug } from '~/utils/server/debug';
import type { VatSpyData } from '~/types/data/vatspy';
import type { Coordinate } from 'ol/coordinate.js';
import { createPrivateKey, sign } from 'node:crypto';

export function updateVatsimDataStorage() {
    const data = radarStorage.vatsim.data!;

    const cids = new Set<number>();

    data.pilots = data.pilots.map(x => {
        const coords = [x.longitude, x.latitude];
        const transceiver = getTransceiverData(x.callsign);
        cids.add(x.cid);

        return {
            ...x,
            longitude: coords[0],
            latitude: coords[1],
            frequencies: transceiver.frequencies,
        };
    }).filter((x, index) => x && !data.pilots.some((y, yIndex) => y && y.cid === x.cid && yIndex < index));

    data.general.sups ??= [];
    data.general.adm ??= [];

    for (const controller of data.controllers) {
        if (controller.rating === 11) data.general.sups.push(controller);
        if (controller.rating === 12 && controller.frequency === '199.998') data.general.adm.push(controller);
    }

    data.general.onlineWSUsers = wss.clients.size;

    const prefiles: VatsimPrefile[] = [];

    for (const prefile of data.prefiles) {
        if (!prefile || cids.has(prefile.cid)) continue;

        cids.add(prefile.cid);
        prefiles.push(prefile);
    }

    data.prefiles = prefiles;

    const positions = useFacilitiesIds();

    const observers: VatsimController[] = [];

    data.controllers = data.controllers.filter(controller => {
        if (controller.facility === positions.OBS) {
            observers.push(controller);
            return false;
        }
        let postfix = controller.callsign.split('_').at(-1);
        if (postfix === 'DEP') postfix = 'APP';
        controller.facility = positions[postfix as keyof typeof positions] ?? -1;
        return controller.facility !== -1 && controller.facility !== positions.OBS;
    });

    data.observers = observers;
}

export function updateVatsimMandatoryDataStorage() {
    const data = radarStorage.vatsim.data!;

    const newData: VatsimMandatoryData = {
        timestamp: data.general.update_timestamp,
        timestampNum: new Date(data.general.update_timestamp).getTime(),
        serverTime: Date.now(),
        pilots: [],
    };

    for (const pilot of data.pilots) {
        const coords = [pilot.longitude, pilot.latitude];
        newData.pilots.push([pilot.cid, coords[0], coords[1], getAircraftIcon(pilot).icon, pilot.heading]);
    }

    // newData.controllers = data.controllers.map(x => [x.cid, x.callsign, x.frequency, x.facility]);
    // newData.atis = data.atis.map(x => [x.cid, x.callsign, x.frequency, x.facility]);

    radarStorage.vatsim.mandatoryData = newData;
}

const groundZone = 0.09;

function isAircraftOnGround(zone: Coordinate, aircraft: VatsimShortenedAircraft): boolean {
    return aircraft.longitude < zone[0] + groundZone && aircraft.longitude > zone[0] - groundZone && aircraft.latitude < zone[1] + groundZone && aircraft.latitude > zone[1] - groundZone;
}

async function updateVatsimExtendedPilots() {
    const vatspy = (radarStorage.vatspy)!;

    radarStorage.vatsim.extendedPilots = [];
    const updatePilots: { [key: string]: VatsimExtendedPilot } = {};

    const pilotsToProcess: {
        pilot: VatsimExtendedPilot;
        origPilot: VatsimShortenedAircraft;
    }[] = radarStorage.vatsim.data!.pilots.map(pilot => ({
        pilot: structuredClone(pilot),
        origPilot: pilot,
    }));

    const groundPilots: Record<number, VatSpyData['airports']> = {};

    const filteredPilots = pilotsToProcess.filter(x => x.pilot.groundspeed < 50);

    for (const airport of vatspy.data!.airports) {
        if (airport.isPseudo) continue;
        const zone = [airport.lon, airport.lat];
        for (const pilot of filteredPilots) {
            if (isAircraftOnGround(zone, pilot.pilot)) {
                groundPilots[pilot.pilot.cid] ??= [];
                groundPilots[pilot.pilot.cid].push(airport);
            }
        }
    }

    for (const {
        pilot: extendedPilot,
        origPilot,
    } of pilotsToProcess) {
        let totalDist: number | null = null;

        const groundAirports = groundPilots[extendedPilot.cid] ?? null;

        let groundAirport = (groundAirports && groundAirports?.length > 1)
            ? groundAirports.sort((a, b) => {
                const aDistance = Math.sqrt(Math.pow(extendedPilot.latitude - a.lat, 2) + Math.pow(extendedPilot.longitude - a.lon, 2));
                const bDistance = Math.sqrt(Math.pow(extendedPilot.latitude - b.lat, 2) + Math.pow(extendedPilot.longitude - b.lon, 2));

                return aDistance - bDistance;
            })[0]
            : groundAirports?.[0] ?? null;

        if (groundAirports && groundAirports?.length > 1 && (extendedPilot.flight_plan?.departure || extendedPilot.flight_plan?.arrival)) {
            const airport = groundAirports.find(x => (
                x.icao === extendedPilot.flight_plan?.arrival ||
                x.iata === extendedPilot.flight_plan?.arrival ||
                x.icao === extendedPilot.flight_plan?.departure ||
                x.iata === extendedPilot.flight_plan?.departure
            ));
            if (airport) groundAirport = airport;
        }

        const dep = extendedPilot.flight_plan?.departure && vatspy.data?.keyAirports.realIcao[extendedPilot.flight_plan.departure];
        const arr = extendedPilot.flight_plan?.arrival && vatspy.data?.keyAirports.realIcao[extendedPilot.flight_plan.arrival];

        if (groundAirport?.icao) {
            if (!extendedPilot.flight_plan || groundAirport.icao === extendedPilot.flight_plan.departure) extendedPilot.status = 'depTaxi';
            else extendedPilot.status = 'arrTaxi';

            extendedPilot.airport = groundAirport.icao;
            origPilot.airport = groundAirport.icao;
        }

        if (dep && arr) {
            const pilotCoords = [extendedPilot.longitude, extendedPilot.latitude];
            const depCoords = [dep.lon, dep.lat];
            const arrCoords = [arr.lon, arr.lat];

            totalDist = calculateDistanceInNauticalMiles(depCoords, arrCoords);
            extendedPilot.depDist = calculateDistanceInNauticalMiles(depCoords, pilotCoords);

            if (extendedPilot.status !== 'arrGate' && extendedPilot.status !== 'arrTaxi') {
                extendedPilot.toGoDist = calculateDistanceInNauticalMiles(pilotCoords, arrCoords);
                extendedPilot.toGoPercent = calculateProgressPercentage(pilotCoords, depCoords, arrCoords);
                if (extendedPilot.toGoPercent < 0) extendedPilot.toGoPercent = 0;
                extendedPilot.toGoTime = calculateArrivalTime(pilotCoords, arrCoords, extendedPilot.groundspeed).getTime();

                if (!extendedPilot.airport) {
                    if (extendedPilot.toGoDist < 100) {
                        extendedPilot.airport = arr.icao;
                        origPilot.airport = arr.icao;
                    }
                    else if (extendedPilot.depDist < 40) {
                        extendedPilot.airport = dep.icao;
                        origPilot.airport = dep.icao;
                    }
                }
            }

            if (extendedPilot.status !== 'arrGate' && extendedPilot.status !== 'arrTaxi' && !groundAirport) {
                if (extendedPilot.toGoDist && extendedPilot.toGoDist < 100) {
                    extendedPilot.airport = arr.icao;
                    if (!extendedPilot.status && extendedPilot.toGoDist < 40) {
                        extendedPilot.status = 'arriving';
                    }
                }
                else if (extendedPilot.depDist < 40) {
                    extendedPilot.airport = dep.icao;
                    if (!extendedPilot.status) {
                        extendedPilot.status = 'departed';
                    }
                }
            }
        }
        if (extendedPilot.flight_plan?.altitude) {
            if (Number(extendedPilot.flight_plan?.altitude) < 1000) extendedPilot.flight_plan.altitude = (Number(extendedPilot.flight_plan?.altitude) * 100).toString();

            if (extendedPilot.flight_plan.route) {
                const routeRegex = /(?<waypoint>([A-Z0-9]+))\/([A-Z0-9]+?)(?<level>([FS])([0-9]{2,4}))/g;

                let result: RegExpExecArray | null;
                while ((result = routeRegex.exec(extendedPilot.flight_plan.route)) !== null) {
                    if (!result?.groups?.waypoint || !result.groups.level) continue;
                    extendedPilot.stepclimbs ??= [];

                    const level = result.groups.level;
                    const numLevel = Number(level.slice(1, level.length));
                    let ft = numLevel * 100;
                    if (level.startsWith('S')) ft = numLevel * 10 * 3.2808;

                    if (extendedPilot.stepclimbs[extendedPilot.stepclimbs.length - 1]?.level !== numLevel) {
                        extendedPilot.stepclimbs.push({
                            waypoint: result.groups.waypoint,
                            measurement: level.startsWith('S') ? 'M' : 'FT',
                            level: numLevel,
                            ft,
                        });
                    }
                }
            }

            const pilotAlt = getPilotTrueAltitude(extendedPilot) + 300;
            if (pilotAlt >= Number(extendedPilot.flight_plan?.altitude) && extendedPilot.groundspeed > 50) extendedPilot.status = 'cruising';

            if (extendedPilot.stepclimbs?.length &&
                !extendedPilot.isOnGround &&
                getPilotTrueAltitude(extendedPilot) + 300 >= extendedPilot.stepclimbs.toSorted((a, b) => a.ft - b.ft)[0].ft) {
                extendedPilot.status = 'cruising';
            }
            else if (!extendedPilot.isOnGround && !extendedPilot.status && totalDist && extendedPilot.toGoDist) {
                extendedPilot.status = totalDist / 2 < extendedPilot.toGoDist ? 'climbing' : 'descending';
            }
        }

        if (!extendedPilot.status) {
            extendedPilot.status = 'enroute';
        }

        const oldPilot = radarStorage.vatsim.extendedPilotsMap[extendedPilot.cid];
        const arrival = extendedPilot.flight_plan?.arrival;
        const oldFlightPlan = oldPilot?.flight_plan;

        if (arrival && oldFlightPlan) {
            if (extendedPilot.status === 'departed' || extendedPilot.status === 'climbing' ||
                    extendedPilot.status === 'cruising' || extendedPilot.status === 'enroute' ||
                    extendedPilot.status === 'descending' || extendedPilot.status === 'arriving') {
                if (oldFlightPlan.diverted) {
                    extendedPilot.flight_plan ??= {};

                    if (oldFlightPlan.diverted_arrival !== arrival) {
                        if (oldFlightPlan.diverted_origin === arrival || arrival === 'ZZZZ') {
                            extendedPilot.flight_plan.diverted = false;
                        }
                        else {
                            extendedPilot.flight_plan.diverted_arrival = arrival;
                            extendedPilot.flight_plan.diverted_origin = oldFlightPlan.diverted_origin;
                            extendedPilot.flight_plan.diverted = true;
                        }
                    }
                    else {
                        extendedPilot.flight_plan = {
                            ...extendedPilot.flight_plan,
                            diverted_arrival: oldFlightPlan.diverted_arrival,
                            diverted_origin: oldFlightPlan.diverted_origin,
                            diverted: true,
                        };
                    }
                }
                else if (
                    arrival !== 'ZZZZ' && oldFlightPlan.arrival !== 'ZZZZ' &&
                        oldFlightPlan.arrival && oldFlightPlan.arrival !== arrival &&
                        radarStorage.vatspy.data?.keyAirports.realIcao[oldFlightPlan.arrival] && radarStorage.vatspy.data?.keyAirports.realIcao[arrival] &&
                        extendedPilot.flight_plan?.flight_rules !== 'V'
                ) {
                    extendedPilot.flight_plan = {
                        ...extendedPilot.flight_plan,
                        diverted: true,
                        diverted_arrival: arrival,
                        diverted_origin: oldFlightPlan.arrival,
                    };
                }
            }

            if (extendedPilot.flight_plan) {
                if (oldFlightPlan.departed_at && (extendedPilot.status === 'depGate' || extendedPilot.status === 'depTaxi')) {
                    oldFlightPlan.departed_at = undefined;
                }

                if (oldFlightPlan.arrived_at && (extendedPilot.status !== 'arrTaxi' && extendedPilot.status !== 'arrGate')) {
                    oldFlightPlan.arrived_at = undefined;
                }

                if (!oldFlightPlan.departed_at && extendedPilot.status === 'departed') {
                    extendedPilot.flight_plan.departed_at = new Date().toISOString();
                }
                else if (oldFlightPlan.departed_at) {
                    extendedPilot.flight_plan.departed_at = oldFlightPlan.departed_at;
                }

                if (!oldFlightPlan.arrived_at && extendedPilot.status === 'arrTaxi') {
                    extendedPilot.flight_plan.arrived_at = new Date().toISOString();
                }
                else if (oldFlightPlan.arrived_at) {
                    extendedPilot.flight_plan.arrived_at = oldFlightPlan.arrived_at;
                }
            }
        }

        origPilot.status = extendedPilot.status;
        origPilot.toGoDist = extendedPilot.toGoDist;
        origPilot.airport = extendedPilot.airport;
        origPilot.depDist = extendedPilot.depDist;
        origPilot.arrival = extendedPilot.flight_plan?.arrival;
        origPilot.diverted = extendedPilot.flight_plan?.diverted;
        origPilot.diverted_arrival = extendedPilot.flight_plan?.diverted_arrival;
        origPilot.diverted_origin = extendedPilot.flight_plan?.diverted_origin;

        updatePilots[extendedPilot.cid] = extendedPilot;
        radarStorage.vatsim.extendedPilots.push(extendedPilot);
    }

    radarStorage.vatsim.extendedPilotsMap = updatePilots;
}

export default updateVatsimExtendedPilots;

const xmlParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '',
});

export async function updateSectorsData() {
    const sources = [
        { region: 'AU', url: 'https://raw.githubusercontent.com/vatSys/australia-dataset/master/Sectors.xml' },
        { region: 'NZ', url: 'https://raw.githubusercontent.com/vatSys/new-zealand-dataset/refs/heads/master/Sectors.xml' },
        { region: 'JP', url: 'https://vatjpn.org/media/external/vatsim-radar/Sectors.xml' },
        { region: 'CN', url: 'https://files.vatprc.net/sectors/Sectors.xml' },
    ];

    const datasets = await Promise.all(sources.map(async ({ region, url }): Promise<DatasetSector[]> => {
        try {
            // @ts-expect-error weird responseType error
            const xml = await $fetch<string>(url, { responseType: 'text' });
            const parsed: unknown = xmlParser.parse(xml);
            const sectors = parsed && typeof parsed === 'object' && 'Sectors' in parsed && parsed.Sectors &&
                typeof parsed.Sectors === 'object' && 'Sector' in parsed.Sectors
                ? parsed.Sectors.Sector
                : undefined;

            if (!Array.isArray(sectors)) {
                console.error(`Invalid sectors data for ${ region }: Sectors.Sector is not an array`);
                return [];
            }

            const result: DatasetSector[] = [];
            for (const [index, sector] of sectors.entries()) {
                if (!sector || typeof sector !== 'object' ||
                    typeof sector.Name !== 'string' || !sector.Name ||
                    typeof sector.Callsign !== 'string' || !sector.Callsign ||
                    !((typeof sector.Frequency === 'string' && sector.Frequency) ||
                        (typeof sector.Frequency === 'number' && Number.isFinite(sector.Frequency)))) {
                    console.error(`Invalid sector for ${ region } at index ${ index }:`, sector);
                    continue;
                }

                result.push({
                    fullName: typeof sector.FullName === 'string' ? sector.FullName : '',
                    name: sector.Name,
                    callsign: sector.Callsign,
                    frequency: String(sector.Frequency),
                    region,
                });
            }
            return result;
        }
        catch (error) {
            console.error(`Failed to update sectors for ${ region }:`, error);
            return [];
        }
    }));

    radarStorage.vatsim.sectorsDataset = datasets.flat();
}

let transceiversInProgress = false;

export async function updateTransceivers() {
    if (transceiversInProgress) return;
    try {
        transceiversInProgress = true;
        const transceivers = await $fetch<VatsimTransceiver[]>('https://data.vatsim.net/v3/transceivers-data.json', {
            timeout: 1000 * 30,
            headers: getVATSIMIdentHeaders(),
        });

        radarStorage.vatsim.transceivers = Object.fromEntries(transceivers.map(x => [x.callsign, x.transceivers]));
    }
    catch (e) {
        console.error(e);
    }
    finally {
        transceiversInProgress = false;
    }
}

function mapAirlines(airlines: RadarDataAirline[]): RadarDataAirlinesList {
    return Object.fromEntries(airlines.map(val => {
        return [val.icao, val];
    }));
}

export async function updateAirlines() {
    const data = await $fetch<RadarDataAirlineAll>(!isDebug() ? 'http://data:3000/airlines/all' : 'https://data.vatsim-radar.com/airlines/all', {
        retry: 3,
    });

    const airlines = mapAirlines(data.airlines);
    const virtual = mapAirlines(data.virtual);

    radarStorage.airlines = {
        airlines,
        virtual,
        all: {
            ...virtual,
            ...airlines,
        },
    };
    await setRedisData('data-airlines', radarStorage.airlines, 1000 * 60 * 60 * 24 * 7);
}

export async function updateAirlinesCodes() {
    radarStorage.images = await $fetch<DataImagesType>(!isDebug() ? 'http://data:3000/images' : 'https://data.vatsim-radar.com/images', {
        retry: 3,
    });
    await setRedisData('data-images', radarStorage.images, 1000 * 60 * 60 * 24 * 7);
}

function parseCoordinates(input: string) {
    if (!input.includes('(')) return input;

    const regex = /([A-Z]+\d+W)\s+\(([\d.]+)N\s+-(\d+(?:\.\d*)?)W\)/g;
    const result = [];

    function decimalToCompact(value: number, degreeDigits: number) {
        let degrees = Math.floor(value);
        let decimals = Math.round((value - degrees) * 100);

        if (decimals === 100) {
            degrees++;
            decimals = 0;
        }

        return `${ degrees.toString().padStart(degreeDigits, '0') }${ decimals.toString().padStart(2, '0') }`;
    }

    let match;
    while ((match = regex.exec(input)) !== null) {
        const lat = parseFloat(match[2]);
        const lon = parseFloat(match[3]);

        // Concorde tracks publish compact decimal-degree coordinates; keep the same coordinate semantics as pilot routes.
        result.push(`${ decimalToCompact(lat, 2) }N${ decimalToCompact(lon, 3) }W/${ match[1] }`);
    }

    return result.join(' ');
}

export async function updateNattrak() {
    const data = await $fetch<VatsimNattrak[]>('https://nattrak.vatsim.net/api/v2/tracks/all', {
        retry: 3,
    });

    radarStorage.vatsimStatic.tracks = data.map(x => ({
        ...x,
        last_routeing: parseCoordinates(x.last_routeing),
    }));
    await setRedisData('data-nattrak', radarStorage.vatsimStatic.tracks, 1000 * 60 * 60 * 24 * 7);
}

export async function updateAchievements() {
    const data = await $fetch<{ data: VatsimAchievementList[] }>('https://prams.vatsim.net/api/achievements', {
        retry: 3,
    });

    radarStorage.vatsimStatic.achievements = data.data;
    await setRedisData('data-achievements', radarStorage.vatsimStatic.achievements, 1000 * 60 * 60 * 24 * 7);
}

const bookingsV2 = process.env.VATSIM_BOOKINGS_PBKEY && process.env.VATSIM_BOOKINGS_PRKEY && process.env.VATSIM_BOOKINGS_ENV && !!process.env.VATSIM_BOOKINGS_SSE_PATH;

function getBookingSignature() {
    if (!bookingsV2) return undefined;
    const ts = Math.floor(Date.now() / 1000);

    const key = createPrivateKey(process.env.VATSIM_BOOKINGS_PRKEY!.replace(/\\n/g, '\n'));
    const sig = sign(null, Buffer.from(`${ ts }\nGET\n${ process.env.VATSIM_BOOKINGS_SSE_PATH }`), key).toString('base64');

    return `Signature keyId="${ process.env.VATSIM_BOOKINGS_ENV }", ts="${ ts }", sig="${ sig }"`;
}

function processBooking(booking: VatsimBookingData): VatsimBooking | null {
    createCaches();
    const division = divisionCache[booking.division];
    const subdivision = subDivisionCache[booking.subdivision];
    const atc = createAtcForBooking(booking);
    const startDate = new Date(booking.start.endsWith('Z') ? booking.start : booking.start + 'Z');
    const start = startDate.getTime();
    const endDate = new Date(booking.end.endsWith('Z') ? booking.end : booking.end + 'Z');
    const end = endDate.getTime();

    if (isNaN(start) || isNaN(end) || end - start < 0 || end - start > 1000 * 60 * 60 * 24 * 2) return null;

    return {
        ...booking,
        division: division,
        subdivision: subdivision,
        atc: atc,
        start,
        end,
    };
}

let bookingsBackoff = 1000;
let bookingsInit = false;

export async function initBookings() {
    if (bookingsInit) return;

    try {
        const signature = await getBookingSignature();
        if (!signature) return false;

        if (!bookingsInit) console.info('Using bookings v2');
        bookingsInit = true;

        const res = await request(`${ process.env.VATSIM_BOOKINGS_SSE_DOMAIN }${ process.env.VATSIM_BOOKINGS_SSE_PATH }?snapshot=1`, {
            method: 'GET',
            headers: { accept: 'text/event-stream', authorization: signature },
            bodyTimeout: 60_000, // keep-alive arrives every 25 s
            headersTimeout: 30_000,
        });
        if (res.statusCode !== 200) throw new Error(`feed ${ res.statusCode }`);
        bookingsBackoff = 1000;

        let buf = '';
        for await (const chunk of res.body) {
            buf += chunk.toString('utf8');
            let idx: number;
            while ((idx = buf.indexOf('\n\n')) >= 0) {
                const frame = buf.slice(0, idx);
                buf = buf.slice(idx + 2);
                const data = frame.split('\n').find(l => l.startsWith('data:'))?.slice(5).trim();
                if (!data) continue; // comment / retry / keep-alive
                const msg = JSON.parse(data);
                if (msg.type === 'snapshot') radarStorage.vatsimStatic.bookings = msg.bookings.map((x: VatsimBookingData) => processBooking(x)).filter((x: VatsimBooking | null) => x);
                else if (msg.type?.startsWith('booking.')) {
                    const type = msg.type.slice(8) as 'created' | 'updated' | 'deleted';
                    const booking = msg.booking;

                    const processedBooking = processBooking(booking);
                    if (!processedBooking && type !== 'deleted') continue;

                    if (type === 'created') {
                        const processedBooking = processBooking(booking);
                        if (!processedBooking) continue;
                        radarStorage.vatsimStatic.bookings.push(processedBooking!);
                    }
                    else if (type === 'updated') {
                        const processedBooking = processBooking(booking);
                        if (!processedBooking) continue;
                        const foundBooking = radarStorage.vatsimStatic.bookings.find(x => x.id === booking.id);
                        if (foundBooking) Object.assign(foundBooking, processedBooking!);
                        else radarStorage.vatsimStatic.bookings.push(processedBooking!);
                    }
                    else if (type === 'deleted') {
                        const foundBooking = radarStorage.vatsimStatic.bookings.findIndex(x => x.id === booking.id);
                        if (foundBooking !== -1) radarStorage.vatsimStatic.bookings.splice(foundBooking, 1);
                    }
                }

                setRedisData('data-bookings', radarStorage.vatsimStatic.bookings, 1000 * 60 * 60 * 24 * 7);
            }
        }
        throw new Error('feed closed');
    }
    catch (e) {
        bookingsInit = false;
        console.error('[bookings-feed]', (e as Error).message);
        setTimeout(initBookings, bookingsBackoff);
        bookingsBackoff = Math.min(bookingsBackoff * 2, 30_000);
    }
}

async function fetchV1BookingData(): Promise<VatsimBookingData[] | undefined> {
    try {
        const response = await $fetch<VatsimBookingData[]>('https://atc-bookings.vatsim.net/api/booking', {
            parseResponse: responseText => JSON.parse(responseText),
            timeout: 1000 * 30,
        });
        return response;
    }
    catch (e) {
        console.error(e);
        return undefined;
    }
}

export async function updateBookings() {
    try {
        if (bookingsV2) {
            initBookings();
            return;
        }

        const bookingData = await fetchV1BookingData();
        if (!bookingData) return;

        const bookings = bookingData.map(processBooking).filter(x => x) as VatsimBooking[];

        radarStorage.vatsimStatic.bookings = bookings;

        setRedisData('data-bookings', bookings, 1000 * 60 * 60 * 24 * 7);
    }
    catch (error) {
        console.error('Error in cron job:', error);
    }
}

let divisionCache: { [key: string]: VatsimDivision } = {};
let subDivisionCache: { [key: string]: VatsimSubDivision } = {};
let divisionCacheCreated = 0;
let isEmptyDisivisions = true;
let isEmptySubdivisions = true;

function createCaches(): {
    divisionCache: { [key: string]: VatsimDivision };
    subDivisionCache: { [key: string]: VatsimSubDivision };
} {
    if (!isEmptyDisivisions && !isEmptySubdivisions && Date.now() - divisionCacheCreated < 1000 * 60 * 60 * 24) {
        return { divisionCache, subDivisionCache };
    }

    divisionCache = {};
    subDivisionCache = {};
    isEmptyDisivisions = true;
    isEmptySubdivisions = true;

    for (const division of radarStorage.vatsimStatic.divisions.values()) {
        divisionCache[division.id] = division;
        isEmptyDisivisions = false;
    }
    for (const subdivision of radarStorage.vatsimStatic.subDivisions.values()) {
        subDivisionCache[subdivision.code] = subdivision;
        isEmptySubdivisions = false;
    }

    divisionCacheCreated = Date.now();

    return { divisionCache, subDivisionCache };
}

function createAtcForBooking(booking: VatsimBookingData): VatsimShortenedController {
    return {
        cid: booking.cid,
        name: '',
        callsign: booking.callsign,
        frequency: '123.123',
        facility: getFacilityByCallsign(booking.callsign),
        rating: -1,
        logon_time: '',
        text_atis: [],
        isBooking: true,
    };
}
