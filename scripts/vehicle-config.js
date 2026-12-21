function parseFiniteNumber(value) {
    if (value === null || value === undefined) return Number.NaN;
    if (typeof value === "string" && value.trim() === "") return Number.NaN;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : Number.NaN;
}

function toNonNegativeInt(value, fallback = 0) {
    const parsed = parseFiniteNumber(value);
    return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : fallback;
}

function toPositiveInt(value, fallback = 1) {
    const parsed = parseFiniteNumber(value);
    return Number.isFinite(parsed) ? Math.max(1, Math.trunc(parsed)) : fallback;
}

const DEFAULT_CORE_SYSTEM_ID = "cyberpunk-red-core";

export function isVehicleSourceItem(item) {
    return item?.type === "vehicle";
}

export function isVehicleUpgradeItem(item) {
    return item?.type === "itemUpgrade" && item.system?.type === "vehicle";
}

function clonePlainObject(raw) {
    const plain = typeof raw?.toObject === "function" ? raw.toObject() : raw;
    if (!plain || typeof plain !== "object") return null;
    if (typeof structuredClone === "function") {
        try {
            return structuredClone(plain);
        } catch (_err) {
            // Fall back to JSON cloning if a mock object contains non-cloneable methods.
        }
    }
    return JSON.parse(JSON.stringify(plain));
}

function getInstallTreeEntries(source, coreSystemId) {
    const tree =
        typeof source?.getFlag === "function"
            ? source.getFlag(coreSystemId, "cprInstallTree")
            : source?.flags?.[coreSystemId]?.cprInstallTree;
    return Array.isArray(tree) && tree.length > 0 ? tree : null;
}

function flattenInstallTreeEntries(tree, coreSystemId, visited = new WeakSet()) {
    const flattened = [];
    for (const entry of tree) {
        if (!entry || typeof entry !== "object" || visited.has(entry)) continue;
        visited.add(entry);
        flattened.push(entry);
        const childTree = getInstallTreeEntries(entry, coreSystemId);
        if (childTree) {
            flattened.push(...flattenInstallTreeEntries(childTree, coreSystemId, visited));
        }
    }
    return flattened;
}

async function resolveInstalledListEntries(item, {ownerItems = null, worldItems = null, resolveUuid = null}) {
    const list = item?.system?.installedItems?.list;
    if (!Array.isArray(list) || list.length === 0) return [];

    const isPack = Boolean(item?.pack);
    const resolved = [];

    for (const entry of list) {
        if (entry && typeof entry === "object") {
            resolved.push(entry);
            continue;
        }
        if (typeof entry !== "string") continue;
        const ref = entry.trim();
        if (!ref) continue;

        let found = null;
        if (ownerItems && typeof ownerItems.get === "function") {
            found = ownerItems.get(ref) ?? null;
        } else if (!isPack && worldItems && typeof worldItems.get === "function") {
            found = worldItems.get(ref) ?? null;
        }

        if (!found && ref.includes(".") && typeof resolveUuid === "function") {
            try {
                found = (await resolveUuid(ref)) ?? null;
            } catch (_err) {
                found = null;
            }
        }

        if (found) resolved.push(found);
    }

    return resolved;
}

function sanitizePresetUpgradeData(rawEntry, moduleId, coreSystemId) {
    if (!isVehicleUpgradeItem(rawEntry)) return null;

    const clone = clonePlainObject(rawEntry);
    if (!isVehicleUpgradeItem(clone)) return null;

    delete clone._id;
    delete clone.folder;
    delete clone.sort;
    delete clone.ownership;

    if (clone.flags?.[coreSystemId] && typeof clone.flags[coreSystemId] === "object") {
        delete clone.flags[coreSystemId].cprInstallTree;
    }

    if (clone.system?.installedItems && typeof clone.system.installedItems === "object") {
        clone.system.installedItems.list = [];
        clone.system.installedItems.usedSlots = 0;
    }

    clone.flags = clone.flags && typeof clone.flags === "object" ? clone.flags : {};

    const hasCompendiumSource =
        Boolean(clone._stats?.compendiumSource) || Boolean(clone.flags?.core?.sourceId);
    if (
        !hasCompendiumSource &&
        rawEntry.pack &&
        typeof rawEntry.uuid === "string" &&
        rawEntry.uuid.trim()
    ) {
        clone.flags.core =
            clone.flags.core && typeof clone.flags.core === "object" ? clone.flags.core : {};
        clone.flags.core.sourceId = rawEntry.uuid.trim();
    }

    clone.flags[moduleId] = {
        ...(clone.flags[moduleId] && typeof clone.flags[moduleId] === "object"
            ? clone.flags[moduleId]
            : {}),
        installed: true,
        fromSourcePreset: true,
    };

    return clone;
}

