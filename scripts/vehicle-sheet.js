import {hasVehicleBaseStatField} from "./vehicle-upgrade-stats.mjs";
import {
    hasVehicleSourcePreset,
    isVehicleSourceItem,
    resolveSourceVehicleDisplay,
} from "./vehicle-config.js";
import {getPassengerActorRef, isPassengerActorType} from "./vehicle-passengers.js";
import {
    confirmDialogCompat,
    enrichHTMLCompat,
    fromUuidCompat,
    getBaseActorSheetClass,
    openFilePickerCompat,
    openImagePopoutCompat,
    waitDialogCompat,
} from "./foundry-compat.js";

const BaseActorSheet = getBaseActorSheetClass();

export default class CPRVehicleSheet extends BaseActorSheet {
    static MODULE_ID = "cyberpunk-red-vehicles";

    static get defaultOptions() {
        return foundry.utils.mergeObject(super.defaultOptions, {
            classes: ["cyberpunk-red-vehicles", "vehicle-sheet"],
            template: "modules/cyberpunk-red-vehicles/templates/vehicle-sheet.hbs",
            width: 560,
            height: 500,
            resizable: true,
        });
    }

    async getData() {
        const context = await super.getData();
        const system = this.actor.system;
        context.system = system;
        context.sdpPercent = system.sdp.max > 0
            ? Math.round((system.sdp.value / system.sdp.max) * 100)
            : 0;
        context.installedVehicleUpgrades = [];
        context.storedItemsByType = {};
        context.mountedWeapons = [];

        const weaponBuckets = this.actor.getVehicleWeaponsForSheet();
        context.mountedWeapons = weaponBuckets.mounted;
        const mountedWeaponIds = new Set(context.mountedWeapons.map((weapon) => weapon.id));

        const passengerData = this.actor.getPassengersForSheet();
        context.passengers = passengerData.passengers;
        context.hasPassengers = passengerData.hasPassengers;
        context.occupiedSeats = passengerData.occupiedSeats;
        context.maxSeats = passengerData.maxSeats;
        context.isOverSeatCapacity = passengerData.isOverSeatCapacity;

        for (const item of this.actor.items) {
            if (item.type === "weapon" && mountedWeaponIds.has(item.id)) continue;

            const isVehicleUpgrade =
                item.type === "itemUpgrade" && item.system?.type === "vehicle";
            const isInstalled = isVehicleUpgrade && this.actor.isVehicleUpgradeInstalled(item);
            const enrichedItem = {
                id: item.id,
                img: item.img,
                name: item.name,
                type: item.type,
                amount: Number.isFinite(Number(item.system?.amount))
                    ? Math.max(0, Number(item.system.amount))
                    : 1,
                canEditAmount: item.type === "ammo",
                canToggleInstall: isVehicleUpgrade,
                isInstalled,
            };

            if (isInstalled) {
                context.installedVehicleUpgrades.push(enrichedItem);
                continue;
            }

            if (!context.storedItemsByType[item.type]) {
                context.storedItemsByType[item.type] = [];
            }
            context.storedItemsByType[item.type].push(enrichedItem);
        }

        context.typeLabels = {};
        for (const type of Object.keys(context.storedItemsByType)) {
            context.typeLabels[type] = game.i18n.localize(`TYPES.Item.${type}`);
        }

        context.hasItems = this.actor.items.size > 0;
        context.hasInstalledVehicleUpgrades = context.installedVehicleUpgrades.length > 0;
        context.hasStoredItems = Object.keys(context.storedItemsByType).length > 0;
        context.hasMountedWeapons = context.mountedWeapons.length > 0;
        context.editable = this.isEditable;
        const sourceItemUuid =
            this.actor.getFlag(CPRVehicleSheet.MODULE_ID, "sourceItemUuid") || null;
        const sourceItemName =
            this.actor.getFlag(CPRVehicleSheet.MODULE_ID, "sourceItemName") || null;
        const sourceItemImg =
            this.actor.getFlag(CPRVehicleSheet.MODULE_ID, "sourceItemImg") || null;
        const sourceItem = sourceItemUuid ? await fromUuidCompat(sourceItemUuid) : null;
        context.sourceItemUuid = sourceItemUuid;
        context.sourceVehicle = resolveSourceVehicleDisplay({
            sourceItem,
            sourceItemUuid,
            sourceItemName,
            sourceItemImg,
        });
        context.enrichedNotes = await enrichHTMLCompat(system.notes, {async: true});
        return context;
    }

