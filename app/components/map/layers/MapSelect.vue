<template>
    <div ref="select">
        <map-html-overlay
            v-if="contextMenu"
            model-value
            persistent
            :settings="{
                position: contextMenu.coordinate,
                positioning: 'top-center',
                stopEvent: true,
            }"
            :z-index="5"
            @close="contextMenu = null"
            @mouseleave="!($event.relatedTarget as HTMLDivElement)?.closest('#teleports') && (contextMenu = null)"
            @pointermove.stop
            @update:modelValue="contextMenu = null"
        >
            <popup-map-info
                class="select__menu"
                content-padding="0"
            >
                <ui-menu
                    item-padding="8px 12px"
                    :items="contextMenu.items"
                    @click="contextMenu = null"
                >
                    <template #default="{ item }">
                        <div class="select__container">
                            <ui-text type="3b">
                                {{item.title}}
                            </ui-text>
                            <div
                                v-if="item.key"
                                class="select__actions"
                            >
                                <template v-if="item.key === 'pilot-details'">
                                    <ui-button
                                        :href="`https://stats.vatsim.net/stats/${ item.cid }`"
                                        target="_blank"
                                        type="link"
                                        @click="contextMenu = null"
                                    >
                                        <template #icon>
                                            <stats-icon/>
                                        </template>
                                    </ui-button>
                                    <ui-button
                                        v-if="item.name"
                                        type="link"
                                    >
                                        <template #icon>
                                            <settings-favorite-list
                                                :cid="item.cid"
                                                is-popup
                                                :name="item.name"
                                            />
                                        </template>
                                    </ui-button>
                                </template>
                                <template v-if="item.key === 'pilot-route'">
                                    <ui-button
                                        type="link"
                                        @click="item.onClick"
                                    >
                                        <template #icon>
                                            <path-icon/>
                                        </template>
                                    </ui-button>
                                </template>
                                <template v-if="item.key.startsWith('pilot') && item.airport">
                                    <ui-button
                                        type="link"
                                        @click="store.metarRequest = [item.airport]"
                                    >
                                        <template #icon>
                                            <weather-icon/>
                                        </template>
                                    </ui-button>
                                </template>
                            </div>
                        </div>
                    </template>
                </ui-menu>
            </popup-map-info>
        </map-html-overlay>
        <map-html-overlay
            v-else-if="multiSelectCoordinate"
            :key="String(multiSelectCoordinate)"
            model-value
            persistent
            :settings="{
                position: multiSelectCoordinate,
                positioning: 'top-center',
                stopEvent: true,
            }"
            :z-index="5"
            @close="multiSelectCoordinate = null"
            @mouseleave="multiSelectCoordinate = null"
            @pointermove.stop
            @update:modelValue="multiSelectCoordinate = null"
        >
            <popup-map-info content-padding="0">
                <template #title>
                    Open overlay for...
                </template>

                <ui-menu class="select__overlay-menu" :items="multiSelectMenu"/>
            </popup-map-info>
        </map-html-overlay>
        <component
            :is="openedOverlay.component"
            v-else-if="openedOverlay"
            :payload="openedOverlay?.payload"
            @close="[openedOverlay = null, selectFeature(false)]"
            @id="openedOverlay && (openedOverlay.id = $event)"
        />
        <popup-fullscreen
            v-if="bookmarkOpen"
            model-value
        >
            <template #title>
                New bookmark for {{bookmarkOpen}}
            </template>
            <div class="__info-sections">
                <ui-input-text v-model="bookmarkName">
                    Name
                </ui-input-text>
                <settings-bookmark-options
                    :airport="bookmarkOpen"
                    :bookmark
                />
                <ui-button
                    :disabled="!bookmarkName || store.bookmarks.some(x => x.name.toLowerCase() === bookmarkName?.toLowerCase())"
                    size="S"
                    @click="createBookmark"
                >
                    Save
                </ui-button>
            </div>
        </popup-fullscreen>
    </div>
</template>

