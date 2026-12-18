<template>
    <popup-fullscreen
        :model-value="!!store.metarRequest"
        width="600px"
        @update:modelValue="store.metarRequest = false"
    >
        <template #title>
            Conditions Request
        </template>
        <div class="__info-sections">
            <popup-fullscreen
                v-model="copy.copyState.value"
                disabled
            >
                <template #title>
                    Success
                </template>
                Selected data has been copied to clipboard.
            </popup-fullscreen>
            <div
                v-if="favorite.length"
                class="metar_favorite"
            >
                <div
                    v-for="airport in favorite"
                    :key="airport"
                    class="metar_favorite_item"
                    :class="{ 'metar_favorite_item--active': list.includes(airport) }"
                    @click="list.includes(airport) ? list = list.filter(x => x !== airport) : list.push(airport)"
                >
                    <div class="metar_favorite_item_title">
                        {{airport}}
                    </div>
                    <ui-button
                        class="metar_favorite_item_remove"
                        hover-color="red500"
                        type="link"
                        @click.stop="[favorite = favorite.filter(x => x !== airport), saveFavorite()]"
                    >
                        <template #icon>
                            <star-filled-icon width="14"/>
                        </template>
                    </ui-button>
                </div>
                <ui-button
                    class="metar_favorite_select"
                    size="S"
                    @click="list = Array.from(new Set([...list, ...favorite]))"
                >
                    Select all
                </ui-button>
            </div>
            <form
                class="metar_form"
                @submit.prevent="addAirport"
            >
                <ui-input-text
                    ref="input"
                    v-model="newAirport"
                    height="36px"
                    placeholder="Enter ICAO"
                    @update:modelValue="newAirport = $event?.toUpperCase() ?? null"
                />
                <ui-button
                    :disabled="isDisabledAirport"
                    size="S"
                    @click="addAirport"
                >
                    Request
                </ui-button>
            </form>
            <div class="metar_list __info-sections">
                <div
                    v-for="item in metars"
                    :key="item.icao"
                    class="metar__item"
                >
                    <div class="metar__item_title">
                        <div class="metar__item_title_text">
                            {{item.icao}}
                        </div>
                        <div class="metar__item_title_actions">
                            <ui-button
                                hover-color="orange500"
                                type="link"
                                @click="[favorite.includes(item.icao) ? favorite = favorite.filter(x => x !== item.icao) : favorite.push(item.icao), saveFavorite()]"
                            >
                                <template #icon>
                                    <star-filled-icon
                                        v-if="favorite.includes(item.icao)"
                                        width="14"
                                    />
                                    <star-icon
                                        v-else
                                        width="14"
                                    />
                                </template>
                            </ui-button>
                            <ui-button
                                hover-color="red700"
                                link-color="red500"
                                type="link"
                                @click="list = list.filter(x => x !== item.icao)"
                            >
                                <template #icon>
                                    <close-icon width="12"/>
                                </template>
                            </ui-button>
                        </div>
                    </div>
                    <div class="metar__item_body">
                        <ui-text
                            v-if="item.decl"
                            class="metar__item_body_section"
                            type="caption-light"
                        >
                            <span class="metar__declination">
                                Magnetic declination:
                                <div class="metar__item_title_text">
                                    {{item.decl}}
                                </div>
                            </span>
                        </ui-text>
                        <div class="metar__item_body_section">
                            <textarea
                                v-if="item.metarRaw"
                                class="metar__item_body_textarea metar__item_body_textarea--metar"
                                readonly
                                :value="item.metarRaw"
                            />
                            <ui-button
                                v-if="item.metarRaw"
                                type="link"
                                @click="copy.copy(item.metarRaw)"
                            >
                                Copy
                            </ui-button>
                        </div>
                        <div class="metar__item_body_section">
                            <textarea
                                v-if="item.tafRaw"
                                class="metar__item_body_textarea metar__item_body_textarea--taf"
                                readonly
                                :value="item.tafRaw"
                            />
                            <ui-button
                                v-if="item.tafRaw"
                                type="link"
                                @click="copy.copy(item.tafRaw)"
                            >
                                Copy
                            </ui-button>
                        </div>
                        <details @toggle="toggleAwos(item.icao, $event)">
                            <summary>AWOS</summary>
                            <div class="metar__item_body_awos">
                                <airport-awos
                                    v-if="openAwos.has(item.icao)"
                                    :icao="item.icao"
                                    :metar="item.metarRaw ?? null"
                                />
                            </div>
                        </details>
                        <details>
                            <summary>NOTAMs</summary>
                            <div class="metar__item_body_section">
                                <airport-notams :notams="notams[item.icao]"/>
                            </div>
                        </details>
                    </div>
                </div>
            </div>
        </div>
        <template #actions>
            <ui-button
                v-if="list.length"
                :disabled="loading"
                @click="[cached = [], notams = {}, refresh()]"
            >
                Refresh
            </ui-button>
        </template>
    </popup-fullscreen>
