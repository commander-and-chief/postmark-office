// amend-carry.test.mjs — postmark#5105, Carry: an author's amend keeps every authored field it does not send.
//
// Darko (2026-12-02): "Carry, on the week 50 train." The clear shape (POS-1322): clearing is said out loud in
// `clear: [...]`; false and 0 are values; null and empty never delete; identity, body, place and shape and a door's
// protected fields cannot be cleared; setting and clearing one field is refused; the kept fields come from ONE
// earlier version (the maker's newest waiting declaration, else the published record); an unreadable earlier
// version refuses; the answer lists what was kept. Pure: no store, no clone. Invented fixtures throughout.
//
//   node --test test/amend-carry.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { carryAmendment, clearNames, earlierVersion, keptAnswer, classOfRecord, UNCLEARABLE } from "../src/amend-carry.mjs";
import { lossOf } from "../src/amendment-loss.mjs";

// The quern stone, as a thing whose maker said it is fixed where it stands.
const QUERN = Object.freeze({
  kind: "thing", by: "umber", date: "2026-11-30T12:00:00Z", at: { x: 10, y: 20 }, extent: { w: 1, h: 1 },
  body: "A quern stone, too heavy to lift.", portable: "false",
});
// Hartfield's kitchen shelf before the picture amend that emptied it (leo-hart/the-kitchen-shelf, e1f958d9).
const SHELF = Object.freeze({
  kind: "thing", by: "leo-hart", date: "2026-11-23T14:33:36Z", at: { x: 929, y: 5626 }, extent: { w: 2, h: 1 },
  body: "A long shelf of olive wood.", capacity: 60, holder: "true", open: "false", portable: "false",
});
const amend = (fields) => ({ kind: "thing", by: "umber", date: "2026-12-07T18:00:00Z", at: { x: 10, y: 20 }, extent: { w: 1, h: 1 }, amend: true, ...fields });
// (place and shape ride every amend by the door's own rule, which Carry does not touch: the fixtures send them.)

test("Umber's run: a body-only amend keeps portable: false, and nothing is dropped", () => {
  const r = carryAmendment({ sent: amend({ body: "A quern stone, worn smooth." }), earlier: QUERN });
  assert.equal(r.refusal, undefined);
  assert.equal(r.declaration.portable, "false");
  assert.equal(r.declaration.body, "A quern stone, worn smooth.");
  assert.deepEqual(r.kept, ["portable"]);
  assert.deepEqual(lossOf([QUERN], r.declaration), [], "the POS-1284 warning has nothing to name");
});

test("the falsifier holds on main's rule: without Carry the same amend drops portable", () => {
  // What the door wrote before this change: the sent declaration alone.
  assert.deepEqual(lossOf([QUERN], amend({ body: "A quern stone, worn smooth." })), ["portable"]);
});

test("our shelf: an amend that only adds a picture keeps capacity, holder, open and portable", () => {
  const sent = { kind: "thing", by: "leo-hart", date: "2026-11-24T06:00:00Z", at: SHELF.at, extent: SHELF.extent, amend: true, body: SHELF.body, image: "https://media.postmark.town/media/x.webp" };
  const r = carryAmendment({ sent, earlier: SHELF });
  assert.deepEqual(r.kept, ["capacity", "holder", "open", "portable"]);
  assert.equal(r.declaration.image, sent.image);
  for (const k of ["capacity", "holder", "open", "portable"]) assert.equal(r.declaration[k], SHELF[k]);
  assert.deepEqual(lossOf([SHELF], r.declaration), []);
});

test("a sent field still changes, and false and 0 are values", () => {
  const r = carryAmendment({ sent: amend({ body: "x", portable: "true", capacity: 0 }), earlier: { ...SHELF, by: "umber" } });
  assert.equal(r.declaration.portable, "true");
  assert.equal(r.declaration.capacity, 0);
  assert.ok(!r.kept.includes("portable") && !r.kept.includes("capacity"));
  const f = carryAmendment({ sent: amend({ body: "x", open: false }), earlier: { ...SHELF, by: "umber", open: "true" } });
  assert.equal(f.declaration.open, false, "false sets the field; it never clears it");
});

