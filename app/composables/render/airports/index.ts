import type { VatsimShortenedController } from '~/types/data/vatsim';
import type { MapAirportRender } from '~/types/map';
import { globalComputed, isPointInExtent } from '~/composables';
import type { NavigraphAirportData } from '~/types/data/navigraph';
import { getLongestTraconPrefix, getTraconPrefixes, getTraconSuffix } from '~/utils/shared/vatsim';
import type { Map } from 'ol';
import type { SimAwareDataFeature } from '~/utils/server/storage';
import type { UseDataStore } from '~/composables/render/storage';
import type VectorSource from 'ol/source/Vector.js';
import { isMapFeature } from '~/utils/map/entities';
import { wrapAndSliceX } from 'ol/extent.js';
import { transformExtent } from 'ol/proj.js';
import { callsignSplitRegex } from '~/composables/render/update/atc';
import { useMapStore } from '~/store/map.ts';

export interface AirportTraconFeature {
    id: string;
    traconFeature: SimAwareDataFeature;
    controllers: VatsimShortenedController[];
}

export const airportOverlays = globalComputed(() => useMapStore().overlays.filter(x => x.type === 'airport').map(x => x.key));

let settingAirports = false;

export const activeAirportsList = globalComputed(() => {
    const store = useStore();
    const dataStore = useDataStore();

    let list = dataStore.airportsList.value;

    if (!store.config.airports?.length && !store.config.airport) return list;

    if (store.config.airport) {
        list = list[store.config.airport] ? { [store.config.airport]: list[store.config.airport] } : {};
    }
    else if (store.config.hideAllExternal) {
        list = {};

        for (const airport of store.config.airports ?? []) {
            if (dataStore.airportsList.value[airport]) list[airport] = dataStore.airportsList.value[airport];
        }
    }

    for (const airport of store.config.airport ? [store.config.airport!] : store.config.airports!) {
        if (list[airport]) continue;

        const vatspyAirport = dataStore.vatspy.value!.data.keyAirports.realIcao[airport] || dataStore.vatspy.value!.data.keyAirports.icao[airport];
        if (!vatspyAirport) continue;

        list[airport] = {
            atc: [],
            atis: {},
            icao: airport!,
            aircraft: {},
            aircraftCount: 0,
        };
    }

    return list;
});

interface VisibleAirportsResult {
    all: MapAirportRender[];
    visible: DataAirport[];
}

/**
 * @deprecated
 */
export type AirportListItem = DataAirport;

export const simawareCache: Record<string, SimAwareDataFeature[]> = {};
let simawareCacheVersion: string | undefined;

export async function getSimAwareFeatures(dataStore: UseDataStore, prefix: string): Promise<SimAwareDataFeature[]> {
    const version = dataStore.versions.value?.simaware;

    if (version && simawareCacheVersion !== version) {
        for (const key in simawareCache) delete simawareCache[key];
        simawareCacheVersion = version;
    }

    if (simawareCache[prefix]) return simawareCache[prefix];

    // Do not cache an empty result: the IndexedDB dataset can still be updating during startup.
    const features = await dataStore.simaware(prefix) ?? [];
    if (features.length) simawareCache[prefix] = features;

    return features;
}

let matchedAirports: DataAirport[] = [];
let matchedVersion: string | undefined;

