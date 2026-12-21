function getFoundry() {
    return typeof foundry !== "undefined" ? foundry : undefined;
}

export function getActorsCollection() {
    return (
        getFoundry()?.documents?.collections?.Actors ??
        (typeof Actors !== "undefined" ? Actors : undefined)
    );
}

export function getBaseActorSheetClass() {
    return (
        getFoundry()?.appv1?.sheets?.ActorSheet ??
        (typeof ActorSheet !== "undefined" ? ActorSheet : undefined)
    );
}

export function renderTemplateCompat(path, data) {
    const render =
        getFoundry()?.applications?.handlebars?.renderTemplate ??
        (typeof renderTemplate !== "undefined" ? renderTemplate : undefined);
    return render(path, data);
}

export function enrichHTMLCompat(content, options = {}) {
    const textEditor =
        getFoundry()?.applications?.ux?.TextEditor?.implementation ??
        (typeof TextEditor !== "undefined" ? TextEditor : undefined);
    return textEditor.enrichHTML(content, options);
}

export function openFilePickerCompat(options) {
    const Picker =
        getFoundry()?.applications?.apps?.FilePicker?.implementation ??
        (typeof FilePicker !== "undefined" ? FilePicker : undefined);
    const picker = new Picker(options);
    return picker.browse();
}

export function openImagePopoutCompat({src, title, uuid} = {}) {
    const f = getFoundry();
    const ImagePopoutV2 = f?.applications?.apps?.ImagePopout;
    if (ImagePopoutV2) {
        const popout = new ImagePopoutV2({
            src,
            uuid,
            window: {title},
        });
        return popout.render({force: true});
    }

    const ImagePopoutV1 =
        f?.appv1?.apps?.ImagePopout ??
        (typeof ImagePopout !== "undefined" ? ImagePopout : undefined);
    const popout = new ImagePopoutV1(src, {title, uuid});
    return popout.render(true);
}

export async function confirmDialogCompat({title, content}) {
    const f = getFoundry();
    const DialogV2 = f?.applications?.api?.DialogV2;
    if (typeof DialogV2?.confirm === "function") {
        const confirmed = await DialogV2.confirm({
            window: {title},
            content,
            rejectClose: false,
        });
        return confirmed === true;
    }

    const LegacyDialog =
        f?.appv1?.api?.Dialog ??
        (typeof Dialog !== "undefined" ? Dialog : undefined);
    const confirmed = await LegacyDialog.confirm({title, content});
    return confirmed === true;
}

export async function waitDialogCompat({title, content, buttons, defaultAction} = {}) {
    const f = getFoundry();
    const DialogV2 = f?.applications?.api?.DialogV2;
    if (typeof DialogV2?.wait === "function") {
        const RESULT_TAG = Symbol("waitDialogCompatResult");
        const v2Buttons = buttons.map((button) => ({
            action: button.action,
            label: button.label,
            ...(button.icon ? {icon: button.icon} : {}),
            default: button.default ?? button.action === defaultAction,
            callback: async (_event, buttonEl, dialog) => {
                const root = buttonEl?.form ?? dialog?.element ?? dialog ?? null;
                const value = button.callback ? await button.callback(root) : button.action;
                return {[RESULT_TAG]: true, value};
            },
        }));

        const result = await DialogV2.wait({
            window: {title},
            content,
            buttons: v2Buttons,
            rejectClose: false,
        });
        if (result && typeof result === "object" && result[RESULT_TAG]) {
            return result.value ?? null;
        }
        return result ?? null;
    }

    const LegacyDialog =
        f?.appv1?.api?.Dialog ??
        (typeof Dialog !== "undefined" ? Dialog : undefined);
    return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            resolve(value);
        };

        const legacyButtons = {};
        for (const button of buttons) {
            legacyButtons[button.action] = {
                ...(button.icon ? {icon: `<i class="${button.icon}"></i>`} : {}),
                label: button.label,
                callback: (html) => {
                    const root = html?.[0] ?? html ?? null;
                    finish(button.callback ? button.callback(root) : button.action);
                },
            };
        }

        new LegacyDialog({
            title,
            content,
            buttons: legacyButtons,
            default: defaultAction ?? buttons.find((b) => b.default)?.action,
            close: () => finish(null),
        }).render(true);
    });
}

export function getItemCompendiumSource(item) {
    return item?._stats?.compendiumSource ?? item?.flags?.core?.sourceId ?? null;
}

export async function fromUuidCompat(uuid) {
    if (typeof uuid !== "string" || !uuid.trim()) return null;
    const resolver =
        getFoundry()?.utils?.fromUuid ??
        (typeof fromUuid === "function" ? fromUuid : null);
    if (typeof resolver !== "function") return null;
    try {
        return (await resolver(uuid)) ?? null;
    } catch (_err) {
        return null;
    }
}

const VEHICLE_ACTOR_PROXY = Symbol("cyberpunk-red-vehicles.actorProxy");

function wrapActorDocumentClass(baseClass, vehicleType, VehicleActorClass) {
    if (!baseClass || baseClass[VEHICLE_ACTOR_PROXY]) return baseClass;

    return new Proxy(baseClass, {
        construct(target, args) {
            const [data] = args;
            if (data?.type === vehicleType) {
                return new VehicleActorClass(...args);
            }
            return Reflect.construct(target, args);
        },
        get(target, prop, receiver) {
            if (prop === VEHICLE_ACTOR_PROXY) return true;
            if (prop === "create") {
                return function (data, options) {
                    if (data?.type === vehicleType) {
                        return VehicleActorClass.create(data, options);
                    }
                    return target.create(data, options);
                };
            }
            if (prop === Symbol.hasInstance) {
                return function (instance) {
                    if (!instance) return false;
                    if (instance.type === vehicleType) {
                        return instance instanceof VehicleActorClass;
                    }
                    if (typeof target[Symbol.hasInstance] === "function") {
                        return target[Symbol.hasInstance](instance);
                    }
                    return false;
                };
            }
            return Reflect.get(target, prop, receiver);
        },
    });
}

// CPR assigns CONFIG.Actor.documentClass = actorConstructor in its own init hook.
// Depending on ES module resolution order, our init hook can run before CPR's;
// intercepting subsequent assignments keeps the vehicle proxy active either way.
export function installVehicleActorProxy(actorConfig, vehicleType, VehicleActorClass) {
    let currentClass = wrapActorDocumentClass(
        actorConfig.documentClass,
        vehicleType,
        VehicleActorClass
    );

    Object.defineProperty(actorConfig, "documentClass", {
        configurable: true,
        enumerable: true,
        get() {
            return currentClass;
        },
        set(nextClass) {
            currentClass = wrapActorDocumentClass(nextClass, vehicleType, VehicleActorClass);
        },
    });
}