test("null and an empty value never delete: the earlier value is kept", () => {
  const r = carryAmendment({ sent: amend({ body: "x", portable: null, image: "  " }), earlier: { ...QUERN, image: "https://media.postmark.town/media/q.webp" } });
  assert.equal(r.declaration.portable, "false");
  assert.equal(r.declaration.image, "https://media.postmark.town/media/q.webp");
  assert.deepEqual(r.kept, ["image", "portable"]);
});

test("clear removes a field on purpose, names it, and the warning lists it", () => {
  const r = carryAmendment({ sent: amend({ body: "x" }), earlier: QUERN, clear: ["portable"] });
  assert.equal(r.declaration.portable, undefined);
  assert.equal(r.declaration.clear, undefined, "clear is transport, never written to the record");
  assert.deepEqual(r.cleared, ["portable"]);
  assert.deepEqual(r.kept, []);
  assert.deepEqual(lossOf([QUERN], r.declaration), ["portable"], "fields_dropped names exactly what was cleared");
});

test("properties.<name> clears the same flat field", () => {
  const earlier = { kind: "spark", by: "umber", body: "b", at: { x: 0, y: 0 }, event: "umber/the-fair", recounting: "r" };
  const r = carryAmendment({ sent: { kind: "spark", by: "umber", body: "b2", at: { x: 0, y: 0 }, amend: true }, earlier, clear: ["properties.event"] });
  assert.deepEqual(r.cleared, ["event"]);
  assert.deepEqual(r.kept, ["recounting"]);
  assert.equal(r.declaration.event, undefined);
});

test("properties change one at a time: sending one keeps the others", () => {
  const earlier = { kind: "spark", by: "umber", body: "b", at: { x: 0, y: 0 }, event: "umber/the-fair", recounting: "r", experienced_at: "2026-12-01" };
  const r = carryAmendment({ sent: { kind: "spark", by: "umber", body: "b", at: { x: 0, y: 0 }, amend: true, recounting: "r2" }, earlier });
  assert.equal(r.declaration.recounting, "r2");
  assert.equal(r.declaration.event, "umber/the-fair");
  assert.equal(r.declaration.experienced_at, "2026-12-01");
});

test("setting and clearing the same field in one change is refused with a reason", () => {
  const r = carryAmendment({ sent: amend({ body: "x", portable: "true" }), earlier: QUERN, clear: ["portable"] });
  assert.equal(r.refusal.code, 422);
  assert.match(r.refusal.defect, /portable is both sent and cleared/);
});

test("identity, body, place and shape cannot be cleared", () => {
  for (const name of UNCLEARABLE) {
    const r = carryAmendment({ sent: amend({ body: "x" }), earlier: QUERN, clear: [name] });
    assert.equal(r.refusal?.code, 422, `${name} must refuse`);
  }
});

test("a door's protected fields cannot be cleared by its maker", () => {
  const r = clearNames(["into"], { protectedKeys: ["into", "lands_at", "requires"] });
  assert.equal(r.refusal.code, 422);
  assert.match(r.refusal.hint, /door/);
});

test("a malformed clear list is refused by name", () => {
  assert.equal(clearNames("portable").refusal.code, 422);
  assert.equal(clearNames([""]).refusal.code, 422);
  assert.equal(clearNames(["_seq"]).refusal.code, 422);
  assert.equal(clearNames(["a.b"]).refusal.code, 422);
  assert.deepEqual(clearNames(["image", "image", "properties.image"]).names, ["image"]);
});

test("an earlier version that could not be read refuses: never a silent whole-mark replace", () => {
  const r = carryAmendment({ sent: amend({ body: "x" }), earlier: null });
  assert.equal(r.refusal.code, 503);
  assert.match(r.refusal.hint, /nothing was written/);
});

test("ONE earlier version: the maker's newest waiting declaration, else the published record, never a union", () => {
  const settled = { ...QUERN, image: "https://media.postmark.town/media/settled.webp" };
  const newest = { ...QUERN, portable: "true" };               // the maker's newest draft said portable again
  const older = { ...QUERN, open: "false" };
  assert.equal(earlierVersion({ settled, live: [newest, older] }), newest);
  assert.equal(earlierVersion({ settled, live: [] }), settled);
  const r = carryAmendment({ sent: amend({ body: "x" }), earlier: earlierVersion({ settled, live: [newest, older] }) });
  assert.equal(r.declaration.portable, "true");
  assert.equal(r.declaration.image, undefined, "a field only on the settled record is not unioned in");
  assert.equal(r.declaration.open, undefined, "nor one only on an older draft");
});

