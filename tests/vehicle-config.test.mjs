import test from "node:test";
import assert from "node:assert/strict";

import {
    buildUnlinkSourceVehicleUpdate,
    buildVehicleConfigFromItem,
    extractVehiclePresetUpgradeData,
    hasVehicleSourcePreset,
    isVehicleSourceItem,
    isVehicleUpgradeItem,
    resolveSourceVehicleDisplay,
} from "../scripts/vehicle-config.js";

const MODULE_ID = "cyberpunk-red-vehicles";

test("isVehicleSourceItem accepts only vehicle items", () => {
    assert.equal(isVehicleSourceItem({type: "vehicle"}), true);
    assert.equal(isVehicleSourceItem({type: "weapon"}), false);
    assert.equal(isVehicleSourceItem({type: "itemUpgrade"}), false);
    assert.equal(isVehicleSourceItem(null), false);
    assert.equal(isVehicleSourceItem(undefined), false);
});

test("hasVehicleSourcePreset detects configured vehicles and ignores fresh/unlinked ones", () => {
    const makeActor = (flags = {}) => ({
        getFlag: (scope, key) => (scope === MODULE_ID ? flags[key] : undefined),
    });

    assert.equal(hasVehicleSourcePreset(makeActor(), MODULE_ID), false);
    assert.equal(hasVehicleSourcePreset(makeActor({sourceItemUuid: "", sourceItemName: "   "}), MODULE_ID), false);
    assert.equal(hasVehicleSourcePreset(makeActor({sourceItemUuid: "Item.v1"}), MODULE_ID), true);
    assert.equal(hasVehicleSourcePreset(makeActor({sourceItemName: "Superbike"}), MODULE_ID), true);
    assert.equal(hasVehicleSourcePreset(null, MODULE_ID), false);
});

test("buildVehicleConfigFromItem maps vehicle item fields, flags, and baseStats", () => {
    const item = {
        type: "vehicle",
        uuid: "Compendium.cyberpunk-red-core.core_vehicles.Item.av4",
        name: "AV-4 Multipurpose Aerodyne",
        img: "icons/vehicles/av4.webp",
        system: {
            sdp: 100,
            seats: 6,
            speedCombat: 40,
            speedNarrative: "200 MPH / 322 KPH",
            description: {value: "<p>Armored aerodyne.</p>"},
        },
    };

    const config = buildVehicleConfigFromItem(item, MODULE_ID);
    assert.ok(config);
    assert.deepEqual(config.baseStats, {
        sdpMax: 100,
        spMax: 0,
        seats: 6,
        speedCombat: 40,
    });
    assert.deepEqual(config.updateData, {
        name: "AV-4 Multipurpose Aerodyne",
        img: "icons/vehicles/av4.webp",
        "prototypeToken.texture.src": "icons/vehicles/av4.webp",
        "system.sdp.value": 100,
        "system.sdp.max": 100,
        "system.sp.value": 0,
        "system.sp.max": 0,
        "system.seats": 6,
        "system.speedCombat": 40,
        "system.speedNarrative": "200 MPH / 322 KPH",
        "system.vehicleType": "AV-4 Multipurpose Aerodyne",
        "system.notes": "<p>Armored aerodyne.</p>",
        "flags.cyberpunk-red-vehicles.baseStats": {
            sdpMax: 100,
            spMax: 0,
            seats: 6,
            speedCombat: 40,
        },
        "flags.cyberpunk-red-vehicles.sourceItemUuid":
            "Compendium.cyberpunk-red-core.core_vehicles.Item.av4",
        "flags.cyberpunk-red-vehicles.sourceItemName": "AV-4 Multipurpose Aerodyne",
        "flags.cyberpunk-red-vehicles.sourceItemImg": "icons/vehicles/av4.webp",
    });
});

