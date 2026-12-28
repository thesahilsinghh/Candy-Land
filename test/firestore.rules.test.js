/**
 * Security-rule tests.
 *
 * Each test names a concrete attack that was possible before the hardening
 * work and asserts the rules now refuse it. Run with:
 *   npm run test:rules
 */
const assert = require("node:assert");
const { test, before, after, describe } = require("node:test");
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");
const { readFileSync } = require("node:fs");
const { doc, getDoc, setDoc, updateDoc } = require("firebase/firestore");

let testEnv;

const ALICE = "alice-uid";
const BOB = "bob-uid";

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "candles-app-rules-test",
    firestore: {
      rules: readFileSync("firestore.rules", "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });

  // Seed catalogue and both users' data with rules disabled.
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "products/candle-1"), {
      name: "Vanilla", price: 499, quantity: 10, ordered: 0, publish: true,
    });
    await setDoc(doc(db, "users-info/" + ALICE), { mail: "alice@example.com", name: "Alice" });
    await setDoc(doc(db, "users-info/" + BOB), { mail: "bob@example.com", name: "Bob" });
    await setDoc(doc(db, "users-cart/" + ALICE), { cart: [{ id: "candle-1", quantity: 2 }] });
    await setDoc(doc(db, "orders/" + ALICE), { orders: [{ total: 1298 }] });
    await setDoc(doc(db, "reviews/candle-1"), { reviews: { [ALICE]: { rating: 5 } } });
  });
});

after(async () => {
  await testEnv?.cleanup();
});

const asAlice = () => testEnv.authenticatedContext(ALICE, { email: "alice@example.com" }).firestore();
const asBob = () => testEnv.authenticatedContext(BOB, { email: "bob@example.com" }).firestore();
const asAdmin = () => testEnv.authenticatedContext("admin-uid", { email: "admin@example.com", admin: true }).firestore();
const anon = () => testEnv.unauthenticatedContext().firestore();

describe("cross-user access", () => {
  test("a user can read their own cart", async () => {
    await assertSucceeds(getDoc(doc(asAlice(), "users-cart/" + ALICE)));
  });

  test("a user cannot read another user's cart", async () => {
    // Previously: forge the userInfo cookie with Alice's cartId.
    await assertFails(getDoc(doc(asBob(), "users-cart/" + ALICE)));
  });

  test("a user cannot read another user's order history", async () => {
    await assertFails(getDoc(doc(asBob(), "orders/" + ALICE)));
  });

  test("a user cannot read another user's profile", async () => {
    await assertFails(getDoc(doc(asBob(), "users-info/" + ALICE)));
  });

  test("anonymous users cannot read any profile", async () => {
    await assertFails(getDoc(doc(anon(), "users-info/" + ALICE)));
  });
});

describe("order integrity", () => {
  test("a user cannot write their own order document", async () => {
    // Previously: checkoutCart wrote this straight from the browser.
    await assertFails(
      setDoc(doc(asAlice(), "orders/" + ALICE), { orders: [{ total: 1 }] })
    );
  });

  test("a user cannot write another user's orders", async () => {
    await assertFails(
      setDoc(doc(asBob(), "orders/" + ALICE), { orders: [] })
    );
  });

  test("a user can still read their own orders", async () => {
    await assertSucceeds(getDoc(doc(asAlice(), "orders/" + ALICE)));
  });
});

describe("catalogue integrity", () => {
  test("anyone may read products", async () => {
    await assertSucceeds(getDoc(doc(anon(), "products/candle-1")));
  });

  test("a signed-in user cannot change a product price", async () => {
    // Previously: addProduct/updateProductOrder were exposed in the bundle.
    await assertFails(
      updateDoc(doc(asAlice(), "products/candle-1"), { price: 1 })
    );
  });

  test("a signed-in user cannot bump the ordered counter", async () => {
    await assertFails(
      updateDoc(doc(asAlice(), "products/candle-1"), { ordered: 999 })
    );
  });

  test("an admin may change a product", async () => {
    await assertSucceeds(
      updateDoc(doc(asAdmin(), "products/candle-1"), { price: 599 })
    );
  });
});

describe("profile integrity", () => {
  test("a user cannot grant themselves the admin field", async () => {
    await assertFails(
      updateDoc(doc(asAlice(), "users-info/" + ALICE), { admin: true })
    );
  });

  test("a user cannot change the email on their profile", async () => {
    await assertFails(
      updateDoc(doc(asAlice(), "users-info/" + ALICE), { mail: "attacker@example.com" })
    );
  });

  test("a user may update their own contact number", async () => {
    await assertSucceeds(
      updateDoc(doc(asAlice(), "users-info/" + ALICE), { contact: "9999999999" })
    );
  });
});

describe("reviews", () => {
  test("anyone may read reviews", async () => {
    await assertSucceeds(getDoc(doc(anon(), "reviews/candle-1")));
  });

  test("a user cannot overwrite another user's review", async () => {
    await assertFails(
      updateDoc(doc(asBob(), "reviews/candle-1"), { [`reviews.${ALICE}`]: { rating: 1 } })
    );
  });

  test("a user may write a review under their own uid", async () => {
    await assertSucceeds(
      updateDoc(doc(asBob(), "reviews/candle-1"), { [`reviews.${BOB}`]: { rating: 4 } })
    );
  });
});

describe("legitimate writes evaluate cleanly", () => {
  test("owner may update several profile fields at once", async () => {
    await assertSucceeds(
      updateDoc(doc(asAlice(), "users-info/" + ALICE), {
        contact: "8888888888",
        name: "Alice A.",
      })
    );
  });

  test("owner may replace their whole cart", async () => {
    await assertSucceeds(
      setDoc(doc(asAlice(), "users-cart/" + ALICE), {
        cart: [{ id: "candle-1", quantity: 5 }],
      })
    );
  });

  test("owner may clear their wishlist", async () => {
    await assertSucceeds(
      setDoc(doc(asAlice(), "users-wishlist/" + ALICE), { wishlist: [] })
    );
  });

  test("a second review by the same user updates in place", async () => {
    await assertSucceeds(
      updateDoc(doc(asBob(), "reviews/candle-1"), {
        [`reviews.${BOB}`]: { rating: 2, comment: "changed my mind" },
      })
    );
  });
});
