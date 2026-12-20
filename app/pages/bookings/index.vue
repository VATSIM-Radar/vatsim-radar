<template>
    <ui-page-container>
        <div class="picker">
            <template
                v-if="!collapsed"
            >
                <div class="picker-row picker-row-top">
                    <div class="picker-presets-custom">
                        <div>Now</div> + <ui-input-number
                            v-model="presetHours"
                            placeholder="4"
                            @keyup.enter="changeRange('custom')"
                        /> Hours <ui-button
                            hover-color="green700"
                            primary-color="green400"
                            @click="changeRange('custom')"
                        >Apply</ui-button>
                    </div>
                    <ui-date-picker
                        v-model="dateRange"
                        :use-local="bookingsLocalTimezone"
                        @change="currentDateRange = 'custom'"
                    />
                </div>

                <div class="picker-row picker-row-bottom">
                    <div class="picker-presets-fixed">
                        <ui-button
                            :disabled="currentDateRange === 'today'"
                            primary-color="blue600"
                            @click="changeRange('today')"
                        >Today</ui-button>
                        <ui-button
                            :disabled="currentDateRange === 'todayTomorrow'"
                            primary-color="blue600"
                            @click="changeRange('todayTomorrow')"
                        >Today + Tomorrow</ui-button>
                        <ui-button
                            :disabled="currentDateRange === 'today7Days'"
                            primary-color="blue600"
                            @click="changeRange('today7Days')"
                        >Today + 7 Days</ui-button>
                    </div>
                    <div class="picker-actions">
                        <ui-button
                            primary-color="blue600"
                            type="primary"
                            @click="viewOnMap()"
                        >
                            View on Map
                        </ui-button>

                        <ui-setting-item :item="settingsItems.preferences.bookingsLocalTimezone"/>
                    </div>
                </div>
            </template>
        </div>
        <div class="booking-sort-container">
            <ui-button
                :disabled="sortMode === 'airport'"
                hover-color="purple700"
                primary-color="purple500"
                @click="sortMode = 'airport'"
            >
                Sort by Airport
            </ui-button>
            <ui-button
                :disabled="sortMode === 'date'"
                hover-color="purple700"
                primary-color="purple500"
                @click="sortMode = 'date'"
            >
                Sort by Date
            </ui-button>
            <ui-input-text
                v-model="searchString"
                class="booking-sort-search"
            >
                <template #icon>
                    <search-icon width="16"/>
                </template>
            </ui-input-text>
        </div>
        <ui-timeline
            v-if="bookingsData"
            collapsed
            :end="dateRange.to"
            :entries="bookingTimelineEntries"
            :headers="[{ name: 'Airport' }, { name: 'Facility' }]"
            :identifiers="bookingTimelineIdentifiers"
            :start="dateRange.from"
            :utc="!timelineUtc"
        />
    </ui-page-container>
</template>

<script setup lang="ts">
import SearchIcon from '@/assets/icons/kit/search.svg?component';
import UiPageContainer from '~/components/ui/UiPageContainer.vue';
import type { VatsimBooking } from '~/types/data/vatsim';
import type { TimelineEntry, TimelineIdentifier } from '~/types/data/timeline';
import UiTimeline from '~/components/ui/data/UiTimeline.vue';
import UiDatePicker from '~/components/ui/inputs/UiDatePicker.vue';
import UiButton from '~/components/ui/buttons/UiButton.vue';
import { useStore } from '~/store';
import type { DateRange } from '~/components/ui/inputs/UiDatePicker.vue';
import type { Reactive } from 'vue';
import UiInputText from '~/components/ui/inputs/UiInputText.vue';
import UiInputNumber from '~/components/ui/inputs/UiInputNumber.vue';
import { getSettingsItems } from '~/composables/settings/v2/sections';
import UiSettingItem from '~/components/ui/data/UiSettingItem.vue';

const collapsed = ref(false);
const isMobile = useIsMobile();
const initialStart = new Date(Date.now());
initialStart.setMinutes(0);
const initialEnd = new Date(initialStart.getTime());
initialStart.setMinutes(-60 * (isMobile.value ? 2 : 4));
initialEnd.setMinutes((60 * 24 * 2) + (60 * (isMobile.value ? 2 : 4)));

const store = useStore();
const settingsItems = getSettingsItems().value;
const bookingsLocalTimezone = useSettingValueFromFunc('appearance.bookingsLocalTimezone');

const timelineUtc = ref(false);
const sortMode: Ref<'airport' | 'date'> = ref('date');
const presetHours = ref<number | null>(4);
const currentDateRange: Ref<'today' | 'todayTomorrow' | 'today7Days' | 'custom'> = ref('custom');

const fetchStart = ref(initialStart);
const fetchEnd = ref(initialEnd);

const dateRange: Reactive<DateRange> = reactive({
    from: new Date(initialStart),
    to: new Date(initialEnd),
});

const searchString = ref<string | null>('');

const queryParams = computed(() => ({
    starting: Math.min(fetchStart.value.getTime(), dateRange.from.getTime()),
    ending: Math.max(fetchEnd.value.getTime(), dateRange.to.getTime()),
}));

const { data, error, refresh } = await useAsyncData(
    'bookings-page',
    () => $fetch<VatsimBooking[]>('/api/data/vatsim/bookings', {
        query: queryParams.value,
    }),
    {
        server: false,
    },
);


const { data: bookingsData } = await useAsyncData('bookings-data', async () => {
    await store.getVATSIMData();
    return true;
}, {
    server: false,
});

const sortedData: Ref<VatsimBooking[]> = computed(sortData);

const bookingTimelineIdentifiers = computed(makeBookingTimlineIdentifiers);