    async _updateObject(event, formData) {
        await super._updateObject(event, formData);
        if (!hasVehicleBaseStatField(formData)) return;

        await this.actor.updateVehicleBaseStatsFromCurrent();
        await this.actor.recalculateVehicleUpgrades();
    }

    activateListeners(html) {
        super.activateListeners(html);
        if (!html?.jquery) html = $(html);

        html.find(".vehicle-source-open").click(async () => {
            const uuid = this.actor.getFlag(CPRVehicleSheet.MODULE_ID, "sourceItemUuid");
            if (!uuid) return;
            const sourceItem = await fromUuidCompat(uuid);
            if (sourceItem?.sheet) {
                sourceItem.sheet.render(true);
            }
        });

        html.find(".passenger-open").click((ev) => {
            const ref =
                ev.currentTarget.dataset.passengerRef ??
                ev.currentTarget.closest("[data-passenger-ref]")?.dataset.passengerRef;
            if (!ref) return;
            const entry = this.actor.getPassengerEntries().find((p) => p.ref === ref);
            if (entry?.actor?.sheet) {
                entry.actor.sheet.render(true);
            }
        });

        if (!this.isEditable) return;

        html.find(".passenger-add").click(() => this._promptAddPassenger());

        html.find(".passenger-remove").click(async (ev) => {
            const ref = ev.currentTarget.closest("[data-passenger-ref]")?.dataset.passengerRef;
            if (!ref) return;
            await this.actor.removeVehiclePassenger(ref);
        });

        html.find(".item-edit").click((ev) => {
            const itemId = ev.currentTarget.closest("[data-item-id]").dataset.itemId;
            const item = this.actor.items.get(itemId);
            if (item) item.sheet.render(true);
        });

        html.find(".item-delete").click(async (ev) => {
            const itemId = ev.currentTarget.closest("[data-item-id]").dataset.itemId;
            const item = this.actor.items.get(itemId);
            if (!item) return;
            const confirm = await confirmDialogCompat({
                title: game.i18n.localize("CPRVEHICLES.Dialog.DeleteItem.Title"),
                content: `<p>${game.i18n.format("CPRVEHICLES.Dialog.DeleteItem.Content", {name: item.name})}</p>`,
            });
            if (confirm) await item.delete();
        });

        html.find(".vehicle-image").click(() => {
            openFilePickerCompat({
                type: "image",
                current: this.actor.img,
                callback: (path) => this.actor.update({img: path}),
            });
        });

        html.find(".vehicle-image").contextmenu((ev) => {
            ev.preventDefault();
            openImagePopoutCompat({
                src: this.actor.img,
                title: this.actor.name,
                uuid: this.actor.uuid,
            });
        });

        html.find(".vehicle-source-unlink").click(async () => {
            await this.actor.unlinkSourceVehicleItem();
            ui.notifications.info(game.i18n.localize("CPRVEHICLES.Notifications.Unlinked"));
        });

        const sourceSlot = html.find(".vehicle-source-slot")[0];
        if (sourceSlot) {
            sourceSlot.addEventListener("dragover", (ev) => {
                ev.preventDefault();
                sourceSlot.classList.add("is-drag-over");
            });
            sourceSlot.addEventListener("dragleave", (ev) => {
                if (ev.relatedTarget && sourceSlot.contains(ev.relatedTarget)) return;
                sourceSlot.classList.remove("is-drag-over");
            });
            sourceSlot.addEventListener("drop", () => {
                sourceSlot.classList.remove("is-drag-over");
            });
        }

        html.find(".item-toggle-install").click(async (ev) => {
            const row = ev.currentTarget.closest("[data-item-id]");
            if (!row?.dataset.itemId) return;
            const targetState = ev.currentTarget.dataset.install === "true";
            await this.actor.setVehicleUpgradeInstalled(row.dataset.itemId, targetState);
        });

        html.find(".vehicle-weapon-install").click(async (ev) => {
            const itemId = ev.currentTarget.closest("[data-item-id]")?.dataset.itemId;
            if (!itemId) return;
            const result = await this.actor.installVehicleWeapon(itemId);
            this._notifyVehicleWeaponResult(result);
        });

        html.find(".vehicle-weapon-uninstall").click(async (ev) => {
            const itemId = ev.currentTarget.closest("[data-item-id]")?.dataset.itemId;
            if (!itemId) return;
            const result = await this.actor.uninstallVehicleWeapon(itemId);
            this._notifyVehicleWeaponResult(result);
        });

        html.find(".vehicle-weapon-action").click(async (ev) => {
            const itemId = ev.currentTarget.closest("[data-item-id]")?.dataset.itemId;
            const actionType = ev.currentTarget.dataset.actionType;
            if (!itemId || !actionType) return;
            const result = await this.actor.applyVehicleWeaponAction(itemId, actionType);
            this._notifyVehicleWeaponResult(result);
        });

        html.find(".vehicle-weapon-fire").click(async (ev) => {
            const itemId = ev.currentTarget.closest("[data-item-id]")?.dataset.itemId;
            const fireMode = ev.currentTarget.dataset.fireMode;
            if (!itemId || !fireMode) return;
            const result = await this.actor.toggleVehicleWeaponFireMode(itemId, fireMode);
            this._notifyVehicleWeaponResult(result);
        });

        html.find(".vehicle-weapon-roll").click(async (ev) => {
            const itemId = ev.currentTarget.closest("[data-item-id]")?.dataset.itemId;
            const rollType = ev.currentTarget.dataset.rollType;
            if (!itemId || !rollType) return;

            const result = rollType === "attack"
                ? await this.actor.rollVehicleWeaponAttack(itemId, {event: ev})
                : await this.actor.rollVehicleWeaponDamage(itemId, {event: ev});

            this._notifyVehicleWeaponResult(result);
        });

        html.find(".trunk-item-amount").change(async (ev) => {
            const input = ev.currentTarget;
            const itemId = input.closest("[data-item-id]")?.dataset.itemId;
            if (!itemId) return;

            const item = this.actor.items.get(itemId);
            if (!item || item.type !== "ammo") {
                input.value = Number.isFinite(Number(item?.system?.amount))
                    ? Number(item.system.amount)
                    : 1;
                return;
            }

            const parsed = Number.parseInt(input.value, 10);
            const amount = Number.isFinite(parsed) ? Math.max(0, parsed) : 0;
            await item.update({"system.amount": amount});
            input.value = amount;
        });
    }

