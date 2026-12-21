import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

import {
    confirmDialogCompat,
    enrichHTMLCompat,
    fromUuidCompat,
    getActorsCollection,
    getBaseActorSheetClass,
    getItemCompendiumSource,
    installVehicleActorProxy,
    openFilePickerCompat,
    openImagePopoutCompat,
    renderTemplateCompat,
    waitDialogCompat,
} from "../scripts/foundry-compat.js";

function withGlobals(overrides, fn) {
    const previous = new Map();
    for (const [key, value] of Object.entries(overrides)) {
        previous.set(key, Object.prototype.hasOwnProperty.call(globalThis, key) ? globalThis[key] : undefined);
        if (value === undefined) delete globalThis[key];
        else globalThis[key] = value;
    }

    const restore = () => {
        for (const [key, value] of previous.entries()) {
            if (value === undefined) delete globalThis[key];
            else globalThis[key] = value;
        }
    };

    try {
        const result = fn();
        if (result && typeof result.then === "function") {
            return result.finally(restore);
        }
        restore();
        return result;
    } catch (error) {
        restore();
        throw error;
    }
}

test("resolves v13 namespaced APIs over v12 globals", async () => {
    const v13Actors = {registerSheet() {}};
    const v12Actors = {registerSheet() {}};
    class V13ActorSheet {}
    class V12ActorSheet {}
    const calls = [];

    class V13FilePicker {
        constructor(options) {
            calls.push(["fp13", options]);
        }
        browse() {
            return "browsed-v13";
        }
    }

    class V13ImagePopout {
        constructor(options) {
            calls.push(["ip13", options]);
        }
        render(options) {
            calls.push(["ip13-render", options]);
            return "rendered-v13";
        }
    }

    await withGlobals({
        Actors: v12Actors,
        ActorSheet: V12ActorSheet,
        renderTemplate: () => "v12-tpl",
        TextEditor: {enrichHTML: () => "v12-html"},
        FilePicker: class {},
        ImagePopout: class {},
        foundry: {
            documents: {collections: {Actors: v13Actors}},
            appv1: {sheets: {ActorSheet: V13ActorSheet}},
            applications: {
                handlebars: {renderTemplate: async (p, d) => `v13:${p}:${d.x}`},
                ux: {TextEditor: {implementation: {enrichHTML: async (c) => `v13:${c}`}}},
                apps: {
                    FilePicker: {implementation: V13FilePicker},
                    ImagePopout: V13ImagePopout,
                },
            },
        },
    }, async () => {
        assert.equal(getActorsCollection(), v13Actors);
        assert.equal(getBaseActorSheetClass(), V13ActorSheet);
        assert.equal(await renderTemplateCompat("tpl.hbs", {x: 1}), "v13:tpl.hbs:1");
        assert.equal(await enrichHTMLCompat("<p>hi</p>"), "v13:<p>hi</p>");
        assert.equal(openFilePickerCompat({type: "image"}), "browsed-v13");
        assert.equal(
            openImagePopoutCompat({src: "a.png", title: "Car", uuid: "Actor.1"}),
            "rendered-v13"
        );
    });

    assert.deepEqual(calls, [
        ["fp13", {type: "image"}],
        ["ip13", {src: "a.png", uuid: "Actor.1", window: {title: "Car"}}],
        ["ip13-render", {force: true}],
    ]);
});

test("falls back to v12 globals when v13 namespaces are absent", async () => {
    const v12Actors = {registerSheet() {}};
    class V12ActorSheet {}
    const calls = [];

    class V12FilePicker {
        constructor(options) {
            calls.push(["fp12", options]);
        }
        browse() {
            return "browsed-v12";
        }
    }

    class V12ImagePopout {
        constructor(src, options) {
            calls.push(["ip12", src, options]);
        }
        render(force) {
            calls.push(["ip12-render", force]);
            return "rendered-v12";
        }
    }

    await withGlobals({
        foundry: {},
        Actors: v12Actors,
        ActorSheet: V12ActorSheet,
        renderTemplate: async (p, d) => `v12:${p}:${d.x}`,
        TextEditor: {enrichHTML: async (c) => `v12:${c}`},
        FilePicker: V12FilePicker,
        ImagePopout: V12ImagePopout,
    }, async () => {
        assert.equal(getActorsCollection(), v12Actors);
        assert.equal(getBaseActorSheetClass(), V12ActorSheet);
        assert.equal(await renderTemplateCompat("tpl.hbs", {x: 2}), "v12:tpl.hbs:2");
        assert.equal(await enrichHTMLCompat("<p>hi</p>"), "v12:<p>hi</p>");
        assert.equal(openFilePickerCompat({type: "image"}), "browsed-v12");
        assert.equal(
            openImagePopoutCompat({src: "a.png", title: "Car", uuid: "Actor.1"}),
            "rendered-v12"
        );
    });

    assert.deepEqual(calls, [
        ["fp12", {type: "image"}],
        ["ip12", "a.png", {title: "Car", uuid: "Actor.1"}],
        ["ip12-render", true],
    ]);
});