test("buildVehicleConfigFromItem sanitizes missing or invalid stats and omits blank img", () => {
    const item = {
        type: "vehicle",
        uuid: "Item.drone1",
        name: "Scout Drone",
        img: "",
        system: {
            sdp: 0,
            seats: "0",
            speedCombat: -5,
            speedNarrative: null,
            description: {},
        },
    };

    const config = buildVehicleConfigFromItem(item, MODULE_ID);
    assert.equal(config.updateData["system.sdp.max"], 1);
    assert.equal(config.updateData["system.sdp.value"], 1);
    assert.equal(config.updateData["system.seats"], 0);
    assert.equal(config.updateData["system.speedCombat"], 0);
    assert.equal(config.updateData["system.speedNarrative"], "");
    assert.equal(config.updateData["system.notes"], "");
    assert.equal("img" in config.updateData, false);
    assert.equal("prototypeToken.texture.src" in config.updateData, false);

    const fallbackSdp = buildVehicleConfigFromItem(
        {type: "vehicle", name: "Bare", system: {sdp: ""}},
        MODULE_ID
    );
    assert.equal(fallbackSdp.updateData["system.sdp.max"], 50);
    assert.equal(buildVehicleConfigFromItem({type: "weapon", name: "Gun"}, MODULE_ID), null);
});

test("buildUnlinkSourceVehicleUpdate clears vehicleType and source item flags", () => {
    assert.deepEqual(buildUnlinkSourceVehicleUpdate(MODULE_ID), {
        "system.vehicleType": "",
        "flags.cyberpunk-red-vehicles.-=sourceItemUuid": null,
        "flags.cyberpunk-red-vehicles.-=sourceItemName": null,
        "flags.cyberpunk-red-vehicles.-=sourceItemImg": null,
    });
});

test("resolveSourceVehicleDisplay handles empty, live, cached, and missing legacy states", () => {
    assert.equal(resolveSourceVehicleDisplay({}), null);

    assert.deepEqual(
        resolveSourceVehicleDisplay({
            sourceItem: {
                uuid: "Item.v1",
                name: "Compact Groundcar",
                img: "car.png",
                sheet: {render() {}},
            },
            sourceItemUuid: "Item.v1",
            sourceItemName: "Old Name",
            sourceItemImg: "old.png",
        }),
        {
            uuid: "Item.v1",
            name: "Compact Groundcar",
            img: "car.png",
            canOpen: true,
            isMissing: false,
        }
    );

    assert.deepEqual(
        resolveSourceVehicleDisplay({
            sourceItem: null,
            sourceItemUuid: "Compendium.pack.Item.deleted",
            sourceItemName: "Superbike",
            sourceItemImg: "bike.png",
        }),
        {
            uuid: "Compendium.pack.Item.deleted",
            name: "Superbike",
            img: "bike.png",
            canOpen: false,
            isMissing: false,
        }
    );

    assert.deepEqual(
        resolveSourceVehicleDisplay({
            sourceItem: null,
            sourceItemUuid: "Item.legacyMissing",
            sourceItemName: null,
            sourceItemImg: null,
        }),
        {
            uuid: "Item.legacyMissing",
            name: null,
            img: null,
            canOpen: false,
            isMissing: true,
        }
    );
});

test("isVehicleUpgradeItem accepts only vehicle-typed itemUpgrade items", () => {
    assert.equal(isVehicleUpgradeItem({type: "itemUpgrade", system: {type: "vehicle"}}), true);
    assert.equal(isVehicleUpgradeItem({type: "itemUpgrade", system: {type: "weapon"}}), false);
    assert.equal(isVehicleUpgradeItem({type: "weapon", system: {type: "vehicle"}}), false);
    assert.equal(isVehicleUpgradeItem(null), false);
});

