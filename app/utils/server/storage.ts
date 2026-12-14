import type { VatSpyData } from '~/types/data/vatspy';
import type {
    VatsimData,
    VatsimDivision,
    VatsimEvent,
    VatsimExtendedPilot,
    VatsimMandatoryData,
    VatsimShortenedData,
    VatsimSubDivision,
    VatsimBooking,
    VatsimNattrak,
    VatsimTransceiverFrequency,
    VatsimAchievementList,
    VatsimLiveDataMap,
    VatsimLiveCompactData,
    VatsimLiveCompactDataShort,
    VatsimLiveDataShort,
    VatsimLiveData,
    VatsimStationAlias,
} from '~/types/data/vatsim';
import type { VatDataVersions } from '~/types/data';
import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from 'geojson';
import type { cycles } from '~/utils/server/navigraph/db';
import type { PatreonInfo } from '~/types/data/patreon';

import type { RadarNotam } from '~/utils/shared/vatsim';
import type { CountryCodeEntry } from '~/utils/shared/images.ts';

export interface SimAwareProperties {
    id: string;
    prefix: string[];
    suffix: string;
    name: string;
    label_lat: number;
    label_lon: number;
}

export type SimAwareDataFeature = Feature<MultiPolygon | Polygon, SimAwareProperties>;
export type SimAwareData = FeatureCollection<MultiPolygon | Polygon, SimAwareProperties>;
export interface SimAwareAPIData {
    version: string;
    data: SimAwareData;
}

export interface VatglassesSector {
    min?: number;
    max?: number;
    runways?: {
        icao: string;
        runway: string | string[];
    }[];
    points: string[][];
}
export interface VatglassesAirspace {
    id: string;
    group: string;
    docs?: string[];
    fua?: Record<string, any>[];
    owner?: string[];
    sectors: VatglassesSector[];
}

export interface VatglassesPosition {
    id?: string;
    countryId?: string;
    colours?: {
        online?: string[] | string;
        hex: string;
    }[];
    pre?: string | string[];
    type: string;
    frequency?: string;
    callsign: string;
}

export interface VatglassesAirport {
    icao?: string;
    pre?: string[];
    callsign: string;
    coord?: number[];
    runways?: string[];
    default?: boolean;
    topdown?: string[] | {
        runway: {
            runway: string;
            icao: string;
        };
        topdown: string[];
    }[];
    major?: string;
    end?: {
        [key: string]: { [key: string]: string };
    };
}

export interface VatglassesExtend {
    type?: 'match' | 'override';
    maps: {
        suffix?: string[];
        map?: {
            key: string;
            value: string | string[];
        };
    }[];
}

export interface VatglassesData {
    [key: string]: {
        airports: {
            [key: string]: VatglassesAirport;
        };
        airspace: VatglassesAirspace[];
        callsigns: {
            [key: string]: {
                [key: string]: string;
            };
        };
        groups: {
            [key: string]: {
                name: string;
            };
        };
        positions: {
            [key: string]: VatglassesPosition;
        };
        extend?: VatglassesExtend;
    };
}
export interface VatglassesAPIData {
    version: string;
    data: VatglassesData;
}


export interface VatglassesDynamicData {
    [key: string]: {
        airports: {
            [key: string]: {
                pre?: string[];
                callsign?: string;
                coord?: number[];
                runways?: string[];
                default?: boolean;
                topdown?: string[];
                sector?: string;
                major?: string;
                end?: {
                    [key: string]: { [key: string]: string };
                };
            };
        };
        airspace: {
            [key: string]: string [];
        };
    };
}

export interface VatglassesDynamicAPIData {
    version: string | null;
    data: VatglassesDynamicData | null;
}

interface KafkaExtension {
    date: number;
    deleted: boolean;
}

export interface DatasetSector {
    name: string;
    fullName: string;
    frequency: string;
    callsign: string;
    region?: string;
}

export interface RadarDataAirline {
    icao: string;
    name: string;
    callsign: string;
    sourceAirline?: RadarDataAirline | null;
    virtual: boolean;
    website?: string | null;
    virtualParsed?: boolean;
}

export type RadarDataAirlineAll = {
    airlines: RadarDataAirline[];
    virtual: RadarDataAirline[];
};

export type RadarDataAirlinesList = Record<string, RadarDataAirline>;
export type RadarDataAirlinesAllList = {
    airlines: RadarDataAirlinesList;
    virtual: RadarDataAirlinesList;
    all: RadarDataAirlinesList;
};