<script lang="ts" setup>
import type { ShallowRef } from 'vue';
import type { Feature, Map } from 'ol';
import type { SelectEvent, FilterFunction } from 'ol/interaction/Select.js';
import Select from 'ol/interaction/Select.js';
import { pointerMove, always, singleClick } from 'ol/events/condition.js';
import type { Condition } from 'ol/events/condition.js';
import type { PartialRecord } from '~/types';
import type { RadarEventPayload } from '~/composables/vatsim/events';
import type {
    FeatureAirport,
    MapFeaturesType,
    FeatureAirportAtc,
    FeatureAircraft,
} from '~/utils/map/entities';
import {
    getMapFeature,
    globalMapEntities,
    isMapFeature,
} from '~/utils/map/entities';
import MapPopupAirport from '~/components/map/popups/MapPopupAirport.vue';
import MapPopupAirportCounter from '~/components/map/popups/MapPopupAirportCounter.vue';
import MapPopupAircraft from '~/components/map/popups/MapPopupAircraft.vue';
import MapPopupSigmet from '~/components/map/popups/MapPopupSigmet.vue';
import MapPopupNavigraph from '~/components/map/popups/MapPopupNavigraph.vue';
import MapPopupStand from '~/components/map/popups/MapPopupStand.vue';
import { parseNavigraphStand } from '~/utils/map/stands';
import MapHtmlOverlay from '~/components/map/MapHtmlOverlay.vue';
import type { Coordinate } from 'ol/coordinate.js';
import PopupMapInfo from '~/components/popups/PopupMapInfo.vue';
import UiMenu from '~/components/ui/data/UiMenu.vue';
import type { UIMenuItem } from '~/components/ui/data/UiMenu.vue';
import { useIsMobile, useIsTouch } from '~/composables';
import { useSettingValueFromFunc } from '~/composables/settings/v2/utils';
import UiText from '~/components/ui/text/UiText.vue';
import UiButton from '~/components/ui/buttons/UiButton.vue';
import WeatherIcon from '~/assets/icons/kit/weather.svg?component';
import StatsIcon from '~/assets/icons/kit/stats.svg?component';
import PathIcon from 'assets/icons/kit/path.svg?component';
import SettingsFavoriteList from '~/components/features/settings/SettingsFavoriteList.vue';
import SettingsBookmarkOptions from '~/components/features/settings/SettingsBookmarkOptions.vue';
import PopupFullscreen from '~/components/popups/PopupFullscreen.vue';
import UiInputText from '~/components/ui/inputs/UiInputText.vue';
import type { UserBookmark } from '~/utils/server/handlers/bookmarks';
import { sendUserPreset } from '~/composables/fetchers';

const map = inject<ShallowRef<Map | null>>('map')!;
let hoverSelect: Select | undefined;
let clickSelect: Select | undefined;
let rightClickSelect: Select | undefined;

function multiSelectCleanup() {
    if (multiSelectFeatures.value.length <= 1) return;

    const features = clickSelect?.getFeatures()?.getArray() ?? [];
    for (const selectedFeature of features) {
        if (!multiSelectFeatures.value.some(x => x.feature === selectedFeature)) {
            clickSelect?.deselectFeature(selectedFeature);
        }
    }

    multiSelectCoordinate.value = null;
    multiSelectFeatures.value = [];
}

const contextMenu = shallowRef<{
    coordinate: Coordinate;
    items: UIMenuItem[];
} | null>(null);
const multiSelectCoordinate = shallowRef<Coordinate | null>(null);
const multiSelectFeatures = shallowRef<{ definition: Definition; feature: Feature }[]>([]);
const multiSelectMenu = computed<UIMenuItem[]>(() => {
    return multiSelectFeatures.value.map(({ feature, definition }) => {
        const properties = feature.getProperties();

        const payload: RadarEventPayload<any> = {
            coordinate: multiSelectCoordinate.value!,
            feature,
            additionalPayload: undefined,
        };

        if (isMapFeature('sigmet', properties)) {
            return {
                title: 'SIGMETs',
                onClick: () => definition.click?.(payload),
            };
        }

        if (isMapFeature('sector-vatglasses', properties)) {
            return {
                title: `VATGlasses sector ${ properties.positionId } for ${ properties.atc.map(x => x.callsign).join(', ') }`,
                onClick: () => definition.click?.(payload),
            };
        }

        if (isMapFeature('navigraph', properties)) {
            const title = [
                properties.dbType,
                properties.name ?? properties.ident ?? properties.waypoint ?? properties.identifier ?? properties.key,
            ].filter(Boolean).join(' / ');

            return {
                title: `Navigraph feature (${ title })`,
                onClick: () => definition.click?.(payload),
            };
        }

        return {
            title: `Unknown feature ${ properties.type }`,
            onClick: () => {
                console.log(properties);
            },
        };
    });
});

