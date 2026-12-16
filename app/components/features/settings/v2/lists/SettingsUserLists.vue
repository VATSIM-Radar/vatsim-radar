<template>
    <div v-if="ready" class="lists">
        <transition-group name="lists--appear">
            <div
                v-if="activeList !== null || newList"
                class="lists_creation lists_wrapper"
            >
                <div class="lists_title">
                    <div
                        class="lists_title_back"
                        @click="router.push({ query: { list: undefined } })"
                    >
                        <arrow-top-icon/>
                    </div>
                    <ui-text type="h4">
                        <template v-if="!activeList || newList">
                            Create Users Lists
                        </template>
                        <template v-else>
                            Manage Users List
                        </template>
                    </ui-text>
                </div>
                <div class="lists_creation_list">
                    <settings-user-list :list="activeListLive"/>
                </div>
            </div>

            <div
                v-else
                class="lists_wrapper lists_list"
            >
                <div class="lists_title">
                    <ui-text type="h4">
                        User Lists
                    </ui-text>
                    <ui-button
                        :disabled="store.lists.length >= MAX_USER_LISTS || !store.user"
                        size="S"
                        @click="router.push({ query: { list: 'new' } })"
                    >
                        Add New
                    </ui-button>
                </div>

                <ui-setting-display>
                    <template #title>
                        Friends list sort
                    </template>

                    <ui-select
                        :items="[
                            { text: 'Newest first', value: 'newest' },
                            { text: 'Oldest first', value: 'oldest' },
                            { text: 'Name (ASC)', value: 'abcAsc' },
                            { text: 'Name (DESC)', value: 'abcDesc' },
                            { text: 'CID (ASC)', value: 'cidAsc' },
                            { text: 'CID (DESC)', value: 'cidDesc' },
                        ]"
                        :model-value="settingsStore.settings.appearance?.favoriteSort ?? 'newest'"
                        @update:modelValue="settingsStore.save({ appearance: { favoriteSort: $event as UserSettingsV2['appearance']['favoriteSort'] } })"
                    />
                </ui-setting-display>

                <template v-if="store.user">
                    <div class="lists_items">
                        <div
                            v-for="list in store.lists"
                            :key="list.id"
                            class="lists__list"
                            :style="{ '--color': list.color in radarColors ? radarColors[list.color as ColorsList] : `rgb(${ list.color })` }"
                            @click="router.push({ query: { list: list.id } })"
                        >
                            <ui-text
                                class="lists__list_title"
                                type="h5-upper"
                            >
                                {{list.name}}
                            </ui-text>
                            <ui-separator
                                dashed
                                distance="0"
                                full
                            />
                            <ui-text
                                class="lists__list_counter"
                                type="2b-medium"
                            >
                                {{list.users.length}}
                            </ui-text>
                        </div>
                    </div>
                </template>
                <template v-else>
                    <ui-text type="h5">
                        Only logged in users can save user lists and add friends.
                    </ui-text>
                    <ui-button v-if="!store.config.noAuth" @click="vatsimAuth">
                        Login
                    </ui-button>
                </template>
            </div>
        </transition-group>
    </div>
</template>

<script setup lang="ts">
import UiText from '~/components/ui/text/UiText.vue';
import UiButton from '~/components/ui/buttons/UiButton.vue';
import { MAX_USER_LISTS } from '~/utils/shared';
import UiSeparator from '~/components/ui/data/UiSeparator.vue';
import SettingsUserList from '~/components/features/settings/v2/lists/SettingsUserList.vue';
import ArrowTopIcon from 'assets/icons/kit/arrow-top.svg?component';
import UiSelect from '~/components/ui/inputs/UiSelect.vue';
import type { UserSettingsV2 } from '~/utils/settings/types';
import UiSettingDisplay from '~/components/ui/data/UiSettingDisplay.vue';
import { vatsimAuth } from '../../../../../composables/vatsim/auth';

const store = useStore();
const settingsStore = useSettingsStore();

const newList = ref(false);
const activeList = ref<number | null>(null);

const activeListLive = computed(() => {
    return activeList.value !== null ? store.lists.find(x => x.id === activeList.value) ?? null : null;
});

const route = useRoute();
const router = useRouter();

const ready = ref(false);

await setupDataFetch({
    onSuccessCallback: () => {
        ready.value = true;
    },
});

watch(() => route.query.list, val => {
    if (val === undefined || val === null || val === '') {
        newList.value = false;
        activeList.value = null;
    }
    else {
        if (val === 'new') newList.value = true;
        else {
            const list = store.lists.find(x => x.id === +val);
            if (list) activeList.value = list.id;
        }
    }
}, {
    immediate: true,
});
</script>

<style scoped lang="scss">
.lists {
    position: relative;

    &_wrapper {
        display: flex;
        flex-direction: column;
        gap: 16px;
        align-items: flex-start;
    }

    &_creation {
        align-items: stretch;
    }

    &_title {
        position: relative;
        display: flex;
        gap: 16px;
        align-items: center;

        &_back {
            cursor: pointer;

            position: absolute;
            left: -32px;
            transform: rotate(-90deg);

            display: flex;
            align-items: center;
            justify-content: center;

            width: 32px;
            height: 32px;

            svg {
                width: 8px;
            }
        }
    }

    &_items {
        display: grid;
        grid-template-columns: repeat(2, calc(50% - 8px));
        row-gap: 16px;
        align-self: stretch;
        justify-content: space-between;
    }

    &__list {
        cursor: pointer;

        position: relative;

        display: flex;
        gap: 16px;
        align-items: center;
        justify-content: space-between;

        min-height: 120px;
        padding: 16px 16px 16px 32px;
        border: 1px solid $strokeDefault;
        border-radius: 4px;

        background: $whiteAlpha2;

        &::before {
            content: '';

            position: absolute;
            top: 10%;
            left: 0;

            width: 8px;
            height: 80%;
            border-top-right-radius: 8px;
            border-bottom-right-radius: 8px;

            background: var(--color);
        }

        @include hover {
            transition: 0.3s;

            &:hover {
                border-color: $strokeSecondary
            }
        }

        &_title {
            flex-grow: 1;
        }

        &_counter {
            display: flex;
            align-items: center;
            justify-content: center;

            width: 32px;
            height: 32px;
            border-radius: 9999px;

            color: $brandPrimary;

            background: $blue500Alpha12;
        }
    }

    &--appear {
        &-enter-active,
        &-leave-active {
            transition: 0.3s;
        }

        &-enter-from,
        &-leave-to {
            position: absolute;
            inset: 0;
            opacity: 0;
        }
    }
}
</style>
