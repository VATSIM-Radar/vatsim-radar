<template>
    <div
        v-if="presets"
        class="presets"
        :class="{ 'presets--create-reverse': createReverse }"
    >
        <div
            v-if="store.user"
            class="__info-sections"
        >
            <div
                v-if="noConfirm || (!currentPreset && Object.keys(selectedPreset).length)"
                class="presets__create __info-sections"
            >
                <ui-block-title
                    :collapsed="createCollapse ? activeCreatePreset : undefined"
                    remove-margin
                    @update:collapsed="activeCreatePreset = $event"
                >
                    <slot name="title">
                        Save Current Settings
                    </slot>
                </ui-block-title>

                <template v-if="!createCollapse || !activeCreatePreset">
                    <div class="presets__row presets__row--no-wrap">
                        <ui-input-text
                            v-model="newPresetName"
                            placeholder="Save as..."
                        />
                        <div class="presets__row_divider"/>
                        <ui-button
                            :disabled="presets.length >= maxPresets || !newPresetName || presets.some(x => x.name.toLowerCase() === newPresetName?.toLowerCase())"
                            size="S"
                            type="secondary"
                            @click="createPreset"
                        >
                            <template #icon>
                                <save-icon/>
                            </template>

                            Save
                        </ui-button>
                    </div>

                    <slot
                        name="data"
                        :preset="selectedPreset"
                    />
                </template>
            </div>
            <ui-notification v-else-if="!presets.length" type="info">
                There is nothing to save... yet
            </ui-notification>

            <small
                v-if="presets.length >= maxPresets"
                class="presets__warning"
            >
                Maximum number of presets is {{ maxPresets }}.
            </small>

            <template v-if="presets.length">
                <vue-draggable
                    v-model="localPresets"
                    class="presets__drag-container"
                    handle=".presets__drag"
                    :on-change="sortPresets"
                >
                    <div
                        v-for="preset in localPresets"
                        :key="preset.id"
                        class="presets__list __info-sections"
                    >
                        <ui-block-title
                            class="presets__list-title"
                            :collapsed="activePreset?.id !== preset.id"
                            remove-margin
                            @update:collapsed="!$event ? activePreset = preset : activePreset = null"
                        >
                            {{ preset.name }}

                            <template #append>
                                <div class="presets__list-title_append">
                                    <ui-toggle
                                        :model-value="currentPreset === preset.id"
                                        @click.stop
                                        @update:modelValue="$event ? noConfirm ? emit('save', preset.json, preset.id) : [states.load = true, activePreset = preset] : emit('reset')"
                                    />
                                    <drag-icon class="presets__drag"/>
                                </div>
                            </template>
                        </ui-block-title>

                        <template v-if="activePreset?.id === preset.id">
                            <div class="presets__row">
                                <ui-input-text
                                    :model-value="activePreset!.name"
                                    width="100%"
                                    @change="renamePreset()"
                                    @update:modelValue="activePreset!.name = $event ?? ''"
                                />
                                <div v-if="!disableActions" class="presets__row_divider"/>
                                <ui-tooltip
                                    v-if="!disableActions"
                                    location="bottom"
                                    open-method="mouseOver"
                                >
                                    <template #activator>
                                        <ui-button
                                            size="S"
                                            type="secondary"
                                            @click="exportPreset(activePreset!)"
                                        >
                                            <template #icon>
                                                <export-icon/>
                                            </template>
                                        </ui-button>
                                    </template>

                                    Export
                                </ui-tooltip>
                                <ui-tooltip
                                    v-if="shareUrl"
                                    location="bottom"
                                    open-method="mouseOver"
                                >
                                    <template #activator>
                                        <ui-button
                                            size="S"
                                            type="secondary"
                                            @click="share.copy(shareUrl)"
                                        >
                                            <template #icon>
                                                <check-icon v-if="share.copyState.value"/>
                                                <share-icon v-else/>
                                            </template>
                                        </ui-button>
                                    </template>

                                    Copy Link
                                </ui-tooltip>
                                <ui-tooltip
                                    v-if="copy"
                                    location="left"
                                    open-method="mouseOver"
                                >
                                    <template #activator>
                                        <ui-button
                                            :disabled="presets.length >= maxPresets"
                                            size="S"
                                            type="secondary"
                                            @click="states.copy = true"
                                        >
                                            <template #icon>
                                                <copy-icon/>
                                            </template>
                                        </ui-button>
                                    </template>

                                    Copy
                                </ui-tooltip>
                                <ui-tooltip
                                    v-if="!disableActions"
                                    location="left"
                                    open-method="mouseOver"
                                >
                                    <template #activator>
                                        <ui-button
                                            :disabled="isCurrentPreset(activePreset!)"
                                            size="S"
                                            type="secondary"
                                            @click="states.overwrite = true"
                                        >
                                            <template #icon>
                                                <save-icon/>
                                            </template>
                                        </ui-button>
                                    </template>

                                    Save
                                </ui-tooltip>
                            </div>

                            <slot
                                :id="preset.id"
                                name="data"
                                :preset="preset.json"
                            />

                            <div class="presets__delete">
                                <ui-button
                                    focus-color="red700"
                                    hover-color="red300"
                                    link-color="red500"
                                    theme="red"
                                    type="link"
                                    @click="states.delete = true"
                                >
                                    Delete preset
                                </ui-button>
                            </div>
                        </template>
                    </div>
                </vue-draggable>
            </template>
        </div>
        <ui-button
            v-else
            @click="vatsimAuth"
        >
            Authorize to manage presets
        </ui-button>

        <template v-if="activePreset">
            <popup-fullscreen v-model="states.load">
                <template #title>
                    Preset Load
                </template>
                You are about to load preset {{ activePreset.name }}. That will overwrite all your current settings.
                <template #actions>
                    <ui-button
                        type="secondary"
                        @click="[emit('save', activePreset.json, activePreset.id), states.load = false]"
                    >
                        Load and overwrite
                    </ui-button>
                    <ui-button @click="states.load = false">
                        Cancel
                    </ui-button>
                </template>
            </popup-fullscreen>
            <popup-fullscreen v-model="states.copy">
                <template #title>
                    Preset Copy
                </template>
                You are about to copy {{ activePreset.name }} preset with it's saved settings.

                <ui-input-text
                    v-model="copyPresetName"
                    placeholder="Copy as..."
                />
                <template #actions>
                    <ui-button type="secondary" @click="states.copy = false">
                        Cancel
                    </ui-button>
                    <ui-button
                        :disabled="!copyPresetName || presets.some(x => x.name.toLowerCase() === copyPresetName?.toLowerCase())"
                        @click="[copyPreset(), states.copy = false]"
                    >
                        Copy preset
                    </ui-button>
                </template>
            </popup-fullscreen>
            <popup-fullscreen v-model="states.overwrite">
                <template #title>
                    Preset Save
                </template>
                You are about to save {{ activePreset.name }} preset with current settings. That will delete all previous selected preset data.
                <template #actions>
                    <ui-button type="secondary" @click="states.overwrite = false">
                        Cancel
                    </ui-button>
                    <ui-button
                        @click="[overwritePreset(), states.overwrite = false]"
                    >
                        Save preset
                    </ui-button>
                </template>
            </popup-fullscreen>
            <popup-fullscreen
                v-model="states.delete"
                width="600px"
            >
                <template #title>
                    Preset Delete
                </template>
                You are about to <strong>permanently</strong> delete {{ activePreset.name }} preset
                <template #actions>
                    <ui-button
                        primary-color="red500"
                        type="secondary"
                        @click="deletePreset()"
                    >
                        Permanently delete
                    </ui-button>
                    <ui-button
                        type="secondary"
                        @click="exportPreset(activePreset)"
                    >
                        Backup data
                    </ui-button>
                    <ui-button
                        type="primary"
                        @click="states.delete = false"
                    >
                        Cancel that
                    </ui-button>
                </template>
            </popup-fullscreen>
        </template>
    </div>