type EventType = 'click' | 'hover' | 'rightClick';

const store = useStore();
const mapStore = useMapStore();
const bookmarkOpen = ref(null as string | null);

// TODO: refactor
const bookmarkName = ref<string | null>('');
const bookmark = ref<UserBookmark>({ zoom: 14 });
const createBookmark = async () => {
    await sendUserPreset(bookmarkName.value ?? '', bookmark.value, 'bookmarks', createBookmark);
    await store.fetchBookmarks();
    bookmarkOpen.value = null;
};

interface Overlay {
    overlayComponent?: Component;
    // Opened by click only: hover must neither replace nor close it
    clickOnly?: boolean;
}

const interactableElements = {
    airportControllers: {
        overlayComponent: MapPopupAirport,
    },
    airportCounter: {
        overlayComponent: MapPopupAirportCounter,
    },
    aircraft: {
        overlayComponent: MapPopupAircraft,
    },
    sigmet: {
        overlayComponent: MapPopupSigmet,
    },
    navigraph: {
        overlayComponent: MapPopupNavigraph,
    },
    stand: {
        overlayComponent: MapPopupStand,
    },
} satisfies Record<string, Overlay>;

type OverlayKey = keyof typeof interactableElements;

const openedOverlay = shallowRef<{ key: OverlayKey; interactionKey: SelectableFeatures; component: Component; payload: RadarEventPayload<any, any>; id?: string } | null>();

watch(() => mapStore.openOverlayId, id => {
    if (openedOverlay.value?.id && openedOverlay.value?.id !== id) openedOverlay.value = null;
});

const select = useTemplateRef('select');

useClickOutside({
    element: select,
    callback: el => {
        if (!isMobileOrTablet.value || !map.value || (el.target as HTMLElement)?.closest('.vbs')) return;
        const targetElement = map.value!.getTargetElement();
        if (targetElement) {
            targetElement.style.cursor = 'grab';
        }
        openedOverlay.value = null;
        selectFeature(false);
    },
});

function openOverlay(key: OverlayKey, payload: RadarEventPayload<any, any>, interactionKey: SelectableFeatures) {
    if (contextMenu.value) return;
    const element = interactableElements[key];
    if (openedOverlay.value?.key === key || (openedOverlay.value?.id && openedOverlay.value?.id !== mapStore.openOverlayId) || !('overlayComponent' in element)) return;

    openedOverlay.value = {
        key,
        interactionKey,
        component: element.overlayComponent,
        payload,
    };

    // Invalidate delayed hover callbacks so they cannot close the overlay that was just clicked
    if (isClickOnlyOverlayOpened()) hoverRequestId++;

    multiSelectCleanup();
}

function isClickOnlyOverlayOpened() {
    return !!openedOverlay.value && !!(interactableElements[openedOverlay.value.key] as Overlay).clickOnly;
}

type RadarEventAction = (payload: RadarEventPayload<any>) => void | boolean;

type Definition = {
    featureTypes: MapFeaturesType[];
    disableMobileHoverFallback?: boolean;
    multiSelectAll?: boolean;
} & PartialRecord<EventType, RadarEventAction>;

let previouslySelected: Feature | undefined;
let previouslyOpened: Feature | undefined;

