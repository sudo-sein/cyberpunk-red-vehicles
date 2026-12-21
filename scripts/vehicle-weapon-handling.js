const MELEE_WEAPON_TYPES = new Set([
    "lightmelee",
    "medmelee",
    "heavymelee",
    "vheavymelee",
]);

// Display-only priority. A weapon may match several categories (e.g. a rocket
// launcher allows both rocketPod and heavyMount); the first match wins.
const MOUNT_LABEL_PRIORITY = [
    "flamethrower",
    "machineGun",
    "rocketPod",
    "meleeMount",
    "heavyMount",
];

const WEAPON_TYPE_DEFAULT_SKILL = {
    medpistol: "Handgun",
    heavypistol: "Handgun",
    vheavypistol: "Handgun",
    smg: "Handgun",
    heavysmg: "Handgun",
    assaultrifle: "Shoulder Arms",
    shotgun: "Shoulder Arms",
    sniperrifle: "Shoulder Arms",
    grenadelauncher: "Heavy Weapons",
    rocketlauncher: "Heavy Weapons",
    bow: "Archery",
    lightmelee: "Melee Weapon",
    medmelee: "Melee Weapon",
    heavymelee: "Melee Weapon",
    vheavymelee: "Melee Weapon",
    meleeweapon: "Melee Weapon",
    thrownweapon: "Athletics",
    unarmed: "Brawling",
    martialarts: "Martial Arts",
};

const CORE_WEAPON_SKILL_I18N = {
    autofire: "CPR.global.itemType.skill.autofire",
    handgun: "CPR.global.itemType.skill.handgun",
    shoulderArms: "CPR.global.itemType.skill.shoulderArms",
    heavyWeapons: "CPR.global.itemType.skill.heavyWeapons",
    archery: "CPR.global.itemType.skill.archery",
    meleeWeapon: "CPR.global.itemType.skill.meleeWeapon",
    athletics: "CPR.global.itemType.skill.athletics",
    brawling: "CPR.global.itemType.skill.brawling",
    martialArts: "CPR.global.itemType.skill.martialArts",
};

function normalize(value) {
    return String(value ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "");
}

function normalizeSkillName(value) {
    return String(value ?? "")
        .trim()
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "");
}

function getItemOriginalName(item) {
    return item?.flags?.babele?.originalName ?? item?.name ?? "";
}

function isHeavyWeaponSkill(weapon) {
    return normalize(weapon?.system?.weaponSkill) === "heavyweapons";
}

function getWeaponTypeKey(weapon) {
    return normalize(weapon?.system?.weaponType);
}

function isFlamethrowerWeapon(weapon) {
    return (
        normalize(weapon?.name).includes("flamethrower") ||
        normalize(getItemOriginalName(weapon)).includes("flamethrower")
    );
}

export function getVehicleWeaponState(item, moduleId) {
    const data = item?.getFlag(moduleId, "vehicleWeapon") ?? {};
    return {
        installed: data.installed === true,
        mountType: typeof data.mountType === "string" ? data.mountType : null,
    };
}

export function isVehicleWeaponItem(item) {
    return item?.type === "weapon";
}

export function getWeaponAllowedMounts(weapon) {
    const typeKey = getWeaponTypeKey(weapon);
    const mounts = new Set();

    if (typeKey === "assaultrifle") mounts.add("machineGun");
    if (typeKey === "rocketlauncher") mounts.add("rocketPod");
    if (typeKey === "flamethrower" || isFlamethrowerWeapon(weapon)) {
        mounts.add("flamethrower");
    }
    if (typeKey === "meleeweapon" || MELEE_WEAPON_TYPES.has(typeKey)) {
        mounts.add("meleeMount");
    }

    if (typeKey === "rocketlauncher" || typeKey === "grenadelauncher" || isHeavyWeaponSkill(weapon)) {
        mounts.add("heavyMount");
    }

    return Array.from(mounts);
}

export function deriveWeaponMountLabel(weapon) {
    const allowed = getWeaponAllowedMounts(weapon);
    return MOUNT_LABEL_PRIORITY.find((mount) => allowed.includes(mount)) ?? "generic";
}

export function getMountedWeapons(actor, moduleId) {
    return actor.items.filter((item) => {
        if (!isVehicleWeaponItem(item)) return false;
        return getVehicleWeaponState(item, moduleId).installed;
    });
}

export function partitionVehicleWeapons(actor, moduleId) {
    const mounted = [];
    const cargo = [];

    for (const item of actor.items) {
        if (!isVehicleWeaponItem(item)) continue;
        const state = getVehicleWeaponState(item, moduleId);
        if (state.installed) mounted.push(item);
        else cargo.push(item);
    }

    mounted.sort((a, b) => a.name.localeCompare(b.name));
    cargo.sort((a, b) => a.name.localeCompare(b.name));

    return {mounted, cargo};
}

function getActorSkills(actor) {
    if (Array.isArray(actor?.itemTypes?.skill)) {
        return actor.itemTypes.skill;
    }
    if (actor?.items && typeof actor.items[Symbol.iterator] === "function") {
        return Array.from(actor.items).filter((item) => item?.type === "skill");
    }
    return [];
}