test("DialogV2 confirm and wait handle confirmation, form data, and dismissal", async () => {
    const captured = [];
    await withGlobals({
        foundry: {
            applications: {
                api: {
                    DialogV2: {
                        async confirm(opts) {
                            captured.push(["confirm", opts]);
                            return null;
                        },
                        async wait(opts) {
                            captured.push(["wait", opts]);
                            const btn = opts.buttons[0];
                            const fakeForm = {
                                querySelector: (sel) => (sel === "select[name='actorId']" ? {value: "actor-7"} : null),
                            };
                            return btn.callback({}, {form: fakeForm}, {});
                        },
                    },
                },
            },
        },
    }, async () => {
        assert.equal(await confirmDialogCompat({title: "Delete", content: "<p>Sure?</p>"}), false);
        const picked = await waitDialogCompat({
            title: "Pick",
            content: "<div></div>",
            defaultAction: "confirm",
            buttons: [
                {
                    action: "confirm",
                    icon: "fas fa-check",
                    label: "OK",
                    callback: (root) => root.querySelector("select[name='actorId']").value,
                },
                {action: "cancel", label: "Cancel", callback: () => null},
            ],
        });
        assert.equal(picked, "actor-7");
    });

    assert.equal(captured[0][1].window.title, "Delete");
    assert.equal(captured[0][1].rejectClose, false);
    assert.equal(captured[1][1].buttons[0].icon, "fas fa-check");
    assert.equal(captured[1][1].buttons[0].default, true);
});

test("DialogV2 wait preserves null callback results instead of falling back to button action", async () => {
    await withGlobals({
        foundry: {
            applications: {
                api: {
                    DialogV2: {
                        async wait(opts) {
                            const cancelBtn = opts.buttons[1];
                            // Mirrors Foundry DialogV2._onSubmit: (await callback()) ?? button.action
                            return (await cancelBtn.callback({}, {}, {})) ?? cancelBtn.action;
                        },
                    },
                },
            },
        },
    }, async () => {
        const result = await waitDialogCompat({
            title: "Choose Shooter",
            content: "<div></div>",
            defaultAction: "confirm",
            buttons: [
                {action: "confirm", label: "Select", callback: () => ({id: "a1"})},
                {action: "cancel", label: "Cancel", callback: () => null},
            ],
        });
        assert.equal(result, null);
    });
});

test("legacy Dialog fallback wraps icons and handles close without double-resolving", async () => {
    let lastConfig;
    class LegacyDialog {
        constructor(config) {
            lastConfig = config;
        }
        render() {
            const fakeEl = {
                querySelector: () => ({value: "uuid-42"}),
            };
            lastConfig.buttons.apply.callback([fakeEl]);
            lastConfig.close();
        }
    }
    LegacyDialog.confirm = async () => true;

    await withGlobals({
        foundry: {},
        Dialog: LegacyDialog,
    }, async () => {
        assert.equal(await confirmDialogCompat({title: "Delete", content: "<p>Sure?</p>"}), true);
        const result = await waitDialogCompat({
            title: "Configure",
            content: "<div></div>",
            defaultAction: "apply",
            buttons: [
                {
                    action: "apply",
                    icon: "fas fa-check",
                    label: "Apply",
                    callback: (root) => root.querySelector("select").value,
                },
            ],
        });
        assert.equal(result, "uuid-42");
    });

    assert.equal(lastConfig.buttons.apply.icon, '<i class="fas fa-check"></i>');
    assert.equal(lastConfig.default, "apply");
});

test("extracts compendium source from v13 _stats with fallback to v12 core.sourceId", () => {
    assert.equal(
        getItemCompendiumSource({
            _stats: {compendiumSource: "Compendium.cyberpunk-red-core.core_upgrades.Item.1"},
            flags: {core: {sourceId: "Compendium.old.pack.Item.2"}},
        }),
        "Compendium.cyberpunk-red-core.core_upgrades.Item.1"
    );
    assert.equal(
        getItemCompendiumSource({
            flags: {core: {sourceId: "Compendium.cyberpunk-red-core.core_upgrades.Item.2"}},
        }),
        "Compendium.cyberpunk-red-core.core_upgrades.Item.2"
    );
    assert.equal(getItemCompendiumSource({}), null);
});

test("fromUuidCompat prefers v13 foundry.utils.fromUuid, falls back to global, and swallows errors", async () => {
    await withGlobals({
        foundry: {utils: {fromUuid: async (uuid) => ({source: "v13", uuid})}},
        fromUuid: async (uuid) => ({source: "v12", uuid}),
    }, async () => {
        assert.deepEqual(await fromUuidCompat("Item.1"), {source: "v13", uuid: "Item.1"});
        assert.equal(await fromUuidCompat(""), null);
    });

    await withGlobals({
        foundry: {},
        fromUuid: async (uuid) => ({source: "v12", uuid}),
    }, async () => {
        assert.deepEqual(await fromUuidCompat("Item.2"), {source: "v12", uuid: "Item.2"});
    });

    await withGlobals({
        foundry: {
            utils: {
                fromUuid: async () => {
                    throw new Error("missing pack");
                },
            },
        },
    }, async () => {
        assert.equal(await fromUuidCompat("Compendium.bad.Item.1"), null);
    });
});