function selectFeature(feature: false): void;
function selectFeature(feature: Feature, selected: boolean): void;
function selectFeature(feature: Feature | false, selected?: boolean) {
    if (previouslySelected) {
        const feature = previouslySelected;
        previouslySelected = undefined;
        selectFeature(feature, false);
    }

    if (previouslyOpened) {
        const feature = previouslyOpened;
        previouslyOpened = undefined;
        feature.setProperties({ opened: false });
    }

    if (!feature) return;

    feature.setProperties({ selected });
    previouslySelected = feature;
    feature.changed();
}

const isTouch = useIsTouch();
const isMobileOrTablet = isTouch;
const isMobile = useIsMobile();
const hoverInteractionSetting = useSettingValueFromFunc('map.preferences.hoverInteraction');

const isHoverInteractionEnabled = computed(() => {
    switch (hoverInteractionSetting.value) {
        case 'trueForAll':
            return true;
        case 'falseForTablets':
            return !isTouch.value;
        case 'falseForAll':
            return false;
        case 'default':
        default:
            return !isMobile.value;
    }
});

watch(() => mapStore.activeMobileOverlay, id => {
    if (id || !isMobileOrTablet.value) return;
    selectFeature(false);
});

const airportContextAction: RadarEventAction = (payload: RadarEventPayload<FeatureAirport | FeatureAirportAtc>) => {
    const properties = payload.feature.getProperties();

    contextMenu.value = {
        coordinate: payload.coordinate,
        items: [
            {
                title: `${ properties.icao } Details`,
                onClick: () => mapStore.addAirportOverlay(properties.icao),
            },
            {
                title: `${ properties.icao } METAR/TAF`,
                onClick: () => store.metarRequest = [properties.icao],
            },
            {
                title: `Toggle traffic lines`,
                onClick: () => {
                    if (mapStore.overlays.some(x => x.key === properties.icao)) {
                        mapStore.overlays = mapStore.overlays.filter(x => x.key !== properties.icao);
                    }
                    else mapStore.addAirportOverlay(properties.icao, undefined, { minified: true, sticky: true, data: { showTracks: true } });
                },
            },
            {
                title: `Add ${ properties.icao } to bookmarks`,
                onClick: () => bookmarkOpen.value = properties.icao,
            },
        ],
    };
};

function airportCounterOverlayOptions(counterType?: string): Parameters<typeof mapStore.addAirportOverlay>[1] {
    switch (counterType) {
        case 'departures':
            return { tab: 'aircraft', aircraftTab: 'departed' };
        case 'arrivals':
            return { tab: 'aircraft', aircraftTab: 'arriving' };
        case 'groundDep':
            return { tab: 'aircraft', aircraftTab: 'ground', aircraftGroundMode: 'dep' };
        case 'groundArr':
            return { tab: 'aircraft', aircraftTab: 'ground', aircraftGroundMode: 'arr' };
        case 'prefiles':
            return { tab: 'aircraft', aircraftTab: 'ground', aircraftGroundMode: 'prefiles' };
        default:
            return { tab: 'aircraft', aircraftTab: 'ground' };
    }
}