export function resolveAttackSkillForActor(
    weapon,
    attackActor,
    fireMode = "attack",
    {skillList = null, localize = null} = {}
) {
    const isAltFire = fireMode === "autofire" || fireMode === "suppressive";
    const explicitSkill = String(weapon?.system?.weaponSkill ?? "").trim();
    const inferredSkill = WEAPON_TYPE_DEFAULT_SKILL[getWeaponTypeKey(weapon)] ?? "";
    const targetSkillName = isAltFire ? "Autofire" : (explicitSkill || inferredSkill);

    const aliases = new Set();
    const normalizedTarget = normalizeSkillName(targetSkillName);
    if (normalizedTarget) aliases.add(normalizedTarget);

    let localizedTarget = "";
    const effectiveSkillList =
        skillList && Object.keys(skillList).length > 0 ? skillList : CORE_WEAPON_SKILL_I18N;
    if (normalizedTarget) {
        for (const [skillKey, i18nKey] of Object.entries(effectiveSkillList)) {
            const normalizedKey = normalizeSkillName(skillKey);
            const localized = typeof localize === "function" ? String(localize(i18nKey) ?? "") : "";
            const hasTranslation = Boolean(localized && localized !== i18nKey);
            const normalizedLocalized = hasTranslation ? normalizeSkillName(localized) : "";

            if (
                normalizedTarget === normalizedKey ||
                (normalizedLocalized && normalizedTarget === normalizedLocalized)
            ) {
                if (normalizedKey) aliases.add(normalizedKey);
                if (normalizedLocalized) aliases.add(normalizedLocalized);
                if (hasTranslation && !localizedTarget) localizedTarget = localized;
            }
        }
    }

    const actorSkills = getActorSkills(attackActor);
    if (targetSkillName) {
        const exact = actorSkills.find((skill) => skill?.name === targetSkillName);
        if (exact) return exact;
    }

    if (aliases.size > 0) {
        const matched = actorSkills.find((skill) => {
            const byName = normalizeSkillName(skill?.name);
            if (byName && aliases.has(byName)) return true;
            const byOriginal = normalizeSkillName(skill?.flags?.babele?.originalName);
            return Boolean(byOriginal && aliases.has(byOriginal));
        });
        if (matched) return matched;
    }

    return {name: localizedTarget || targetSkillName || "Handgun"};
}

export function getDemonCombatNumber(actor) {
    const raw =
        actor?.system?.stats?.combatNumber ??
        (typeof actor?.getStat === "function" ? actor.getStat("combatNumber") : 0);
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) ? parsed : 0;
}

export function configureDemonAttackRoll(cprRoll, attackActor, {localize = null} = {}) {
    if (!cprRoll || attackActor?.type !== "demon") return cprRoll;

    const i18nKey = "CPR.global.demon.combatNumber";
    const localized = typeof localize === "function" ? String(localize(i18nKey) ?? "") : "";
    cprRoll.statName = localized && localized !== i18nKey ? localized : "Combat Number";
    cprRoll.statValue = getDemonCombatNumber(attackActor);
    cprRoll.skillValue = 0;
    return cprRoll;
}

// CPRWeaponItem._createAttackRoll does an unguarded `skillItem.name` after
// `actor.items.find(...)`, which throws when skill names are localized, blank,
// or missing on the actor. Demons also extend Foundry's base Actor directly
// without CPRActor helpers (getSkillLevel, getArmorPenaltyMods, getWoundStateMods)
// and roll attacks with Combat Number instead of REF/DEX + Skill. Wrap via
// Object.create targets because Foundry defines `actor.items` as a read-only,
// non-configurable own property (a direct Proxy violates JS Proxy get-invariants).
export function createAttackRollActorAdapter(attackActor, resolvedSkill) {
    if (!attackActor || typeof attackActor !== "object" || !resolvedSkill) {
        return attackActor;
    }

    const isDemon = attackActor.type === "demon";
    const itemsProxy = attackActor.items
        ? new Proxy(Object.create(attackActor.items), {
              get(_target, itemsProp) {
                  if (itemsProp === "find") {
                      return (predicate, thisArg) => {
                          const direct = attackActor.items.find(predicate, thisArg);
                          if (direct && (!direct.type || direct.type === "skill")) {
                              return direct;
                          }
                          return resolvedSkill;
                      };
                  }
                  const value = Reflect.get(attackActor.items, itemsProp, attackActor.items);
                  return typeof value === "function" ? value.bind(attackActor.items) : value;
              },
          })
        : {find: () => resolvedSkill};

    const itemTypesProxy = new Proxy(Object.create(attackActor.itemTypes ?? {}), {
        get(_target, typeProp) {
            if (typeProp === "role") {
                return Array.isArray(attackActor.itemTypes?.role)
                    ? attackActor.itemTypes.role
                    : [];
            }
            return attackActor.itemTypes?.[typeProp];
        },
    });

    return new Proxy(Object.create(attackActor), {
        get(_target, prop) {
            if (prop === "items") return itemsProxy;
            if (prop === "itemTypes") return itemTypesProxy;
            if (isDemon) {
                if (prop === "getStat") return () => getDemonCombatNumber(attackActor);
                if (prop === "getSkillLevel") return () => 0;
                if (prop === "getArmorPenaltyMods") return () => 0;
                if (prop === "getWoundStateMods") return () => 0;
            }
            if (
                prop === "allApplicableEffects" &&
                typeof attackActor.allApplicableEffects !== "function"
            ) {
                return () => [];
            }
            const value = Reflect.get(attackActor, prop, attackActor);
            return typeof value === "function" ? value.bind(attackActor) : value;
        },
    });
}