const bookingTimelineEntries = computed(makeBookingTimelineEntries);

watch(dateRange, async () => {
    if (fetchStart.value > dateRange.from || fetchEnd.value < dateRange.to) {
        const { starting, ending } = queryParams.value;
        await refresh();

        if (error.value) return;

        fetchStart.value = new Date(starting);
        fetchEnd.value = new Date(ending);
    }
});

onMounted(() => {
    timelineUtc.value = getKeyedValueFromSettings('appearance.bookingsLocalTimezone');
    refresh();
});

function viewOnMap() {
    location.href = `/?start=${ dateRange.from.getTime() }&end=${ dateRange.to.getTime() }`;
}

function makeBookingTimlineIdentifiers() {
    const groups = new Map<string, Set<string>>();

    if (!sortedData.value) return [[]];

    sortedData.value
        .forEach(booking => {
            if (booking.end >= dateRange.from.getTime() && booking.start <= dateRange.to.getTime()) {
                const [groupKey] = booking.atc.callsign.split('_');
                if (!groups.has(groupKey)) groups.set(groupKey, new Set());
                groups.get(groupKey)!.add(booking.atc.callsign);
            }
        });

    const [groupIds, facilityIds] = Array.from(groups).reduce<[TimelineIdentifier[], TimelineIdentifier[]]>(
        ([groupAcc, facilityAcc], [groupKey, facilities]) => {
            groupAcc.push({ name: groupKey, collapsable: true });
            groupAcc.push(...Array(facilities.size - 1).fill(null));
            facilityAcc.push(...Array.from(facilities).map(facility => ({ name: facility })));
            return [groupAcc, facilityAcc];
        },
        [[], []],
    );

    return [groupIds, facilityIds];
}

function makeBookingTimelineEntries() {
    const entries: TimelineEntry[] = [];
    const groupMap = new Map<string, { groupIndex: number; subgroupIndex: number }>();

    bookingTimelineIdentifiers.value.forEach((group, groupIndex) => {
        group.forEach((subgroup, subgroupIndex) => {
            if (subgroup) {
                groupMap.set(subgroup.name, { groupIndex, subgroupIndex });
            }
        });
    });

    sortedData.value.forEach(booking => {
        if (booking.end >= dateRange.from.getTime() && booking.start <= dateRange.to.getTime()) {
            const groupInfo = groupMap.get(booking.atc.callsign);
            if (groupInfo) {
                entries.push({
                    start: new Date(Math.max(booking.start, dateRange.from.getTime())),
                    end: new Date(Math.min(booking.end, dateRange.to.getTime())),
                    title: booking.atc.callsign,
                    id: groupInfo.subgroupIndex,
                    color: getControllerPositionColor(booking.atc),
                });
            }
        }
    });

    return entries;
}

function sortData() {
    return (data.value ?? [])
        .filter(x => {
            if (!searchString.value) return true;
            const lowerSearch = searchString.value.toLowerCase();
            const callsign = x.atc.callsign.toLowerCase();
            return callsign.includes(lowerSearch);
        })
        .sort((a, b) => {
            return b.atc.facility - a.atc.facility;
        }).sort((a, b) => {
            switch (sortMode.value) {
                case 'airport': {
                    const aCountry = a.atc.callsign.split('_')[0] || '';
                    const bCountry = b.atc.callsign.split('_')[0] || '';
                    return aCountry.localeCompare(bCountry);
                }
                case 'date':
                    return a.start - b.start;

                default:
                    return 0;
            }
        });
}

function changeRange(type: 'today' | 'todayTomorrow' | 'today7Days' | 'custom') {
    currentDateRange.value = type;
    const now = new Date();
    const from = new Date(now);
    const to = new Date(now);

    switch (type) {
        case 'today':
            from.setHours(0, 0, 0, 0);
            to.setHours(23, 59, 59, 999);
            break;

        case 'todayTomorrow':
            from.setHours(0, 0, 0, 0);
            to.setHours(23, 59, 59, 999);
            to.setDate(to.getDate() + 1);
            break;

        case 'today7Days':
            from.setHours(0, 0, 0, 0);
            to.setHours(0, 0, 0, 0);
            to.setDate(to.getDate() + 7);
            to.setHours(23, 59, 59, 999);
            break;

        case 'custom': {
            const hours = presetHours.value || 0;
            to.setTime(to.getTime() + (hours * 60 * 60 * 1000));
            break;
        }
    }

    dateRange.from = from;
    dateRange.to = to;
}

useHead({
    title: 'Bookings',
});
</script>

<style scoped lang="scss">
.picker {
    display: flex;
    flex-direction: column;
    gap: 32px;

    width: 100%;
    margin-bottom: 64px;
    padding-left: 32px;

    &-row {
        display: flex;
        flex-direction: row;
        flex-wrap: wrap;
        gap: 64px;
        align-items: center;
    }

    &-presets {
        &-fixed {
            display: flex;
            flex-direction: row;
            flex-wrap: wrap;
            gap: 16px;
            align-items: center;
        }

        &-custom {
            display: flex;
            flex-direction: row;
            flex-wrap: wrap;
            gap: 8px;
            align-items: center;
        }
    }

    &-actions {
        display: flex;
        flex-direction: row;
        flex-wrap: wrap;
        gap: 16px;
        align-items: center;
    }

    &-localtime {
        margin: 0;
    }
}

.booking {
    &-sort {
        &-container {
            display: flex;
            flex-direction: row;
            flex-wrap: wrap;
            gap: 16px;
            align-items: center;
            justify-content: center;

            margin-top: 32px;
            margin-bottom: 32px;
        }
    }
}
</style>