const definitions: Record<SelectableFeatures, Definition> = {
    airportControllers: {
        featureTypes: ['airport'],
        hover: payload => {
            const properties = payload.feature.getProperties();

            if (isMapFeature('airport', properties)) {
                openOverlay('airportControllers', payload, 'airportControllers');
            }
        },
        click: payload => {
            mapStore.addAirportOverlay(payload.feature.getProperties().icao);
        },
        rightClick: airportContextAction,
        disableMobileHoverFallback: true,
    },
    airportLocal: {
        featureTypes: ['airport-atc'],
        hover: payload => openOverlay('airportControllers', payload, 'airportLocal'),
        click: payload => {
            mapStore.addAirportOverlay(payload.feature.getProperties().icao);
        },
        rightClick: airportContextAction,
    },
    airportApproach: {
        featureTypes: ['airport-tracon-label', 'airport-circle-label'],
        hover: payload => {
            openOverlay('airportControllers', payload, 'airportApproach');
            const id = payload.feature.getProperties().id;
            const circle = getMapFeature('airport-circle', globalMapEntities.airports!, id.slice(0, id.length - 5));
            if (circle) {
                selectFeature(circle, true);
                circle.changed();
            }
        },
        click: payload => {
            mapStore.addAirportOverlay(payload.feature.getProperties().icao);
        },
    },
    airportCounter: {
        featureTypes: ['airport-counter'],
        hover: payload => {
            return openOverlay('airportCounter', payload, 'airportCounter');
        },
        click: payload => {
            const properties = payload.feature.getProperties();
            mapStore.addAirportOverlay(properties.icao, airportCounterOverlayOptions(properties.counterType));
        },
    },
    sector: {
        featureTypes: ['sector'],
        hover: payload => {
            return openOverlay('airportControllers', payload, 'sector');
        },
    },
    sectorVG: {
        featureTypes: ['sector-vatglasses'],
        hover: () => {
            return true;
        },
        click: payload => {
            return openOverlay('airportControllers', {
                ...payload,
                additionalPayload: states.click.selectedFeatures.value.filter(x => {
                    const properties = x.getProperties();
                    return isMapFeature('sector-vatglasses', properties) && properties.atc;
                }).map(x => x.getProperties()).sort((a, b) => b.min - a.min),
            }, 'sectorVG');
        },
        disableMobileHoverFallback: true,
    },
    sigmet: {
        featureTypes: ['sigmet'],
        hover: () => {
            return true;
        },
        click: payload => {
            return openOverlay('sigmet', {
                ...payload,
                additionalPayload: states.click.selectedFeatures.value.filter(x => {
                    const properties = x.getProperties();
                    return isMapFeature('sigmet', properties);
                }).map(x => x.getProperties()),
            }, 'sigmet');
        },
        disableMobileHoverFallback: true,
    },
    aircraft: {
        featureTypes: ['aircraft'],
        hover: payload => {
            const cid = payload.feature.getProperties().cid;

            nextTick().then(() => {
                if (!states.hover.selectedFeatures.value.includes(payload.feature)) return;

                mapStore.hoveredPilot = cid;

                const watcher = watch(states.hover.selectedFeatures, val => {
                    if (!val.includes(payload.feature) && mapStore.hoveredPilot === cid) {
                        mapStore.hoveredPilot = null;
                        watcher();
                    }
                });

                openOverlay('aircraft', payload, 'aircraft');
            });
        },
        click: payload => {
            mapStore.addPilotOverlay(payload.feature.getProperties().cid);
        },
        rightClick: (payload: RadarEventPayload<FeatureAircraft>) => {
            const properties = payload.feature.getProperties();
            const pilot = useDataStore().vatsim.data.keyedPilots.value[properties.cid];

            contextMenu.value = {
                coordinate: payload.coordinate,
                items: [
                    {
                        title: `${ properties.callsign }`,
                        onClick: () => mapStore.addPilotOverlay(properties.cid),
                        cid: properties.cid,
                        name: pilot?.name,
                        key: 'pilot-details',
                    },
                    {
                        title: `Toggle DEP/ARR line`,
                        onClick: () => {
                            if (mapStore.overlays.some(x => x.key === properties.cid.toString())) {
                                mapStore.overlays = mapStore.overlays.filter(x => x.key !== properties.cid.toString());
                            }
                            else mapStore.addPilotOverlay(properties.cid, undefined, { minified: true, sticky: true });
                        },
                        key: 'pilot-route',
                    },
                    ...(pilot && pilot.departure && pilot.arrival
                        ? [
                            {
                                title: `${ pilot.departure } details`,
                                onClick: () => mapStore.addAirportOverlay(pilot.departure!),
                                key: 'pilot-departure',
                                airport: pilot.departure,
                            },
                            {
                                title: `${ pilot.arrival } details`,
                                onClick: () => mapStore.addAirportOverlay(pilot.arrival!),
                                key: 'pilot-arrival',
                                airport: pilot.arrival,
                            },
                        ]
                        : []),
                ],
            };
        },
        disableMobileHoverFallback: true,
    },
    distance: {
        featureTypes: ['distance'],
        hover: () => {
            return true;
        },
        click: payload => {
            const properties = payload.feature.getProperties();
            if (isMapFeature('distance', properties)) {
                const id = properties.id;
                const index = mapStore.distance.items.findIndex(x => x.date === id);
                if (index === -1) return;

                clickSelect?.deselectFeature(payload.feature);
                mapStore.distance.items.splice(index, 1);
            }
        },
        disableMobileHoverFallback: true,
    },
    navigraph: {
        featureTypes: ['navigraph'],
        multiSelectAll: true,
        hover: payload => {
            return !!payload.feature.getProperties().key;
        },
        click: payload => {
            if (!payload.feature.getProperties().key) return false;

            payload.feature.setProperties({ opened: true });
            previouslyOpened = payload.feature;

            return openOverlay('navigraph', payload, 'navigraph');
        },
        disableMobileHoverFallback: true,
    },
    stand: {
        featureTypes: ['airport-navigraph'],
        click: payload => {
            const properties = payload.feature.getProperties();
            if (!isMapFeature('airport-navigraph', properties) || properties.featureType !== 'gate') return false;

            // Stands without any known information stay visible, but open no popup
            if (!parseNavigraphStand(properties)) return;

            return openOverlay('stand', payload, 'stand');
        },
        hover: () => {
            return true;
        },
        disableMobileHoverFallback: true,
    },
};