</template>

<script setup lang="ts">
import { useStore } from '~/store';
import type { VatsimAirportData } from '~~/server/api/data/vatsim/airport/[icao]';
import UiButton from '~/components/ui/buttons/UiButton.vue';
import StarIcon from '~/assets/icons/kit/star.svg?component';
import StarFilledIcon from '~/assets/icons/kit/star-filled.svg?component';
import UiInputText from '~/components/ui/inputs/UiInputText.vue';
import CloseIcon from '~/assets/icons/basic/close.svg?component';
import PopupFullscreen from '~/components/popups/PopupFullscreen.vue';
import type { VatsimAirportDataNotam } from '~/utils/server/notams';
import AirportNotams from '~/components/features/vatsim/airport/AirportNotams.vue';
import AirportAwos from '~/components/features/vatsim/airport/AirportAwos.vue';
// @ts-expect-error JS-only lib
import { magvar } from 'magvar';
import UiText from '~/components/ui/text/UiText.vue';

const store = useStore();
const dataStore = useDataStore();

const newAirport = ref<string | null>('');
const loading = ref(false);

const favorite = ref<string[]>(JSON.parse(localStorage.getItem('metar-favorite') ?? '[]'));
const list = useCookie<string[]>('metars', {
    path: '/',
    secure: true,
    default: () => [],
    sameSite: 'none',
});
const cached = ref<VatsimAirportDataIcao[]>([]);
const notams = shallowRef<Record<string, VatsimAirportDataNotam[]>>({});

const isDisabledAirport = computed(() => {
    return !newAirport.value || list.value.includes(newAirport.value) || !dataStore.vatspy.value?.data.keyAirports.realIcao[newAirport.value];
});

function addAirport() {
    if (isDisabledAirport.value || !newAirport.value) return;

    list.value.push(newAirport.value);
    newAirport.value = '';
}

if (Array.isArray(store.metarRequest)) {
    list.value = store.metarRequest;
}

const copy = useCopyText({ delay: 1500 });
const input = useTemplateRef('input');

onMounted(() => {
    input.value?.$el.querySelector('input')?.focus();
});

function saveFavorite() {
    localStorage.setItem('metar-favorite', JSON.stringify(favorite.value));
}

// AWOS sections are closed by default and only load their runways once opened
const openAwos = ref(new Set<string>());

function toggleAwos(icao: string, event: Event) {
    const next = new Set(openAwos.value);
    if ((event.target as HTMLDetailsElement).open) next.add(icao);
    else next.delete(icao);
    openAwos.value = next;
}

interface VatsimAirportDataIcao extends VatsimAirportData {
    icao: string;
}