export async function extractVehiclePresetUpgradeData(
    item,
    moduleId,
    {coreSystemId = DEFAULT_CORE_SYSTEM_ID, worldItems = null, resolveUuid = null} = {}
) {
    if (!isVehicleSourceItem(item)) return [];

    const ownerItems = item.actor?.items ?? item.parent?.items ?? null;
    const isPack = Boolean(item.pack);
    const installTree = getInstallTreeEntries(item, coreSystemId);

    let rawEntries = [];
    if (isPack) {
        rawEntries = installTree
            ? flattenInstallTreeEntries(installTree, coreSystemId)
            : await resolveInstalledListEntries(item, {resolveUuid});
    } else {
        const listEntries = await resolveInstalledListEntries(item, {
            ownerItems,
            worldItems,
            resolveUuid,
        });
        if (listEntries.length > 0) {
            rawEntries = listEntries;
        } else if (
            installTree &&
            (!ownerItems || !Array.isArray(item.system?.installedItems?.list))
        ) {
            rawEntries = flattenInstallTreeEntries(installTree, coreSystemId);
        }
    }

    const upgrades = [];
    for (const entry of rawEntries) {
        const prepared = sanitizePresetUpgradeData(entry, moduleId, coreSystemId);
        if (prepared) upgrades.push(prepared);
    }
    return upgrades;
}

export function hasVehicleSourcePreset(actor, moduleId) {
    if (!actor || typeof actor.getFlag !== "function") return false;
    const uuid = actor.getFlag(moduleId, "sourceItemUuid");
    if (typeof uuid === "string" && uuid.trim()) return true;
    const name = actor.getFlag(moduleId, "sourceItemName");
    return typeof name === "string" && name.trim().length > 0;
}

export function buildVehicleConfigFromItem(item, moduleId) {
    if (!isVehicleSourceItem(item)) return null;

    const name = String(item.name ?? "").trim();
    const img = typeof item.img === "string" && item.img.trim() ? item.img : null;
    const uuid = typeof item.uuid === "string" && item.uuid.trim() ? item.uuid : null;

    const sdp = toPositiveInt(item.system?.sdp, 50);
    const seats = toNonNegativeInt(item.system?.seats, 0);
    const speedCombat = toNonNegativeInt(item.system?.speedCombat, 0);
    const speedNarrative = String(item.system?.speedNarrative ?? "");
    const notes = String(item.system?.description?.value ?? "");

    const baseStats = {
        sdpMax: sdp,
        spMax: 0,
        seats,
        speedCombat,
    };

    const updateData = {
        ...(name ? {name} : {}),
        ...(img ? {img, "prototypeToken.texture.src": img} : {}),
        "system.sdp.value": sdp,
        "system.sdp.max": sdp,
        "system.sp.value": 0,
        "system.sp.max": 0,
        "system.seats": seats,
        "system.speedCombat": speedCombat,
        "system.speedNarrative": speedNarrative,
        "system.vehicleType": name,
        "system.notes": notes,
        [`flags.${moduleId}.baseStats`]: baseStats,
        [`flags.${moduleId}.sourceItemUuid`]: uuid,
        [`flags.${moduleId}.sourceItemName`]: name,
        [`flags.${moduleId}.sourceItemImg`]: img,
    };

    return {updateData, baseStats};
}

export function buildUnlinkSourceVehicleUpdate(moduleId) {
    return {
        "system.vehicleType": "",
        [`flags.${moduleId}.-=sourceItemUuid`]: null,
        [`flags.${moduleId}.-=sourceItemName`]: null,
        [`flags.${moduleId}.-=sourceItemImg`]: null,
    };
}

export function resolveSourceVehicleDisplay({
    sourceItem = null,
    sourceItemUuid = null,
    sourceItemName = null,
    sourceItemImg = null,
} = {}) {
    const cleanUuid =
        typeof sourceItemUuid === "string" && sourceItemUuid.trim() ? sourceItemUuid.trim() : null;
    const liveName = typeof sourceItem?.name === "string" ? sourceItem.name.trim() : "";
    const cachedName = typeof sourceItemName === "string" ? sourceItemName.trim() : "";
    const name = liveName || cachedName || null;

    if (!sourceItem && !cleanUuid && !name) {
        return null;
    }

    const liveImg = typeof sourceItem?.img === "string" && sourceItem.img.trim() ? sourceItem.img : null;
    const cachedImg = typeof sourceItemImg === "string" && sourceItemImg.trim() ? sourceItemImg : null;

    return {
        uuid: sourceItem?.uuid ?? cleanUuid,
        name,
        img: liveImg ?? cachedImg,
        canOpen: Boolean(sourceItem?.sheet),
        isMissing: !sourceItem && !name && Boolean(cleanUuid),
    };
}