type SelectableFeatures =
    | 'airportControllers'
    | 'airportLocal'
    | 'airportApproach'
    | 'airportCounter'
    | 'sector'
    | 'sectorVG'
    | 'aircraft'
    | 'sigmet'
    | 'distance'
    | 'stand'
    | 'navigraph';

const states: Record<EventType, { priorities: Array<SelectableFeatures | 'multi'>; multiSelect: PartialRecord<SelectableFeatures, { title: string; priority?: number }>; selectedFeatures: Ref<Feature[]> }> = {
    hover: {
        priorities: [
            'sector',
            'airportCounter',
            'airportLocal',
            'airportControllers',
            'airportApproach',
            'aircraft',
            'stand',
            'sectorVG',
            'sigmet',
            'distance',
            'navigraph',
        ],
        multiSelect: {},
        selectedFeatures: shallowRef([]),
    },
    click: {
        priorities: [
            'distance',
            'sector',
            'airportCounter',
            'airportLocal',
            'airportControllers',
            'airportApproach',
            'aircraft',
            'stand',
            'multi',
            'sectorVG',
            'sigmet',
            'navigraph',
        ],
        multiSelect: {},
        selectedFeatures: shallowRef([]),
    },
    rightClick: {
        priorities: ['airportLocal', 'airportControllers', 'aircraft'],
        multiSelect: {},
        selectedFeatures: shallowRef([]),
    },
};

let hoverRequestId = 0;
let hoverFilter: FilterFunction | undefined;

function syncHoverInteraction() {
    if (!map.value) return;

    if (isHoverInteractionEnabled.value) {
        if (hoverSelect) return;

        hoverSelect = new Select({
            condition: pointerMove,
            multi: true,
            style: null,
            hitTolerance: 0,
            filter: hoverFilter,
        });

        hoverSelect.on('select', createSelectHandler('hover', hoverSelect));
        map.value.addInteraction(hoverSelect);
        return;
    }

    if (!hoverSelect) return;

    // Invalidate pending hover callbacks before removing the interaction.
    hoverRequestId++;
    hoverSelect.clearSelection();
    hoverSelect.dispose();
    map.value.removeInteraction(hoverSelect);
    hoverSelect = undefined;
    const targetElement = map.value!.getTargetElement();
    if (targetElement) {
        targetElement.style.cursor = 'grab';
    }
    openedOverlay.value = null;
    selectFeature(false);
}

watch(() => mapStore.moving, val => {
    hoverSelect?.setActive(!val);
});

watch(contextMenu, val => {
    if (!val) rightClickSelect?.clearSelection();
});

