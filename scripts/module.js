import VehicleDataModel from "./vehicle-datamodel.js";
import CPRVehicleActor from "./vehicle-actor.js";
import CPRVehicleSheet from "./vehicle-sheet.js";
import {getActorsCollection, installVehicleActorProxy} from "./foundry-compat.js";

const MODULE_ID = "cyberpunk-red-vehicles";
const VEHICLE_TYPE = `${MODULE_ID}.vehicle`;

Hooks.once("init", () => {
    console.log(`${MODULE_ID} | Initializing CPR Vehicles module`);

    if (!Handlebars.helpers?.eq) {
        Handlebars.registerHelper("eq", function (a, b) {
            return a === b;
        });
    }

    CONFIG.Actor.dataModels[VEHICLE_TYPE] = VehicleDataModel;

    installVehicleActorProxy(CONFIG.Actor, VEHICLE_TYPE, CPRVehicleActor);

    getActorsCollection().registerSheet(MODULE_ID, CPRVehicleSheet, {
        types: [VEHICLE_TYPE],
        makeDefault: true,
        label: "CPRVEHICLES.SheetLabel",
    });

    console.log(`${MODULE_ID} | Data model, actor proxy, and sheet registered`);
});

// CPRItemSheet populates weaponSkill options from `actor.itemTypes.skill` for any
// non-container actor; vehicles have no skills, so editing a mounted/stored weapon
// renders an empty <select> and submits `""`. Keep the existing skill intact.
Hooks.on("preUpdateItem", (item, changes) => {
    if (item?.actor?.type !== VEHICLE_TYPE || item.type !== "weapon") return;
    if (!String(item.system?.weaponSkill ?? "").trim()) return;

    if (
        "system.weaponSkill" in changes &&
        !String(changes["system.weaponSkill"] ?? "").trim()
    ) {
        delete changes["system.weaponSkill"];
    }

    if (
        changes.system &&
        "weaponSkill" in changes.system &&
        !String(changes.system.weaponSkill ?? "").trim()
    ) {
        delete changes.system.weaponSkill;
    }
});

Hooks.on("renderCPRItemSheet", (app, html) => {
    const item = app?.document ?? app?.item ?? app?.object;
    if (item?.actor?.type !== VEHICLE_TYPE || item.type !== "weapon") return;
    const root = html instanceof HTMLElement ? html : html?.[0] ?? html;
    const select = root?.querySelector?.('select[name="system.weaponSkill"]');
    if (!select || select.options.length > 0) return;

    const currentSkill = String(item.system?.weaponSkill ?? "").trim();
    if (!currentSkill) return;

    const option = document.createElement("option");
    option.value = currentSkill;
    option.textContent = currentSkill;
    option.selected = true;
    select.appendChild(option);
});

function rerenderVehiclesWithPassenger(actor) {
    const uuid = actor?.uuid;
    const id = actor?.id;
    if (!uuid && !id) return;

    for (const vehicle of game.actors?.filter((a) => a.type === VEHICLE_TYPE) ?? []) {
        const refs = vehicle.system?.passengers;
        if (!Array.isArray(refs) || refs.length === 0) continue;
        if (!refs.some((ref) => ref === uuid || ref === id)) continue;
        if (vehicle.sheet?.rendered) {
            vehicle.sheet.render(false);
        }
    }
}

Hooks.on("updateActor", (actor) => rerenderVehiclesWithPassenger(actor));
Hooks.on("deleteActor", (actor) => rerenderVehiclesWithPassenger(actor));

function rerenderVehiclesWithSourceItem(item) {
    if (item?.type !== "vehicle" || !item.uuid) return;

    for (const vehicle of game.actors?.filter((a) => a.type === VEHICLE_TYPE) ?? []) {
        if (vehicle.getFlag(MODULE_ID, "sourceItemUuid") !== item.uuid) continue;
        if (vehicle.sheet?.rendered) {
            vehicle.sheet.render(false);
        }
    }
}

Hooks.on("updateItem", (item) => rerenderVehiclesWithSourceItem(item));
Hooks.on("deleteItem", (item) => rerenderVehiclesWithSourceItem(item));

Hooks.once("ready", () => {
    console.log(`${MODULE_ID} | Module ready. Actor.TYPES:`, Actor.TYPES);

    const vehicleActors = game.actors.filter((actor) => actor.type === VEHICLE_TYPE);
    for (const actor of vehicleActors) {
        if (!game.user?.isGM && !actor.isOwner) continue;
        if (typeof actor.ensureVehicleUpgradeInstallStateMigration === "function") {
            actor.ensureVehicleUpgradeInstallStateMigration();
        }
    }
});