async function updateTracons(airportsArr: DataAirport[], dataStore: UseDataStore) {
    const version = dataStore.versions.value?.simaware;
    // Extent changes rebuild the wrappers, while live updates replace the airport objects.
    if (version === matchedVersion && airportsArr.length === matchedAirports.length && airportsArr.every((airport, i) => airport === matchedAirports[i])) return;

    const status = useStore().initStatus.simaware;
    const cached = new Set<string>();

    const featuresById: Record<string, AirportTraconFeature> = {};
    function addFeatureToAirport(sector: SimAwareDataFeature, features: AirportTraconFeature[], controller: VatsimShortenedController) {
        const id = JSON.stringify(sector.properties);

        let existingSector = featuresById[id];

        if (existingSector) {
            if (!existingSector.controllers.some(x => x.callsign === controller.callsign)) {
                existingSector.controllers.push(controller);
            }
        }
        else {
            existingSector = {
                id,
                traconFeature: sector,
                controllers: [controller],
            };

            featuresById[id] = existingSector;

            features.push(existingSector);
        }

        return existingSector;
    }

    const facilities = useFacilitiesIds();

    for (const airport of airportsArr) {
        const features: AirportTraconFeature[] = [];

        const arrAtc = airport.atc.filter(x => !dataStore.atcAddedDuringUpdate.value.has(x.callsign));

        if (!arrAtc.length) {
            airport.features = features;
            continue;
        }

        const callsigns = Array.from(new Set(arrAtc.map(x => x.callsign.split(callsignSplitRegex)[0])));

        const traconFeatures: SimAwareDataFeature[] = [];

        for (const callsign of callsigns) {
            traconFeatures.push(...await getSimAwareFeatures(dataStore, callsign));
            cached.add(callsign);
        }

        let finalFeatures: [controller: VatsimShortenedController, sector: SimAwareDataFeature][] = [];

        const prefixesList: Record<string, { sector: SimAwareDataFeature; length: number }[]> = {};
        const suffixesList: Record<string, boolean> = {};

        for (const sector of traconFeatures) {
            const prefixes = getTraconPrefixes(sector);
            const suffix = getTraconSuffix(sector);

            for (const controller of arrAtc) {
                if (controller.facility !== facilities.APP && !suffix) continue;
                const matchedPrefix = getLongestTraconPrefix(controller.callsign, prefixes);

                if (
                    (!suffix || controller.callsign.endsWith(suffix)) &&
                    matchedPrefix
                ) {
                    finalFeatures.push([controller, sector]);
                    prefixesList[controller.callsign] ??= [];
                    prefixesList[controller.callsign].push({ sector, length: matchedPrefix.length });
                    suffixesList[controller.callsign] ||= !!suffix;
                    continue;
                }
            }
        }

        finalFeatures = finalFeatures.filter(x => !suffixesList[x[0].callsign] || x[1].properties.suffix);

        finalFeatures.forEach(([controller, sector]) => {
            let itemLength = 0;
            let maxLength = 1;

            for (const item of prefixesList[controller.callsign]!) {
                if (item.sector === sector) itemLength = item.length;
                else if (item.length > maxLength) maxLength = item.length;
            }

            if (itemLength < maxLength) return;

            addFeatureToAirport(sector, features, controller);
        });
        airport.features = features;
    }

    for (const key in simawareCache) {
        if (!cached.has(key)) delete simawareCache[key];
    }

    // Retry on the next render if IndexedDB was still being populated.
    if (status === true || status === 'notRequired') {
        matchedAirports = airportsArr;
        matchedVersion = version;
    }
}

export const getRenderAirportsList = async ({ airports, visibleAirports }: {
    airports: MapAirportRender[];
    visibleAirports: DataAirport[];
}): Promise<DataAirport[]> => {
    const dataStore = useDataStore();

    let airportsArr: DataAirport[] = [];

    for (const { airport } of airports) {
        airportsArr.push(airport);
    }

    await updateTracons(airportsArr, dataStore);

    const visibleMap = Object.fromEntries(visibleAirports.map(x => [x.icao, x]));

    const overlays = airportOverlays().value;

    if (getKeyedValueFromSettings('map.preferences.airports.showMode') !== 'allExisting' || useMapStore().zoom < getKeyedValueFromSettings('map.preferences.airports.showZoomLimit')) {
        airportsArr = airportsArr.filter(x => x.atc.length || x.aircraftCount || overlays.includes(x.icao));
    }
    dataStore.vatsim.parsedAirports.value = Object.fromEntries(airportsArr.map(x => [x.icao, Object.assign(x, { visible: !!visibleMap[x.icao] })]));

    return airportsArr;
};