function createSelectHandler(type: EventType, select: Select) {
    return async (arg: SelectEvent) => {
        try {
            if (!map.value) return;
            const selected = (arg.mapBrowserEvent && type !== 'hover') ? arg.selected : select.getFeatures().getArray();
            const currentHoverRequestId = type === 'hover' ? ++hoverRequestId : undefined;
            // Hover must not replace or close a click-only overlay. Pending hover callbacks are invalidated in openOverlay
            if (type === 'hover' && isClickOnlyOverlayOpened()) return;
            states[type].selectedFeatures.value = selected.slice(0);

            if (arg.mapBrowserEvent && states[type].priorities.includes('multi')) {
                multiSelectFeatures.value = [];
                multiSelectCoordinate.value = null;
            }

            if (!selected.length) {
                openedOverlay.value = null;
                if (type === 'hover' || isMobileOrTablet.value) {
                    sleep(100).then(() => {
                        // A newer pointer position owns the hover state now.
                        if (type === 'hover' && currentHoverRequestId !== hoverRequestId) return;

                        if (!select.getFeatures().getArray().length) {
                            if (map.value) {
                                const targetElement = map.value!.getTargetElement();
                                if (targetElement) {
                                    targetElement.style.cursor = 'grab';
                                }
                            }
                            openedOverlay.value = null;
                            selectFeature(false);
                        }
                    });
                }

                selectFeature(false);
            }

            if (!arg.mapBrowserEvent || (type !== 'click' && isMobileOrTablet.value)) return;

            let tookAction = false;
            let multiselect = false;

            const featuresWithProperties = selected.map(x => ({
                feature: x,
                properties: x.getProperties(),
            }));

            async function featureAction(feature: Feature, definition: Definition) {
                if (openedOverlay.value && openedOverlay.value.payload.feature !== feature) openedOverlay.value = null;

                if (isMobileOrTablet.value) {
                    selectFeature(feature, true);
                }

                if (type === 'hover' && !isMobileOrTablet.value) {
                    await sleep(50);

                    // Do not let a delayed hover action overwrite a newer one.
                    if (currentHoverRequestId !== hoverRequestId) return;

                    if (!selected.length || !selected.every(x => states[type].selectedFeatures.value.includes(x)) || selected.length !== states[type].selectedFeatures.value.length) return;

                    selectFeature(feature, true);
                }

                const result = arg.mapBrowserEvent
                    ? (definition as any)[(isMobileOrTablet.value && !definition.disableMobileHoverFallback) ? 'hover' : type]({
                        feature,
                        coordinate: arg.mapBrowserEvent.coordinate,
                    })
                    : null;

                tookAction = true;

                if (!map.value?.getTargetElement()) return false;

                if (result === false) {
                    const targetElement = map.value!.getTargetElement();
                    if (targetElement) {
                        targetElement.style.cursor = 'grab';
                    }
                    return false;
                }

                if (type === 'hover') {
                    const targetElement = map.value!.getTargetElement();
                    if (targetElement) {
                        targetElement.style.cursor = 'pointer';
                    }
                }
                else {
                    hoverSelect?.selectFeature(feature);
                }

                const features = select.getFeatures();
                for (const selectedFeature of features?.getArray() ?? []) {
                    if (selectedFeature !== feature) {
                        select.deselectFeature(selectedFeature);
                    }
                }
            }

            if (selected.length) {
                for (const priority of states[type].priorities) {
                    if (priority === 'multi') {
                        multiselect = true;

                        continue;
                    }

                    const definition = definitions[priority];

                    if (!(type in definition) && (!isMobileOrTablet.value || !definition.hover)) continue;

                    if (multiselect) {
                        const targetFeatures = definition.multiSelectAll
                            ? featuresWithProperties.filter(x => (definition.featureTypes as any[]).includes(x.properties.type))
                            : featuresWithProperties.find(x => (definition.featureTypes as any[]).includes(x.properties.type));

                        if (Array.isArray(targetFeatures)) {
                            multiSelectFeatures.value.push(...targetFeatures.map(({ feature }) => ({
                                definition,
                                feature,
                            })));
                        }
                        else if (targetFeatures) {
                            multiSelectFeatures.value.push({
                                definition,
                                feature: targetFeatures.feature,
                            });
                        }
                        continue;
                    }

                    const targetFeature = featuresWithProperties.find(x => (definition.featureTypes as any[]).includes(x.properties.type));
                    if (!targetFeature) continue;

                    const result = await featureAction(targetFeature.feature, definition);

                    if (result === false) continue;

                    break;
                }

                if (multiselect && multiSelectFeatures.value.length) {
                    if (multiSelectFeatures.value.length === 1) {
                        await featureAction(multiSelectFeatures.value[0].feature, multiSelectFeatures.value[0].definition);
                        multiSelectCleanup();
                        return;
                    }

                    multiSelectCoordinate.value = arg.mapBrowserEvent.coordinate;

                    return;
                }
            }

            if (type === 'hover' && currentHoverRequestId !== hoverRequestId) return;

            if (!tookAction) {
                if (type === 'hover') {
                    if (map.value) {
                        const targetElement = map.value!.getTargetElement();
                        if (targetElement) {
                            targetElement.style.cursor = 'grab';
                        }
                    }
                    select.clearSelection();
                }
                else if (type === 'click') {
                    select?.clearSelection();
                }
                openedOverlay.value = null;
                selectFeature(false);
            }
        }
        catch (e) {
            alert('select error!');
            throw e;
        }
    };
}

