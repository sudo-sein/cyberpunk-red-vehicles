const SEATED_PASSENGER_TYPES = new Set(["character", "mook"]);
const PASSENGER_ACTOR_TYPES = new Set(["character", "mook", "demon"]);

export function isPassengerActorType(type) {
    return PASSENGER_ACTOR_TYPES.has(type);
}

export function occupiesVehicleSeat(actor) {
    return SEATED_PASSENGER_TYPES.has(actor?.type);
}

export function isDemonPassenger(actor) {
    return actor?.type === "demon";
}

export function getPassengerActorRef(actor) {
    return actor?.uuid || actor?.id || null;
}

export function resolvePassengerEntries(passengerRefs, resolveActor) {
    if (!Array.isArray(passengerRefs) || typeof resolveActor !== "function") {
        return [];
    }

    const entries = [];
    const seenKeys = new Set();

    for (const rawRef of passengerRefs) {
        if (typeof rawRef !== "string" || !rawRef.trim()) continue;
        const actor = resolveActor(rawRef);
        if (!actor || actor.pack || !isPassengerActorType(actor.type)) continue;

        const canonicalRef = getPassengerActorRef(actor) ?? rawRef;
        if (seenKeys.has(canonicalRef)) continue;
        seenKeys.add(canonicalRef);

        entries.push({
            ref: canonicalRef,
            actor,
            occupiesSeat: occupiesVehicleSeat(actor),
            isDemon: isDemonPassenger(actor),
        });
    }

    return entries;
}

export function countOccupiedSeats(entries) {
    if (!Array.isArray(entries)) return 0;
    let count = 0;
    for (const entry of entries) {
        if (entry?.occupiesSeat) count += 1;
    }
    return count;
}

export function orderPassengerEntries(entries) {
    if (!Array.isArray(entries)) return [];
    const seated = [];
    const nonSeated = [];
    for (const entry of entries) {
        if (entry?.occupiesSeat) seated.push(entry);
        else nonSeated.push(entry);
    }
    return [...seated, ...nonSeated];
}

export function canAddPassenger(entries, actor, maxSeats) {
    if (!actor || !isPassengerActorType(actor.type)) {
        return {ok: false, reason: "unsupportedActorType"};
    }
    if (actor.pack) {
        return {ok: false, reason: "compendiumActorNotAllowed"};
    }

    const actorRef = getPassengerActorRef(actor);
    const alreadyAdded = entries.some(
        (entry) =>
            entry.ref === actorRef ||
            (actor.uuid && entry.actor?.uuid === actor.uuid) ||
            (actor.id && entry.actor?.id === actor.id)
    );
    if (alreadyAdded) {
        return {ok: false, reason: "alreadyPassenger"};
    }

    if (occupiesVehicleSeat(actor)) {
        const seatLimit = Math.max(0, Number(maxSeats ?? 0));
        if (countOccupiedSeats(entries) >= seatLimit) {
            return {ok: false, reason: "noAvailableSeats"};
        }
    }

    return {ok: true};
}

export function addPassengerRef(passengerRefs, actor, maxSeats, resolveActor) {
    const entries = resolvePassengerEntries(passengerRefs, resolveActor);
    const check = canAddPassenger(entries, actor, maxSeats);
    if (!check.ok) return check;

    const newRef = getPassengerActorRef(actor);
    if (!newRef) return {ok: false, reason: "unsupportedActorType"};

    return {
        ok: true,
        passengers: [...entries.map((entry) => entry.ref), newRef],
    };
}

export function removePassengerRef(passengerRefs, targetRef, resolveActor) {
    const entries = resolvePassengerEntries(passengerRefs, resolveActor);
    const nextEntries = entries.filter(
        (entry) =>
            entry.ref !== targetRef &&
            entry.actor?.uuid !== targetRef &&
            entry.actor?.id !== targetRef
    );

    const removed = nextEntries.length !== entries.length;
    const nextRefs = nextEntries.map((entry) => entry.ref);
    const changed =
        removed ||
        !Array.isArray(passengerRefs) ||
        passengerRefs.length !== nextRefs.length ||
        passengerRefs.some((ref, index) => ref !== nextRefs[index]);

    return {
        ok: true,
        removed,
        changed,
        passengers: nextRefs,
    };
}

export function getEligibleAttackPassengers(entries, {canUseActor} = {}) {
    if (!Array.isArray(entries)) return [];
    return entries
        .map((entry) => entry.actor)
        .filter((actor) => isPassengerActorType(actor?.type))
        .filter((actor) => (typeof canUseActor === "function" ? canUseActor(actor) : true));
}

export function resolveAttackActorSelection(candidates, {isGM = false} = {}) {
    const list = Array.isArray(candidates) ? candidates : [];
    if (list.length === 0) {
        return {mode: "none", actor: null, candidates: []};
    }
    if (isGM) {
        return {mode: "prompt", actor: null, candidates: list};
    }
    if (list.length === 1) {
        return {mode: "auto", actor: list[0], candidates: list};
    }
    return {mode: "prompt", actor: null, candidates: list};
}