test("vehicle actor proxy survives CPR overwriting CONFIG.Actor.documentClass later in init", () => {
    const VEHICLE_TYPE = "cyberpunk-red-vehicles.vehicle";

    class BaseActor {
        constructor(data) {
            this.type = data.type;
        }
    }
    class FakeCharacterActor extends BaseActor {
        static create(data) {
            return new FakeCharacterActor(data);
        }
    }
    class FakeVehicleActor extends BaseActor {
        static create(data) {
            return new FakeVehicleActor(data);
        }
    }

    const cprActorConstructor = new Proxy(BaseActor, {
        construct(_target, [data]) {
            if (data.type !== "character") {
                throw new Error(`Unsupported Entity type for create(): ${data.type}`);
            }
            return new FakeCharacterActor(data);
        },
        get(_target, prop) {
            if (prop === "create") {
                return (data) => {
                    if (data.type !== "character") {
                        throw new Error(`Unsupported Entity type for create(): ${data.type}`);
                    }
                    return FakeCharacterActor.create(data);
                };
            }
            if (prop === Symbol.hasInstance) {
                return (inst) => inst.type === "character" && inst instanceof FakeCharacterActor;
            }
            return BaseActor[prop];
        },
    });

    // Scenario 1: module init runs BEFORE CPR assigns actorConstructor
    const configBefore = {documentClass: BaseActor};
    installVehicleActorProxy(configBefore, VEHICLE_TYPE, FakeVehicleActor);
    configBefore.documentClass = cprActorConstructor;

    const createdVehicle = configBefore.documentClass.create({type: VEHICLE_TYPE});
    const constructedVehicle = new configBefore.documentClass({type: VEHICLE_TYPE});
    const createdCharacter = configBefore.documentClass.create({type: "character"});
    assert.ok(createdVehicle instanceof FakeVehicleActor);
    assert.ok(constructedVehicle instanceof FakeVehicleActor);
    assert.ok(createdCharacter instanceof FakeCharacterActor);
    assert.equal(createdVehicle instanceof configBefore.documentClass, true);
    assert.equal(createdCharacter instanceof configBefore.documentClass, true);
    assert.equal(null instanceof configBefore.documentClass, false);

    // Scenario 2: CPR assigns actorConstructor BEFORE module init
    const configAfter = {documentClass: cprActorConstructor};
    installVehicleActorProxy(configAfter, VEHICLE_TYPE, FakeVehicleActor);

    assert.ok(configAfter.documentClass.create({type: VEHICLE_TYPE}) instanceof FakeVehicleActor);
    assert.ok(configAfter.documentClass.create({type: "character"}) instanceof FakeCharacterActor);
});

test("resolves v12 top-level lexical class bindings absent from globalThis", async () => {
    const compatSource = fs
        .readFileSync(new URL("../scripts/foundry-compat.js", import.meta.url), "utf8")
        .replaceAll("export async function ", "async function ")
        .replaceAll("export function ", "function ");

    const context = vm.createContext({});
    // Classic <script> top-level `class` declarations (as in Foundry v12 foundry.js)
    // live in the global lexical environment, NOT as properties of globalThis.
    vm.runInContext(
        `
        const foundry = {};
        class Actors { static registerSheet() { return "v12-registered"; } }
        class ActorSheet {}
        class TextEditor { static enrichHTML(s) { return "enriched:" + s; } }
        class FilePicker { browse() { return "browsed-lexical"; } }
        class ImagePopout { constructor(src, opts) { this.src = src; this.opts = opts; } render() { return "popout:" + this.src; } }
        class Dialog { static confirm() { return true; } }
        function renderTemplate(p) { return "tpl:" + p; }
        ${compatSource}
        this.__result = {
            hasOnGlobalThis: {
                ActorSheet: "ActorSheet" in globalThis,
                Actors: "Actors" in globalThis,
                Dialog: "Dialog" in globalThis,
            },
            sheetClass: getBaseActorSheetClass() === ActorSheet,
            actorsClass: getActorsCollection() === Actors,
            tpl: renderTemplateCompat("a.hbs", {}),
            html: enrichHTMLCompat("note"),
            fp: openFilePickerCompat({}),
            ip: openImagePopoutCompat({src: "car.png", title: "Car", uuid: "Actor.1"}),
            confirmPromise: confirmDialogCompat({title: "T", content: "C"}),
        };
        `,
        context
    );

    assert.deepEqual({...context.__result.hasOnGlobalThis}, {
        ActorSheet: false,
        Actors: false,
        Dialog: false,
    });
    assert.equal(context.__result.sheetClass, true);
    assert.equal(context.__result.actorsClass, true);
    assert.equal(context.__result.tpl, "tpl:a.hbs");
    assert.equal(context.__result.html, "enriched:note");
    assert.equal(context.__result.fp, "browsed-lexical");
    assert.equal(context.__result.ip, "popout:car.png");
    assert.equal(await context.__result.confirmPromise, true);
});