export interface SigmetCombined {
    id?: string | null;
    region?: string | null;
    regionName?: string | null;
    type?: string | null;
    dataType: 'sigmet' | 'airsigmet' | 'airmet' | 'gairmet';
    alphaChar?: string | null;
    hazard?: string | null;
    qualifier?: string | number | null;
    timeFrom?: string | null;
    timeTo?: string | null;
    base?: number | string | null;
    top?: number | string | null;
    dir?: string | null;
    spd?: number | null;
    change?: string | null;
    raw?: string | null;
}

export type Sigmet = Feature<Geometry, SigmetCombined>;

export type Sigmets<T = Sigmet['properties']> = FeatureCollection<Geometry, T> & { validUntil?: number };

export interface BARS {
    runways: {
        airportICAO: string;
        runway: string;
        controller: string;
        callsign: string;
        lastUpdate: string;
        expiresAt: string;
    }[];
    stopbars: {
        airportICAO: string;
        runway: string;
        bars: string;
        lastUpdate: string;
    }[];
}

export interface BARSShortItem {
    runway: string;
    bars: [string, boolean][];
}

export type BARSShort = Record<string, BARSShortItem[]>;

export interface VatsimStorage {
    data: VatsimData | null;
    regularData: VatsimShortenedData | null;
    mandatoryData: VatsimMandatoryData | null;

    compactDatafeed: VatsimLiveDataMap | null;

    extendedPilots: VatsimExtendedPilot[];
    extendedPilotsMap: { [key: string]: VatsimExtendedPilot };
    transceivers: Record<string, VatsimTransceiverFrequency[]>;
    notam: RadarNotam | null;
    sectorsDataset: DatasetSector[];
    kafka: {
        pilots: Record<string, Partial<VatsimData['pilots'][0]> & KafkaExtension>;
        atc: Record<string, Partial<VatsimData['atis'][0]> & KafkaExtension>;
        prefiles: Record<string, Partial<VatsimData['prefiles'][0]> & KafkaExtension>;
    };
}

export interface DataImagesType {
    airlines: string[];
    countries: string[];
    countriesData: CountryCodeEntry[];
}

export interface RadarStorage {
    vatspy: {
        version: string;
        data: VatSpyData | null;
    };
    simaware: {
        version: string;
        data: SimAwareData | null;
    };
    vatglasses: {
        data: {
            version: string;
            data: VatglassesData | null;
        };
        dynamicData: VatglassesDynamicAPIData;
        activeData: string | null;
    };
    aeronavPositions:
        {
            fir: string; // the start of the login callsign
            ml: string; // middle latter of the login callsign
            freq: string; // frequency
        }[];
    vatsimStatic: {
        divisions: VatsimDivision[];
        subDivisions: VatsimSubDivision[];
        events: VatsimEvent[];
        bookings: VatsimBooking[];
        tracks: VatsimNattrak[];
        achievements: VatsimAchievementList[];
        aliases: Record<number, VatsimStationAlias[]>;
    };
    vatsimNotam: RadarNotam | null;
    vatsim: VatsimStorage;
    navigraph: typeof cycles;
    navigraphSetUp: boolean;
    patreonInfo: PatreonInfo | null;
    airlines: RadarDataAirlinesAllList;
    images: DataImagesType;
}

export const radarStorage: RadarStorage = {
    vatspy: {
        version: '',
        data: null,
    },
    simaware: {
        version: '',
        data: null,
    },
    vatglasses: {
        data: {
            version: '',
            data: null,
        },
        dynamicData: {
            version: '',
            data: null,
        },
        activeData: null,
    },
    aeronavPositions: [],
    vatsimNotam: null,
    vatsimStatic: {
        divisions: [],
        subDivisions: [],
        events: [],
        bookings: [],
        tracks: [],
        achievements: [],
        aliases: {},
    },
    vatsim: {
        data: null,
        regularData: null,
        mandatoryData: null,
        compactDatafeed: null,
        extendedPilots: [],
        extendedPilotsMap: {},
        transceivers: {},
        sectorsDataset: [],
        notam: null,
        kafka: {
            pilots: {},
            atc: {},
            prefiles: {},
        },
    },
    navigraph: {
        current: '',
        outdated: '',
    },
    navigraphSetUp: false,
    patreonInfo: null,
    airlines: {
        airlines: {},
        virtual: {},
        all: {},
    },
    images: {
        airlines: [],
        countries: [],
        countriesData: [],
    },
};