</template>

<script setup lang="ts">
import UiInputText from '~/components/ui/inputs/UiInputText.vue';
import UiButton from '~/components/ui/buttons/UiButton.vue';
import { useFileDownload } from '~/composables/settings';
import UiBlockTitle from '~/components/ui/text/UiBlockTitle.vue';
import SaveIcon from 'assets/icons/kit/save.svg?component';
import ExportIcon from 'assets/icons/kit/load.svg?component';
import UiTooltip from '~/components/ui/data/UiTooltip.vue';
import ShareIcon from '~/assets/icons/kit/share.svg?component';
import CheckIcon from '~/assets/icons/kit/check.svg?component';
import DragIcon from '~/assets/icons/kit/drag.svg?component';
import type { UserPreset } from '#prisma';
import { useStore } from '~/store';
import UiToggle from '~/components/ui/inputs/UiToggle.vue';
import equal from 'deep-equal';
import PopupFullscreen from '~/components/popups/PopupFullscreen.vue';
import UiNotification from '~/components/ui/data/UiNotification.vue';
import { vatsimAuth } from '../../../../composables/vatsim/auth';
import CopyIcon from '~/assets/icons/kit/copy.svg?component';

const props = defineProps({
    presets: {
        type: Array as PropType<UserPreset[]>,
        required: true,
    },
    copy: {
        type: Boolean,
        default: false,
    },
    selectedPreset: {
        type: Object as PropType<UserCustomPreset['json']>,
        required: true,
    },
    type: {
        type: String,
        required: true,
    },
    endpointSuffix: {
        type: String,
        required: true,
    },
    refresh: {
        type: Function,
        required: true,
    },
    maxPresets: {
        type: Number,
        required: true,
    },
    hasShare: {
        type: Boolean,
        default: false,
    },
    disableActions: {
        type: Boolean,
        default: false,
    },
    noConfirm: {
        type: Boolean,
        default: false,
    },
    createCollapse: {
        type: Boolean,
        default: false,
    },
    createReverse: {
        type: Boolean,
        default: false,
    },
});
const emit = defineEmits({
    create(name: string, data: UserCustomPreset['json']) {
        return true;
    },
    save(data: UserCustomPreset['json'], id: number) {
        return true;
    },
    reset() {
        return true;
    },
});

