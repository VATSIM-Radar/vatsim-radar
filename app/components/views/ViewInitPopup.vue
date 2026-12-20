<template>
    <popup-fullscreen
        disabled
        :model-value="!!showInitPopup"
        width="600px"
    >
        <template #title>
            VATSIM Radar initialization
        </template>
        <div class="init-items">
            <div
                v-for="(item, key) in shownKeys"
                :key
                class="init_item"
                :class="[`init_item--status-${ itemTitle(key) }`]"
            >
                <div class="init_item_icon">
                    <check-icon v-if="store.initStatus[key] === true || store.initStatus[key] === 'notRequired'"/>
                    <close-icon v-else-if="store.initStatus[key] === 'failed'"/>
                </div>
                <div class="init_item_title">
                    {{ item?.title }}
                </div>
            </div>
        </div>
        <template
            v-if="retries"
            #actions
        >
            <ui-button @click="retry">
                Retry
            </ui-button>
        </template>
    </popup-fullscreen>
</template>

<script setup lang="ts">
import { useStore } from '~/store';
import type { VRInitStatus } from '~/store';
import type { PartialRecord } from '~/types';
import {
    checkForAirlines,
    checkForData,
    checkForNavigraph,
    checkForSimAware,
    checkForUpdates,
    checkForVATSpy,
    checkForVG,
    failedUpdatesCheck,
} from '~/composables/init';
import CheckIcon from '@/assets/icons/kit/check.svg?component';
import CloseIcon from '@/assets/icons/basic/close.svg?component';
import UiButton from '~/components/ui/buttons/UiButton.vue';
import PopupFullscreen from '~/components/popups/PopupFullscreen.vue';

const store = useStore();

const shownKeys: PartialRecord<keyof VRInitStatus, {
    title: string;
    method: () => PromiseLike<any>;
}> = {
    updatesCheck: {
        title: 'Initialization...',
        method: checkForUpdates,
    },
    dataGet: {
        title: 'VATSIM Data',
        method: checkForData,
    },
    vatspy: {
        title: 'VATSpy Sectorization',
        method: checkForVATSpy,
    },
    simaware: {
        title: 'SimAware TRACON',
        method: checkForSimAware,
    },
    airlines: {
        title: 'Airlines and VA',
        method: checkForAirlines,
    },
    vatglasses: {
        title: 'VATGlasses',
        method: checkForVG,
    },
    navigraph: {
        title: 'Navigraph Data',
        method: checkForNavigraph,
    },
};

const itemTitle = (key: keyof VRInitStatus) => {
    switch (store.initStatus[key]) {
        case true:
            return 'success';
        case false:
            return 'init';
        case 'notRequired':
            return 'skip';
        default:
            return store.initStatus[key];
    }
};

const retries = computed(() => {
    const retries: Array<keyof VRInitStatus> = [];

    for (const _key in store.initStatus) {
        const key = _key as keyof VRInitStatus;
        if (store.initStatus[key] === 'failed') {
            retries.push(key);
        }
    }

    if (!retries.length) return null;

    return retries;
});

const someHadLoad = ref(false);
const longInit = ref(false);

const showInitPopup = computed(() => {
    if (store.initStatus.status !== true) return false;
    const someLoading = longInit.value || failedUpdatesCheck.value || Object.entries(store.initStatus).find(([key, value]) => key !== 'dataGet' && key !== 'updatesCheck' && value === 'loading');

    // eslint-disable-next-line vue/no-side-effects-in-computed-properties
    if (someLoading && !someHadLoad.value) someHadLoad.value = true;

    return someLoading || someHadLoad.value;
});

const retry = async () => {
    await Promise.all(retries.value?.map(x => shownKeys[x]?.method()) ?? []);
};

onMounted(() => {
    setTimeout(() => {
        longInit.value = true;
    }, 5000);
});
</script>

<style scoped lang="scss">
.init {
    &-items {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    &_item {
        display: flex;
        gap: 8px;
        align-items: center;

        padding: 8px;
        border-radius: 4px;


        font-size: 14px;
        font-weight: 500;
        line-height: 100%;

        background: $darkGray800;

        &_icon {
            display: flex;
            align-items: center;
            justify-content: center;

            width: 20px;
            height: 20px;
            padding: 4px;
            border: 2px solid $darkGray400;
            border-radius: 100%;

            background: $darkGray600;

            transition: 0.3s;

            svg {
                animation: 0.3s svg-appearance ease-in-out;

                @keyframes svg-appearance {
                    0% {
                        transform: scale(0);
                    }

                    100% {
                        transform: scale(1);
                    }
                }
            }
        }

        &--status-loading .init_item_icon {
            border-color: $blue500;
            animation: 2s loading ease-in-out infinite;

            @keyframes loading {
                0% {
                    border-color: $blue400;
                }

                25% {
                    border-color: $blue500;
                }

                50% {
                    border-color: $blue600;
                }

                75% {
                    border-color: $blue500;
                }

                100% {
                    border-color: $blue400;
                }
            }
        }

        &--status-skip .init_item_icon {
            border-color: varToRgba('blue500', 0.6);
            color: $lightGray400Orig;
            background: varToRgba('blue500', 0.3);
        }

        &--status-success .init_item_icon {
            border-color: varToRgba('green500', 0.6);
            color: $lightGray400Orig;
            background: varToRgba('green500', 0.3);
        }

        &--status-failed .init_item_icon {
            border-color: varToRgba('red500', 0.6);
            color: $lightGray400Orig;
            background: varToRgba('red500', 0.3);
        }
    }
}
</style>
