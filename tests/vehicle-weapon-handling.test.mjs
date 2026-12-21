import test from "node:test";
import assert from "node:assert/strict";

import {
    configureDemonAttackRoll,
    createAttackRollActorAdapter,
    deriveWeaponMountLabel,
    getDemonCombatNumber,
    getWeaponAllowedMounts,
    resolveAttackSkillForActor,
} from "../scripts/vehicle-weapon-handling.js";

function weapon({name, weaponType, weaponSkill = ""}) {
    return {
        type: "weapon",
        name,
        system: {weaponType, weaponSkill},
        getFlag: () => undefined,
    };
}

test("derives machineGun label for assault rifles", () => {
    assert.equal(
        deriveWeaponMountLabel(weapon({name: "AR", weaponType: "assaultRifle"})),
        "machineGun"
    );
});

test("derives rocketPod label (preferred over heavyMount) for rocket launchers", () => {
    assert.equal(
        deriveWeaponMountLabel(
            weapon({name: "RL", weaponType: "rocketLauncher"})
        ),
        "rocketPod"
    );
});

test("derives flamethrower label for a Flamethrower by name", () => {
    assert.equal(
        deriveWeaponMountLabel(
            weapon({name: "Flamethrower", weaponType: "shotgun", weaponSkill: "Heavy Weapons"})
        ),
        "flamethrower"
    );
});

test("derives heavyMount label for grenade launchers", () => {
    assert.equal(
        deriveWeaponMountLabel(
            weapon({name: "GL", weaponType: "grenadeLauncher"})
        ),
        "heavyMount"
    );
});

test("derives generic label for weapons with no mount category (pistols)", () => {
    assert.equal(
        deriveWeaponMountLabel(weapon({name: "Pistol", weaponType: "pistol"})),
        "generic"
    );
});

test("still maps core melee weapon types to a melee mount", () => {
    for (const weaponType of ["lightMelee", "medMelee", "heavyMelee", "vHeavyMelee"]) {
        assert.deepEqual(
            getWeaponAllowedMounts(weapon({name: weaponType, weaponType})),
            ["meleeMount"]
        );
    }
});

function skill(name, level, originalName = null) {
    return {
        type: "skill",
        name,
        system: {level},
        ...(originalName ? {flags: {babele: {originalName}}} : {}),
    };
}

function actorWithSkills(skills) {
    return {
        type: "character",
        items: skills,
        itemTypes: {skill: skills},
        getSkillLevel(skillName) {
            return skills.find((s) => s.name === skillName)?.system.level ?? 0;
        },
    };
}

test("resolves localized Babele skill when weaponSkill is English", () => {
    const heavyRu = skill("Тяжёлое оружие", 6, "Heavy Weapons");
    const actor = actorWithSkills([heavyRu]);
    const rl = weapon({name: "RL", weaponType: "rocketLauncher", weaponSkill: "Heavy Weapons"});

    const resolved = resolveAttackSkillForActor(rl, actor, "attack");
    assert.equal(resolved, heavyRu);
});

test("resolves localized Autofire skill for autofire and suppressive fire modes", () => {
    const autofireRu = skill("Автоогонь", 5);
    const actor = actorWithSkills([skill("Длинноствольное оружие", 4), autofireRu]);
    const ar = weapon({name: "AR", weaponType: "assaultRifle", weaponSkill: "Shoulder Arms"});
    const ruDict = {
        "CPR.global.itemType.skill.autofire": "Автоогонь",
        "CPR.global.itemType.skill.shoulderArms": "Длинноствольное оружие",
    };
    const localize = (key) => ruDict[key] ?? key;

    assert.equal(resolveAttackSkillForActor(ar, actor, "autofire", {localize}), autofireRu);
    assert.equal(resolveAttackSkillForActor(ar, actor, "suppressive", {localize}), autofireRu);
});

test("infers skill from weaponType when weaponSkill was blanked out", () => {
    const shoulderArms = skill("Shoulder Arms", 7);
    const actor = actorWithSkills([shoulderArms]);
    const ar = weapon({name: "AR", weaponType: "assaultRifle", weaponSkill: ""});

    assert.equal(resolveAttackSkillForActor(ar, actor, "attack"), shoulderArms);
});

test("falls back to synthetic skill object when actor lacks the required skill", () => {
    const actor = actorWithSkills([skill("Handgun", 4)]);
    const rl = weapon({name: "RL", weaponType: "rocketLauncher", weaponSkill: "Heavy Weapons"});

    const resolved = resolveAttackSkillForActor(rl, actor, "attack");
    assert.deepEqual(resolved, {name: "Heavy Weapons"});
    assert.equal(actor.getSkillLevel(resolved.name), 0);
});