watch(map, val => {
    if (!val || hoverSelect) return;

    const filter: FilterFunction = (feature, layer) => {
        if (!layer) return false;
        const type = layer.getProperties().type;
        const featureType = feature.getProperties().type;
        const selectable = layer.getProperties().selectable;
        if (featureType === 'airport-navigraph') return feature.getProperties().featureType === 'gate';

        // TODO
        return selectable || (type?.startsWith('airports') && featureType !== 'airport-tracon' && featureType !== 'airport-circle') || (type === 'sectors-labels' && featureType !== 'sector-vatglasses') || (type === 'sectors-list' && featureType === 'sector-vatglasses');
    };

    hoverFilter = (feature, layer) => {
        if (feature.getProperties().type === 'airport-navigraph') return feature.getProperties().featureType === 'gate';
        if (isMobileOrTablet.value && feature.getProperties().type === 'navigraph') return false;
        return filter(feature, layer);
    };
    syncHoverInteraction();

    clickSelect = new Select({
        condition: singleClick,
        hitTolerance: 2,
        multi: true,
        style: null,
        toggleCondition: always,
        filter,
    });

    clickSelect.on('select', createSelectHandler('click', clickSelect));

    map.value?.addInteraction(clickSelect);

    const rightClickCondition: Condition = event => {
        return event.type === 'contextmenu';
    };

    rightClickSelect = new Select({
        condition: rightClickCondition,
        hitTolerance: 2,
        multi: true,
        style: null,
        toggleCondition: always,
        filter,
    });

    rightClickSelect.on('select', createSelectHandler('rightClick', clickSelect));

    watch(openedOverlay, val => {
        if (!val) {
            clickSelect?.clearSelection();
        }
    });

    map.value?.addInteraction(rightClickSelect);

    map.value?.getViewport()?.addEventListener('contextmenu', e => {
        e.preventDefault();
    });
}, {
    immediate: true,
});

watch([isHoverInteractionEnabled, map], syncHoverInteraction, {
    immediate: true,
});

onBeforeUnmount(() => {
    if (hoverSelect) {
        hoverRequestId++;
        hoverSelect.clearSelection();
        hoverSelect.dispose();
        map.value?.removeInteraction(hoverSelect);
        hoverSelect = undefined;
    }

    if (clickSelect) {
        clickSelect?.dispose();
        map.value?.removeInteraction(clickSelect);
    }

    if (rightClickSelect) {
        rightClickSelect?.dispose();
        map.value?.removeInteraction(rightClickSelect);
    }
});
</script>

<style lang="scss" scoped>
.select-result {
    display: block;
}

.select__container {
    display: flex;
    gap: 8px;
    justify-content: space-between;
}

.select__actions {
    display: flex;
    gap: 4px;
}

.select__menu {
    overflow: hidden;
}

.select__overlay-menu {
    overflow: auto;
    max-width: 600px;
    max-height: 300px;
}
</style>