const { data, refresh } = await useLazyAsyncData<VatsimAirportDataIcao[]>('metars', async () => {
    loading.value = true;

    try {
        const icaos = [...new Set(list.value.map(icao => icao.trim().toUpperCase()).filter(icao => icao.length === 4))];
        const cachedIcaos = new Set(cached.value.map(airport => airport.icao));
        const missingIcaos = icaos.filter(icao => !cachedIcaos.has(icao));

        // Keep each query below the server's 100-ICAO limit; each endpoint bounds upstream work in batches of ten.
        for (let index = 0; index < missingIcaos.length; index += 100) {
            const batch = missingIcaos.slice(index, index + 100);
            const metarRequest = $fetch<Record<string, Pick<VatsimAirportData, 'metar' | 'taf'>>>('/api/data/vatsim/airports/metar', {
                query: { airports: batch.join(',') },
            }).catch(e => {
                console.error(e);
                return {} as Record<string, Pick<VatsimAirportData, 'metar' | 'taf'>>;
            });

            const notamsRequest = $fetch<Record<string, VatsimAirportDataNotam[]>>('/api/data/vatsim/airports/notams', {
                query: { airports: batch.join(',') },
            }).catch(e => {
                console.error(e);
                return {} as Record<string, VatsimAirportDataNotam[]>;
            });

            const weatherByIcao = await metarRequest;

            for (const icao of batch) {
                cached.value.push({ icao, ...weatherByIcao[icao] });
            }

            notamsRequest.then(notamsByIcao => {
                for (const icao of batch) {
                    notams.value[icao] = notamsByIcao[icao] ?? [];
                }

                triggerRef(notams);
            });
        }

        const cachedByIcao = new Map(cached.value.map(airport => [airport.icao, airport]));
        return icaos.map(icao => cachedByIcao.get(icao)).filter((airport): airport is VatsimAirportDataIcao => !!airport);
    }
    finally {
        loading.value = false;
    }
}, {
    watch: [list],
});

const metars = computed(() => {
    const list = data.value ?? [];

    return list.map(airport => {
        const vatAirport = dataStore.vatspy.value?.data.keyAirports.realIcao[airport.icao];

        return {
            icao: airport.icao,
            metarRaw: airport.metar,
            tafRaw: airport.taf,
            decl: vatAirport ? Math.round(magvar(vatAirport.lat, vatAirport.lon)) : null,
        };
    });
});
</script>

<style scoped lang="scss">
.metar {
    &_form {
        display: flex;
        gap: 16px;
    }

    &__declination {
        display: flex;
        gap: 4px;
        align-items: center;
    }

    &_favorite {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;

        &_item {
            cursor: pointer;
            user-select: none;

            display: flex;
            gap: 8px;
            align-items: center;

            padding: 4px 8px;
            border: 1px solid transparent;
            border-radius: 4px;

            font-size: 14px;

            background: $darkGray600;

            transition: 0.3s;

            &--active {
                border-color: $blue500;
            }

            @include hover {
                &:hover {
                    border-color: varToRgba('blue500', 0.5);

                    &.metar_favorite_item--active {
                        border-color: varToRgba('red500', 0.5);
                    }
                }
            }
        }
    }

    &_list {
        padding: 0 4px;
    }

    &__item {
        display: flex;
        flex-direction: column;
        gap: 4px;

        padding: 8px;
        border-radius: 8px;

        background: $darkGray700;

        &_title {
            display: flex;
            gap: 8px;
            align-items: center;

            font-size: 14px;
            font-weight: bold;

            &_text {
                min-width: 40px;
            }

            &_actions {
                display: flex;
                gap: 8px;
                align-items: center;
            }
        }

        &_body {
            display: flex;
            flex-direction: column;
            gap: 4px;

            &_section {
                display: flex;
                gap: 8px;
                align-items: flex-end;
                justify-content: space-between;

                white-space: nowrap;
            }

            // AWOS needs a plain block: the section row above is made for a textarea + copy button and blocks wrapping
            &_awos {
                padding-top: 8px;
            }

            &_textarea {
                resize: vertical;

                field-sizing: content;
                width: 100%;
                padding: 8px;
                border: none;
                border-radius: 4px;

                font-size: 11px;
                color: $lightGray500;

                appearance: none;
                background: $darkGray500;
                outline: none;
                box-shadow: none;
            }
        }
    }
}
</style>