    _notifyVehicleWeaponResult(result) {
        if (!result || result.ok !== false) return;

        const keyMap = {
            weaponNotSupported: "CPRVEHICLES.Notifications.WeaponNotSupported",
            alreadyInstalled: "CPRVEHICLES.Notifications.WeaponAlreadyInstalled",
            notInstalled: "CPRVEHICLES.Notifications.WeaponNotInstalled",
            actionNotSupported: "CPRVEHICLES.Notifications.WeaponActionNotSupported",
            noEligiblePassengers: "CPRVEHICLES.Notifications.NoEligiblePassengers",
            actorSelectionCancelled: "CPRVEHICLES.Notifications.ActorSelectionCancelled",
            rollUnavailable: "CPRVEHICLES.Notifications.RollUnavailable",
            damageNotAvailableForSuppressive: "CPRVEHICLES.Notifications.DamageUnavailableSuppressive",
            rollCancelled: "CPRVEHICLES.Notifications.RollCancelled",
        };

        const key = keyMap[result.reason];
        if (!key) return;
        ui.notifications.warn(game.i18n.localize(key));
    }

    _notifyVehiclePassengerResult(result) {
        if (!result || result.ok !== false) return;

        const keyMap = {
            unsupportedActorType: "CPRVEHICLES.Notifications.PassengerUnsupportedType",
            compendiumActorNotAllowed: "CPRVEHICLES.Notifications.PassengerCompendiumNotAllowed",
            alreadyPassenger: "CPRVEHICLES.Notifications.PassengerAlreadyAdded",
            noAvailableSeats: "CPRVEHICLES.Notifications.NoAvailableSeats",
        };

        const key = keyMap[result.reason];
        if (!key) return;
        ui.notifications.warn(game.i18n.localize(key));
    }