const airportList = activeAirportsList();

export async function getInitialAirportsList({ navigraphData, source, map }: {
    navigraphData: Ref<Record<string, NavigraphAirportData>>;
    source: VectorSource;
    map: Map;
}): Promise<VisibleAirportsResult | null> {
    const dataStore = useDataStore();
    if (settingAirports || !dataStore.vatspy.value || !map) return null;
    settingAirports = true;

    const store = useStore();
    const mapStore = useMapStore();
    const overlays = airportOverlays().value;

    try {
        const extent = mapStore.extent.slice();
        extent[0] -= 0.9;
        extent[1] -= 0.9;
        extent[2] += 0.9;
        extent[3] += 0.9;

        const realExtent = wrapAndSliceX(transformExtent(mapStore.extent, 'EPSG:4326', 'EPSG:3857'), map.getView().getProjection(), true);

        const _visibleFeatures = realExtent.flatMap(x => source.getFeaturesInExtent(transformExtent(x, 'EPSG:3857', 'EPSG:4326'), map.getView().getProjection()));

        const visibleFeatures = new Set(_visibleFeatures.map(x => {
            const properties = x.getProperties();
            if (isMapFeature('airport', properties)) {
                return properties.icao;
            }

            return null;
        }).filter(x => x));

        const airports = airportList.value;

        for (const airport of airportOverlays().value) {
            if (!airports[airport]) {
                airports[airport] = {
                    icao: airport,
                    aircraft: {},
                    atis: {},
                    atc: [],
                    aircraftCount: 0,
                };
                triggerRef(airportList);
            }
        }

        const visibleAirports: DataAirport[] = [];
        const visibleNavigraphAirports = new Set<string>();
        const list: MapAirportRender[] = [];

        await Promise.all(Object.values(airports).map(async x => {
            if (!x) return;
            const vatAirport = dataStore.vatspy.value!.data.keyAirports.realIata[x.iata ?? ''] ??
                dataStore.vatspy.value!.data.keyAirports.realIcao[x.icao ?? ''] ??
                dataStore.vatspy.value!.data.keyAirports.iata[x.iata ?? ''] ??
                dataStore.vatspy.value!.data.keyAirports.icao[x.icao ?? ''];

            const coordinates = vatAirport ? [vatAirport.lon, vatAirport.lat] : null;

            const result: MapAirportRender = {
                airport: x,
                visible: overlays.includes(x.icao) || visibleFeatures.has(x.icao) || (!coordinates || isPointInExtent(coordinates, extent)),
            };

            if (result.visible) {
                visibleAirports.push(result.airport);
                visibleNavigraphAirports.add(result.airport.icao);
            }
            else {
                delete navigraphData.value[result.airport.icao];
            }

            list.push(result);
        }));

        if (mapStore.zoom > 12) {
            await Promise.all(visibleAirports.map(async airport => {
                if (!dataStore.vatspy.value!.data.keyAirports.realIcao[airport.icao] || navigraphData.value[airport.icao]) return {};

                const params = new URLSearchParams();
                params.set('v', store.version);
                params.set('layout', (store.user?.hasCharts && store.user?.hasFms && getKeyedValueFromSettings('map.navigraph.airport.enabled')) ? '1' : '0');

                navigraphData.value[airport.icao] = await $fetch<NavigraphAirportData>(`/api/data/navigraph/airport/${ airport.icao }?${ params.toString() }`);
            }));
        }
        else {
            navigraphData.value = {};
        }

        for (const icao in navigraphData.value) {
            if (!visibleNavigraphAirports.has(icao)) delete navigraphData.value[icao];
        }

        return {
            all: list,
            visible: visibleAirports,
        };
    }
    finally {
        settingAirports = false;
    }
}