export function isDataReady(): boolean {
    const event = typeof tryUseNuxtApp !== 'undefined' && tryUseNuxtApp() && useRequestEvent();
    if (event) return event.context.radarStorageReady;

    if (!process.env.NAVIGRAPH_CLIENT_ID) return !!radarStorage.vatspy?.data && !!radarStorage.vatglasses.data && !!radarStorage.vatsim.data && !!radarStorage.simaware?.data;

    return !!radarStorage.vatspy?.data && !!radarStorage.vatglasses.data && !!radarStorage.vatsim.data && !!radarStorage.simaware?.data && radarStorage.navigraphSetUp;
}

export function getDataVersions(): VatDataVersions {
    const vatspy = radarStorage.vatspy;
    const vatsim = radarStorage.vatsim.data;
    const navigraph = radarStorage.navigraph;
    const simaware = radarStorage.simaware;
    const vatglasses = radarStorage.vatglasses.data;

    return {
        vatspy: vatspy!.version,
        vatsim: {
            data: vatsim!.general.update_timestamp,
        },
        navigraph: navigraph!,
        simaware: simaware!.version,
        vatglasses: vatglasses!.version,
    };
}

export function getServerVatsimLiveData(): VatsimLiveData {
    const storage = radarStorage;

    return {
        general: storage.vatsim.regularData!.general,
        pilots: storage.vatsim.regularData!.pilots,
        observers: storage.vatsim.regularData!.observers,
        controllers: radarStorage.vatsim.data!.controllers,
        atis: radarStorage.vatsim.data!.atis,
        prefiles: storage.vatsim.regularData!.prefiles,
        facilities: storage.vatsim.regularData!.facilities,
        ratings: storage.vatsim.regularData!.ratings,
        pilot_ratings: storage.vatsim.regularData!.pilot_ratings,
        military_ratings: storage.vatsim.regularData!.military_ratings,
        bars: radarStorage.vatsim.regularData!.bars,
        fastUpdatesEnabled: storage.vatsim.regularData!.fastUpdatesEnabled,
        notam: storage.vatsim.notam,
    };
}

export function getServerVatsimLiveShortData() {
    return {
        general: radarStorage.vatsim.data!.general,
        pilots: radarStorage.vatsim.regularData!.pilots,
        observers: radarStorage.vatsim.regularData!.observers,
        controllers: radarStorage.vatsim.data!.controllers,
        atis: radarStorage.vatsim.data!.atis,
        prefiles: radarStorage.vatsim.regularData!.prefiles,
        bars: radarStorage.vatsim.regularData!.bars,
        fastUpdatesEnabled: radarStorage.vatsim.regularData!.fastUpdatesEnabled,
        notam: radarStorage.vatsim.notam,
    } satisfies VatsimLiveDataShort;
}

export function getServerVatsimCompactData(): VatsimLiveCompactData {
    const storage = radarStorage;

    return {
        general: storage.vatsim.regularData!.general,
        pilots: storage.vatsim.compactDatafeed?.pilots ?? [],
        observers: storage.vatsim.compactDatafeed?.observers ?? [],
        controllers: radarStorage.vatsim.compactDatafeed?.controllers ?? [],
        atis: radarStorage.vatsim.compactDatafeed?.atis ?? [],
        prefiles: storage.vatsim.compactDatafeed?.prefiles ?? [],
        map: radarStorage.vatsim.compactDatafeed?.map ?? {} as VatsimLiveCompactData['map'],
        facilities: storage.vatsim.regularData!.facilities,
        ratings: storage.vatsim.regularData!.ratings,
        pilot_ratings: storage.vatsim.regularData!.pilot_ratings,
        military_ratings: storage.vatsim.regularData!.military_ratings,
        bars: radarStorage.vatsim.regularData!.bars,
        fastUpdatesEnabled: storage.vatsim.regularData!.fastUpdatesEnabled,
        notam: storage.vatsim.notam,
    };
}

export function getServerVatsimCompactShortData() {
    return {
        general: radarStorage.vatsim.data!.general,
        pilots: radarStorage.vatsim.compactDatafeed?.pilots ?? [],
        observers: radarStorage.vatsim.compactDatafeed?.observers ?? [],
        controllers: radarStorage.vatsim.compactDatafeed?.controllers ?? [],
        atis: radarStorage.vatsim.compactDatafeed?.atis ?? [],
        prefiles: radarStorage.vatsim.compactDatafeed?.prefiles ?? [],
        map: radarStorage.vatsim.compactDatafeed?.map ?? {} as VatsimLiveCompactData['map'],
        bars: radarStorage.vatsim.regularData!.bars,
        fastUpdatesEnabled: radarStorage.vatsim.regularData!.fastUpdatesEnabled,
        notam: radarStorage.vatsim.notam,
    } satisfies VatsimLiveCompactDataShort;
}