test("attack roll adapter prevents undefined skillItem.name and preserves real skill level", () => {
    const autofireRu = skill("Автоматический огонь", 6, "Autofire");
    const actor = actorWithSkills([skill("Handgun", 3), autofireRu]);
    const ar = weapon({name: "AR", weaponType: "assaultRifle", weaponSkill: "Handgun"});

    const resolved = resolveAttackSkillForActor(ar, actor, "autofire");
    const rollActor = createAttackRollActorAdapter(actor, resolved);

    // Mirrors CPRWeaponItem._createAttackRoll lines 73-93
    let skillItem = rollActor.items.find((i) => i.name === ar.system.weaponSkill);
    skillItem = rollActor.items.find((i) => i.name === "Autofire");

    assert.equal(skillItem.name, "Автоматический огонь");
    assert.equal(rollActor.getSkillLevel(skillItem.name), 6);
});

test("attack roll adapter returns fallback skill when actor has no matching skill", () => {
    const actor = actorWithSkills([]);
    const rl = weapon({name: "RL", weaponType: "rocketLauncher", weaponSkill: "Heavy Weapons"});

    const resolved = resolveAttackSkillForActor(rl, actor, "attack");
    const rollActor = createAttackRollActorAdapter(actor, resolved);

    const skillItem = rollActor.items.find((i) => i.name === rl.system.weaponSkill);
    assert.equal(skillItem.name, "Heavy Weapons");
    assert.equal(rollActor.getSkillLevel(skillItem.name), 0);
});

test("attack roll adapter works when actor.items is non-writable and non-configurable", () => {
    const autofireRu = skill("Автоогонь", 5, "Autofire");
    const actor = {
        type: "character",
        itemTypes: {skill: [autofireRu]},
        getSkillLevel(skillName) {
            return skillName === "Автоогонь" ? 5 : 0;
        },
    };
    Object.defineProperty(actor, "items", {
        value: [autofireRu],
        writable: false,
        configurable: false,
    });
    const ar = weapon({name: "AR", weaponType: "assaultRifle", weaponSkill: "Shoulder Arms"});

    const resolved = resolveAttackSkillForActor(ar, actor, "autofire");
    const rollActor = createAttackRollActorAdapter(actor, resolved);

    const skillItem = rollActor.items.find((i) => i.name === "Autofire");
    assert.equal(skillItem.name, "Автоогонь");
    assert.equal(rollActor.getSkillLevel(skillItem.name), 5);
    assert.equal(createAttackRollActorAdapter("cancel", resolved), "cancel");
});

test("attack roll adapter and roll config support demon actors using combatNumber", () => {
    const demon = {
        type: "demon",
        name: "Imp",
        system: {stats: {combatNumber: 14}},
        items: [],
        getStat(statName) {
            return Number.parseInt(this.system.stats[statName], 10);
        },
    };
    const turret = weapon({name: "Heavy Turret", weaponType: "assaultRifle", weaponSkill: "Heavy Weapons"});

    assert.equal(getDemonCombatNumber(demon), 14);

    const resolved = resolveAttackSkillForActor(turret, demon, "attack");
    const rollActor = createAttackRollActorAdapter(demon, resolved);

    assert.equal(rollActor.items.find((i) => i.name === "Heavy Weapons").name, "Heavy Weapons");
    assert.equal(rollActor.getStat("ref"), 14);
    assert.equal(rollActor.getStat("dex"), 14);
    assert.equal(rollActor.getSkillLevel("Heavy Weapons"), 0);
    assert.equal(rollActor.getArmorPenaltyMods("ref"), 0);
    assert.equal(rollActor.getWoundStateMods(), 0);
    assert.deepEqual(rollActor.itemTypes.role, []);
    assert.deepEqual(Array.from(rollActor.allApplicableEffects()), []);

    const fakeRoll = {statName: "REF", statValue: 14, skillName: "Heavy Weapons", skillValue: 0};
    configureDemonAttackRoll(fakeRoll, demon, {
        localize: (key) =>
            key === "CPR.global.demon.combatNumber" ? "Боевой показатель" : key,
    });
    assert.equal(fakeRoll.statName, "Боевой показатель");
    assert.equal(fakeRoll.statValue, 14);
    assert.equal(fakeRoll.skillValue, 0);
});