defineSlots<{ title: () => any; data: (settings: { preset: UserCustomPreset['json']; id?: number }) => any }>();

const VueDraggable = defineAsyncComponent(() => import('vue-draggable-plus').then(module => module.VueDraggable));

// eslint-disable-next-line vue/no-setup-props-reactivity-loss
const localPresets = shallowRef(props.presets);

watch(() => props.presets, val => localPresets.value = val);

const config = useRuntimeConfig();
export type UserCustomPreset = Omit<UserPreset, 'json'> & { [key: string]: any };

const shareUrl = computed(() => {
    if (!props.hasShare || !activePreset.value) return;

    return `${ config.public.DOMAIN }?${ props.type }=${ activePreset.value.id }`;
});

const share = useCopyText();

const store = useStore();

const newPresetName = ref<string | null>('');
const copyPresetName = ref<string | null>('');
const activePreset = shallowRef<UserCustomPreset | null>(null);
// eslint-disable-next-line vue/no-setup-props-reactivity-loss
const activeCreatePreset = ref<boolean | null>(!!props.presets.length);

const currentPreset = computed(() => {
    return props.presets.find(x => equal(x.json, props.selectedPreset))?.id ?? null;
});

watch(currentPreset, () => {
    if (!activePreset.value && currentPreset.value) activePreset.value = props.presets.find(x => x.id === currentPreset.value) ?? null;
}, {
    immediate: true,
});

const states = reactive({
    delete: false,
    rename: false,
    load: false,
    overwrite: false,
    copy: false,
});

const isCurrentPreset = (preset: UserCustomPreset) => {
    return currentPreset.value === preset.id;
};

const createPreset = async () => {
    emit('create', newPresetName.value ?? '', props.selectedPreset);
};

const copyPreset = async () => {
    emit('create', copyPresetName.value ?? '', activePreset.value!.json);
};

const exportPreset = (preset: UserCustomPreset) => {
    useFileDownload({
        fileName: `vatsim-radar-${ props.type }-${ preset.name.replaceAll(' ', '-') }-${ Date.now() }.json`,
        mime: 'application/json',
        blob: new Blob([JSON.stringify(preset)], { type: 'application/json' }),
    });
};

const sortPresets = async () => {
    await $fetch('/api/user/presets/sort', {
        method: 'PUT',
        body: localPresets.value.map(x => x.id),
    });
    await props.refresh();
};

const overwritePreset = async () => {
    await $fetch<UserCustomPreset>(`/api/user/${ props.endpointSuffix }/${ activePreset.value!.id }`, {
        method: 'PUT',
        body: {
            json: toRaw(props.selectedPreset),
        },
    });
    props.refresh();
};

const renamePreset = async () => {
    await $fetch<UserCustomPreset>(`/api/user/${ props.endpointSuffix }/${ activePreset.value!.id }`, {
        method: 'PUT',
        body: {
            name: activePreset.value!.name,
        },
    });
};

const deletePreset = async () => {
    await $fetch<UserCustomPreset>(`/api/user/${ props.endpointSuffix }/${ activePreset.value!.id }`, {
        method: 'DELETE',
    });
    states.delete = false;
    await props.refresh();
    activePreset.value = null;
};
</script>

<style scoped lang="scss">
.presets {
    &__row {
        display: flex;
        gap: 16px;
        align-items: center;

        &:not(.presets__row--no-wrap) {
            @include mobileOnly {
                flex-wrap: wrap;
                row-gap: 8px;
            }
        }

        .button {
            min-width: 32px;
        }

        &_divider {
            width: 1px;
            height: 24px;
            background: varToRgba('lightGray500', 0.2);

            @include mobileOnly {
                display: none;
            }
        }
    }

    &__drag-container {
        display: flex;
        flex-direction: column;
        gap: 8px;
    }

    &__warning {
        color: $red400;
    }

    &__list-title {
        position: relative;

        :deep(.title_append) {
            position: static;
            margin-right: auto;
        }

        &_append {
            display: flex;
            align-items: center;
        }
    }

    &__drag {
        cursor: grab;
        position: absolute;
        right: 64px;
        width: 24px;
    }

    &__delete {
        display: flex;
        justify-content: flex-end;
    }

    &--create-reverse .__info-sections {
        >* {
            order: 0;
        }

        .presets__create {
            order: 1;
        }
    }
}
</style>