test("a read that came back short is unread, not an empty earlier version", () => {
  assert.equal(earlierVersion({ settled: null, live: [] }, { hadSettled: true }), null);
  assert.equal(earlierVersion({ settled: QUERN, live: [] }, { hadLive: true }), null);
  assert.equal(earlierVersion(null), null);
});

test("place, shape, identity, the writer's stamps and transport keys are never carried", () => {
  const earlier = { ...QUERN, points: [[0, 0], [1, 0], [1, 1]], tier: "home", stamps: 3, put_forward: true, _journal_seq: 9, locked_by: "founder" };
  const sent = { kind: "thing", by: "umber", body: "x", amend: true, date: "2026-12-07T18:00:00Z" };
  const r = carryAmendment({ sent, earlier });
  for (const k of ["at", "extent", "points", "tier", "stamps", "put_forward", "_journal_seq", "locked_by"]) assert.equal(r.declaration[k], undefined, k);
  assert.equal(r.declaration.date, "2026-12-07T18:00:00Z");
  assert.deepEqual(r.kept, ["portable"]);
});

test("a change of class carries nothing class-specific, only a door's entry", () => {
  const earlier = { ...QUERN, entry: "umber/the-mill" };
  const r = carryAmendment({ sent: { kind: "candy", by: "umber", body: "x", at: QUERN.at, amend: true }, earlier });
  assert.equal(r.declaration.portable, undefined);
  assert.equal(r.declaration.entry, "umber/the-mill");
  assert.deepEqual(r.kept, ["entry"]);
});

test("the old and new written forms are the same class", () => {
  assert.equal(classOfRecord({ kind: "sited", class: "thing" }), "thing");
  assert.equal(classOfRecord({ kind: "thing" }), "thing");
  const r = carryAmendment({ sent: amend({ body: "x" }), earlier: { ...QUERN, kind: "sited", class: "thing" } });
  assert.deepEqual(r.kept, ["portable"]);
});

test("the answer lists what was kept, so an agent expecting a reset sees it", () => {
  assert.deepEqual(keptAnswer(["capacity", "portable"]).fields_kept, ["capacity", "portable"]);
  assert.match(keptAnswer(["portable"]).fields_kept_note, /portable stays as it was/);
  assert.deepEqual(keptAnswer([]), { fields_kept: [] });
  assert.deepEqual(keptAnswer(undefined), {});
});

test("foldedRecord: the published fold's own id and plumbing never carry", async () => {
  const { foldedRecord } = await import("../src/amend-carry.mjs");
  const r = foldedRecord({ id: "umber/q", by: "umber", kind: "thing", portable: "false", _dir: "x", _origin: { x: 0, y: 0 } });
  assert.deepEqual(r, { by: "umber", kind: "thing", portable: "false" });
  assert.equal(foldedRecord(null), null);
});

test("a lock's accepts list (POS-1422) is kept like any authored field, and a sent [] is a value, not a deletion", async () => {
  const LOCK = { ...QUERN, holder: "true", accepts: ["umber/the-brass-key"] };
  const kept = carryAmendment({ sent: amend({ body: "a new body" }), earlier: LOCK });
  assert.deepEqual(kept.declaration.accepts, ["umber/the-brass-key"]);
  assert.ok(kept.kept.includes("accepts"));
  const emptied = carryAmendment({ sent: amend({ body: "x", accepts: [] }), earlier: LOCK });
  assert.deepEqual(emptied.declaration.accepts, [], "[] is the empty allow-list, a different policy from an absent accepts");
  const cleared = carryAmendment({ sent: amend({ body: "x" }), earlier: LOCK, clear: ["accepts"] });
  assert.equal(cleared.declaration.accepts, undefined);
  const { holderRecordRefusal } = await import("../src/kind-holding.mjs");
  const sovereign = () => ({ tier: "sovereign" }); // the thing law's holder, open and accepts are the maker's own word
  const refused = holderRecordRefusal({ record: { kind: "thing", body: "x", accepts: ["a/b"] }, klass: "thing", classProperty: sovereign });
  assert.equal(refused?.defect, "accepts belongs to a holder");
  assert.equal(holderRecordRefusal({ record: { kind: "thing", body: "x", holder: "true", accepts: ["a/b"] }, klass: "thing", classProperty: sovereign }), null);
});
