import test from "node:test";
import assert from "node:assert/strict";

import {
    addPassengerRef,
    countOccupiedSeats,
    getEligibleAttackPassengers,
    orderPassengerEntries,
    removePassengerRef,
    resolveAttackActorSelection,
    resolvePassengerEntries,
} from "../scripts/vehicle-passengers.js";

function makeActor({id, type, name = id, pack = null, owner = true}) {
    return {
        id,
        uuid: `Actor.${id}`,
        type,
        name,
        pack,
        testUserPermission: () => owner,
    };
}

function makeResolver(actors) {
    const map = new Map();
    for (const actor of actors) {
        map.set(actor.uuid, actor);
        map.set(actor.id, actor);
    }
    return (ref) => map.get(ref) ?? null;
}

test("characters and mooks occupy seats up to maxSeats and block overflow", () => {
    const pc = makeActor({id: "pc1", type: "character", name: "V"});
    const mook1 = makeActor({id: "m1", type: "mook", name: "Ganger 1"});
    const mook2 = makeActor({id: "m2", type: "mook", name: "Ganger 2"});
    const resolve = makeResolver([pc, mook1, mook2]);

    const first = addPassengerRef([], pc, 2, resolve);
    assert.equal(first.ok, true);
    assert.deepEqual(first.passengers, ["Actor.pc1"]);

    const second = addPassengerRef(first.passengers, mook1, 2, resolve);
    assert.equal(second.ok, true);
    assert.deepEqual(second.passengers, ["Actor.pc1", "Actor.m1"]);

    const overflow = addPassengerRef(second.passengers, mook2, 2, resolve);
    assert.deepEqual(overflow, {ok: false, reason: "noAvailableSeats"});
});

test("demons do not occupy seats and can be added even when seats are full or zero", () => {
    const pc = makeActor({id: "pc1", type: "character", name: "Driver"});
    const imp = makeActor({id: "d1", type: "demon", name: "Imp"});
    const efreet = makeActor({id: "d2", type: "demon", name: "Efreet"});
    const resolve = makeResolver([pc, imp, efreet]);

    const afterPc = addPassengerRef([], pc, 1, resolve);
    assert.equal(afterPc.ok, true);

    const afterImp = addPassengerRef(afterPc.passengers, imp, 1, resolve);
    assert.equal(afterImp.ok, true);

    const afterZeroSeatDemon = addPassengerRef([], efreet, 0, resolve);
    assert.equal(afterZeroSeatDemon.ok, true);

    const entries = resolvePassengerEntries(afterImp.passengers, resolve);
    assert.equal(entries.length, 2);
    assert.equal(countOccupiedSeats(entries), 1);
});

test("rejects duplicates, unsupported actor types, and compendium actors", () => {
    const pc = makeActor({id: "pc1", type: "character"});
    const ice = makeActor({id: "ice1", type: "blackIce"});
    const vehicle = makeActor({id: "v1", type: "cyberpunk-red-vehicles.vehicle"});
    const compMook = makeActor({id: "cm1", type: "mook", pack: "world.mooks"});
    const resolve = makeResolver([pc, ice, vehicle, compMook]);

    assert.deepEqual(addPassengerRef(["Actor.pc1"], pc, 4, resolve), {
        ok: false,
        reason: "alreadyPassenger",
    });
    assert.deepEqual(addPassengerRef([], ice, 4, resolve), {
        ok: false,
        reason: "unsupportedActorType",
    });
    assert.deepEqual(addPassengerRef([], vehicle, 4, resolve), {
        ok: false,
        reason: "unsupportedActorType",
    });
    assert.deepEqual(addPassengerRef([], compMook, 4, resolve), {
        ok: false,
        reason: "compendiumActorNotAllowed",
    });
});

test("prunes deleted actor refs when counting seats, adding, and removing", () => {
    const pc = makeActor({id: "pc1", type: "character"});
    const mook = makeActor({id: "m1", type: "mook"});
    const resolve = makeResolver([pc, mook]);

    const entries = resolvePassengerEntries(["Actor.deleted", "Actor.pc1"], resolve);
    assert.equal(countOccupiedSeats(entries), 1);

    const added = addPassengerRef(["Actor.deleted", "Actor.pc1"], mook, 2, resolve);
    assert.equal(added.ok, true);
    assert.deepEqual(added.passengers, ["Actor.pc1", "Actor.m1"]);

    const removed = removePassengerRef(added.passengers, "Actor.pc1", resolve);
    assert.equal(removed.removed, true);
    assert.deepEqual(removed.passengers, ["Actor.m1"]);
});

test("orders seated passengers before demons and restricts attack candidates to passengers", () => {
    const demon = makeActor({id: "d1", type: "demon", name: "Imp", owner: true});
    const mook = makeActor({id: "m1", type: "mook", name: "Gunner", owner: false});
    const pc = makeActor({id: "pc1", type: "character", name: "Solo", owner: true});
    const resolve = makeResolver([demon, mook, pc]);

    const entries = orderPassengerEntries(
        resolvePassengerEntries(["Actor.d1", "Actor.m1", "Actor.pc1"], resolve)
    );
    assert.deepEqual(
        entries.map((entry) => entry.actor.id),
        ["m1", "pc1", "d1"]
    );

    const gmCandidates = getEligibleAttackPassengers(entries, {canUseActor: () => true});
    assert.deepEqual(
        gmCandidates.map((actor) => actor.id),
        ["m1", "pc1", "d1"]
    );

    const playerCandidates = getEligibleAttackPassengers(entries, {
        canUseActor: (actor) => actor.testUserPermission(),
    });
    assert.deepEqual(
        playerCandidates.map((actor) => actor.id),
        ["pc1", "d1"]
    );
});

test("resolves attack selection mode for GM and players", () => {
    const pc1 = makeActor({id: "pc1", type: "character", name: "Solo"});
    const pc2 = makeActor({id: "pc2", type: "character", name: "Nomad"});
    const demon = makeActor({id: "d1", type: "demon", name: "Imp"});

    assert.deepEqual(resolveAttackActorSelection([], {isGM: true}), {
        mode: "none",
        actor: null,
        candidates: [],
    });

    assert.deepEqual(resolveAttackActorSelection([demon], {isGM: true}), {
        mode: "prompt",
        actor: null,
        candidates: [demon],
    });

    assert.deepEqual(resolveAttackActorSelection([pc1], {isGM: false}), {
        mode: "auto",
        actor: pc1,
        candidates: [pc1],
    });

    assert.deepEqual(resolveAttackActorSelection([pc1, pc2], {isGM: false}), {
        mode: "prompt",
        actor: null,
        candidates: [pc1, pc2],
    });

    assert.deepEqual(resolveAttackActorSelection([pc1, demon], {isGM: false}), {
        mode: "prompt",
        actor: null,
        candidates: [pc1, demon],
    });
});