test("extractVehiclePresetUpgradeData imports pre-installed upgrades from compendium cprInstallTree as installed", async () => {
    const heavyChassis = {
        _id: "oldHeavyId",
        name: "Heavy Chassis",
        type: "itemUpgrade",
        img: "icons/heavy.svg",
        folder: "folder123",
        sort: 100,
        ownership: {default: 0},
        system: {
            type: "vehicle",
            modifiers: {sdp: {type: "modifier", value: 20}},
            installedItems: {allowed: false, list: ["staleChild"], usedSlots: 1},
        },
        flags: {
            "cyberpunk-red-core": {
                _migration: {current: 50},
                cprInstallTree: [
                    {
                        _id: "nestedNosId",
                        name: "NOS",
                        type: "itemUpgrade",
                        system: {type: "vehicle"},
                    },
                ],
            },
            babele: {originalName: "Heavy Chassis"},
        },
        _stats: {compendiumSource: "Compendium.cyberpunk-red-core.core_upgrades.Item.heavy"},
    };
    const armoredChassis = {
        _id: "oldArmorId",
        name: "Бронированное шасси",
        type: "itemUpgrade",
        img: "icons/armor.svg",
        system: {type: "vehicle"},
        flags: {
            babele: {originalName: "Armored Chassis"},
        },
    };
    const weaponUpgrade = {
        _id: "oldWeaponUpId",
        name: "Smartgun Link",
        type: "itemUpgrade",
        system: {type: "weapon"},
    };

    const compendiumVehicle = {
        type: "vehicle",
        pack: "danger-gal-dossier.vehicles",
        name: "SovOil AV-4",
        system: {
            sdp: 100,
            seats: 6,
            speedCombat: 40,
            installedItems: {list: ["worldCollisionId"]},
        },
        flags: {
            "cyberpunk-red-core": {
                cprInstallTree: [heavyChassis, armoredChassis, weaponUpgrade],
            },
        },
    };

    const worldItems = new Map([
        [
            "worldCollisionId",
            {
                id: "worldCollisionId",
                name: "Unrelated World Upgrade",
                type: "itemUpgrade",
                system: {type: "vehicle"},
            },
        ],
    ]);

    const extracted = await extractVehiclePresetUpgradeData(compendiumVehicle, MODULE_ID, {
        worldItems,
    });

    assert.equal(extracted.length, 3);
    assert.deepEqual(
        extracted.map((u) => u.name),
        ["Heavy Chassis", "NOS", "Бронированное шасси"]
    );

    const first = extracted[0];
    assert.equal("_id" in first, false);
    assert.equal("folder" in first, false);
    assert.equal("sort" in first, false);
    assert.equal("ownership" in first, false);
    assert.equal("cprInstallTree" in first.flags["cyberpunk-red-core"], false);
    assert.deepEqual(first.system.installedItems.list, []);
    assert.equal(first.system.installedItems.usedSlots, 0);
    assert.equal(first.flags.babele.originalName, "Heavy Chassis");
    assert.equal(
        first._stats.compendiumSource,
        "Compendium.cyberpunk-red-core.core_upgrades.Item.heavy"
    );
    assert.deepEqual(first.flags[MODULE_ID], {
        installed: true,
        fromSourcePreset: true,
    });
    assert.equal(extracted[2].flags.babele.originalName, "Armored Chassis");
    assert.equal(extracted[2].flags[MODULE_ID].installed, true);
    // Source object must not be mutated.
    assert.equal(heavyChassis._id, "oldHeavyId");
    assert.deepEqual(heavyChassis.system.installedItems.list, ["staleChild"]);
});

test("extractVehiclePresetUpgradeData resolves world installedItems.list including duplicates", async () => {
    const makeWorldDoc = (id, name, system) => ({
        id,
        type: "itemUpgrade",
        name,
        system,
        toObject() {
            return {
                _id: id,
                type: "itemUpgrade",
                name,
                system: structuredClone(system),
                flags: {},
            };
        },
    });

    const worldItems = new Map([
        ["up1", makeWorldDoc("up1", "NOS", {type: "vehicle"})],
        ["up2", makeWorldDoc("up2", "NOS", {type: "vehicle"})],
        ["up3", makeWorldDoc("up3", "Seating Upgrade", {type: "vehicle", modifiers: {seats: {type: "modifier", value: 2}}})],
    ]);

    const worldVehicle = {
        type: "vehicle",
        name: "Custom AV-4",
        system: {
            installedItems: {list: ["up1", "up2", "up3", "missingId"]},
        },
    };

    const extracted = await extractVehiclePresetUpgradeData(worldVehicle, MODULE_ID, {worldItems});
    assert.deepEqual(
        extracted.map((u) => u.name),
        ["NOS", "NOS", "Seating Upgrade"]
    );
    assert.equal(
        extracted.every((u) => u.flags[MODULE_ID].installed === true && u.flags[MODULE_ID].fromSourcePreset === true),
        true
    );
});