    async _promptAddPassenger() {
        const currentRefs = new Set(this.actor.getPassengerEntries().map((entry) => entry.ref));
        const candidates = game.actors
            .filter((actor) => isPassengerActorType(actor.type))
            .filter((actor) => game.user?.isGM || actor.testUserPermission(game.user, "OBSERVER"))
            .filter((actor) => !currentRefs.has(getPassengerActorRef(actor)))
            .sort((a, b) => a.name.localeCompare(b.name));

        if (candidates.length === 0) {
            ui.notifications.warn(
                game.i18n.localize("CPRVEHICLES.Notifications.NoAvailablePassengersToAdd")
            );
            return;
        }

        const escape = Handlebars.escapeExpression;
        const options = candidates
            .map((actor) => {
                const ref = getPassengerActorRef(actor);
                const typeLabel = game.i18n.localize(`TYPES.Actor.${actor.type}`);
                return `<option value="${escape(ref)}">${escape(actor.name)} (${escape(typeLabel)})</option>`;
            })
            .join("");

        const content = `
      <div class="cyberpunk-red-vehicles configure-dialog">
        <div class="form-group">
          <label>${game.i18n.localize("CPRVEHICLES.Dialog.AddPassenger.Label")}</label>
          <select name="passengerRef">${options}</select>
        </div>
      </div>
    `;

        const selectedRef = await waitDialogCompat({
            title: game.i18n.localize("CPRVEHICLES.Dialog.AddPassenger.Title"),
            content,
            defaultAction: "confirm",
            buttons: [
                {
                    action: "confirm",
                    icon: "fas fa-user-plus",
                    label: game.i18n.localize("CPRVEHICLES.Dialog.AddPassenger.Confirm"),
                    default: true,
                    callback: (root) =>
                        root?.querySelector("select[name='passengerRef']")?.value || null,
                },
                {
                    action: "cancel",
                    icon: "fas fa-times",
                    label: game.i18n.localize("CPRVEHICLES.Dialog.AddPassenger.Cancel"),
                    callback: () => null,
                },
            ],
        });

        if (!selectedRef) return;
        const result = await this.actor.addVehiclePassenger(selectedRef);
        this._notifyVehiclePassengerResult(result);
    }

    async _onDropActor(_event, data) {
        if (!this.isEditable) return false;
        const actor = await Actor.implementation.fromDropData(data);
        if (!actor) return false;

        const result = await this.actor.addVehiclePassenger(actor);
        this._notifyVehiclePassengerResult(result);
        return result.ok;
    }

    async _onDropItem(event, data) {
        if (!this.isEditable) return false;
        const item = await Item.implementation.fromDropData(data);
        if (!item) return false;
        if (isVehicleSourceItem(item)) {
            if (hasVehicleSourcePreset(this.actor, CPRVehicleSheet.MODULE_ID)) {
                const confirmed = await confirmDialogCompat({
                    title: game.i18n.localize("CPRVEHICLES.Dialog.ReplaceVehicle.Title"),
                    content: `<p>${game.i18n.format("CPRVEHICLES.Dialog.ReplaceVehicle.Content", {
                        name: Handlebars.escapeExpression(item.name),
                    })}</p>`,
                });
                if (!confirmed) return false;
            }
            const result = await this.actor.configureFromVehicleItem(item);
            if (result?.ok) {
                ui.notifications.info(
                    game.i18n.format("CPRVEHICLES.Notifications.ConfiguredFromItem", {name: item.name})
                );
            }
            return result?.ok ?? false;
        }
        if (item.type === "itemUpgrade" && item.system?.type !== "vehicle") {
            ui.notifications.warn(game.i18n.localize("CPRVEHICLES.Notifications.OnlyVehicleUpgrades"));
            return false;
        }
        return super._onDropItem(event, data);
    }
}