test("extractVehiclePresetUpgradeData prefers live actor items and does not resurrect stale cprInstallTree", async () => {
    const liveUpgrade = {
        id: "actorUp1",
        type: "itemUpgrade",
        name: "Bulletproof Glass",
        system: {type: "vehicle"},
        toObject() {
            return {
                _id: "actorUp1",
                type: "itemUpgrade",
                name: "Bulletproof Glass",
                system: {type: "vehicle"},
                flags: {},
            };
        },
    };

    const actorOwnedVehicle = {
        type: "vehicle",
        name: "Nomad Car",
        actor: {items: new Map([["actorUp1", liveUpgrade]])},
        system: {installedItems: {list: ["actorUp1"]}},
        flags: {
            "cyberpunk-red-core": {
                cprInstallTree: [
                    {name: "Stale Upgrade 1", type: "itemUpgrade", system: {type: "vehicle"}},
                    {name: "Stale Upgrade 2", type: "itemUpgrade", system: {type: "vehicle"}},
                ],
            },
        },
    };

    const extracted = await extractVehiclePresetUpgradeData(actorOwnedVehicle, MODULE_ID);
    assert.deepEqual(
        extracted.map((u) => u.name),
        ["Bulletproof Glass"]
    );

    const strippedActorVehicle = {
        ...actorOwnedVehicle,
        system: {installedItems: {list: []}},
    };
    const extractedEmpty = await extractVehiclePresetUpgradeData(strippedActorVehicle, MODULE_ID);
    assert.deepEqual(extractedEmpty, []);
});

test("extractVehiclePresetUpgradeData resolves UUID entries and ignores bare world IDs for pack items", async () => {
    const compendiumUpgrade = {
        uuid: "Compendium.cyberpunk-red-core.core_upgrades.Item.rocket",
        pack: "cyberpunk-red-core.core_upgrades",
        type: "itemUpgrade",
        name: "Onboard Rocket Pod",
        system: {type: "vehicle"},
        toObject() {
            return {
                _id: "rocket",
                type: "itemUpgrade",
                name: "Onboard Rocket Pod",
                system: {type: "vehicle"},
                flags: {},
            };
        },
    };

    const packVehicleWithoutTree = {
        type: "vehicle",
        pack: "custom.vehicles",
        name: "Pack AV-4",
        system: {
            installedItems: {
                list: ["bareWorldId", "Compendium.cyberpunk-red-core.core_upgrades.Item.rocket"],
            },
        },
    };

    const worldItems = new Map([
        ["bareWorldId", {type: "itemUpgrade", name: "Should Not Resolve", system: {type: "vehicle"}}],
    ]);

    const extracted = await extractVehiclePresetUpgradeData(packVehicleWithoutTree, MODULE_ID, {
        worldItems,
        resolveUuid: async (uuid) =>
            uuid === compendiumUpgrade.uuid ? compendiumUpgrade : null,
    });

    assert.equal(extracted.length, 1);
    assert.equal(extracted[0].name, "Onboard Rocket Pod");
    assert.equal(extracted[0].flags.core.sourceId, compendiumUpgrade.uuid);
    assert.equal(extracted[0].flags[MODULE_ID].installed, true);
    assert.deepEqual(await extractVehiclePresetUpgradeData({type: "weapon"}, MODULE_ID), []);
});
