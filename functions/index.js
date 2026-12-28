const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

initializeApp();
const db = getFirestore();

const DELIVERY_COST = 300;
const MAX_QUANTITY_PER_LINE = 20;

/**
 * Places an order for the calling user.
 *
 * The client sends no prices and no totals — only product ids and quantities.
 * Every monetary figure is read from the `products` collection inside a
 * transaction, so a tampered client cannot influence what is charged or
 * oversell stock that another concurrent order has already taken.
 */
exports.placeOrder = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) {
    throw new HttpsError("unauthenticated", "Sign in to place an order.");
  }

  const lines = normaliseLines(request.data?.items);
  if (lines.length === 0) {
    throw new HttpsError("invalid-argument", "Cart is empty.");
  }

  const orderRef = db.collection("orders").doc(uid);
  const cartRef = db.collection("users-cart").doc(uid);

  try {
    return await db.runTransaction(async (tx) => {
      // Read every product first: Firestore transactions require all reads
      // to precede all writes.
      const productRefs = lines.map((line) =>
        db.collection("products").doc(line.id)
      );
      const productSnaps = await tx.getAll(...productRefs);
      const orderSnap = await tx.get(orderRef);

      const pricedLines = [];
      let subtotal = 0;

      productSnaps.forEach((snap, index) => {
        const line = lines[index];

        if (!snap.exists) {
          throw new HttpsError(
            "not-found",
            `Product ${line.id} is no longer available.`
          );
        }

        const product = snap.data();

        if (product.publish === false) {
          throw new HttpsError(
            "failed-precondition",
            `${product.name} is not available for purchase.`
          );
        }

        const price = Number(product.price);
        if (!Number.isFinite(price) || price < 0) {
          throw new HttpsError(
            "internal",
            `Product ${line.id} has an invalid price.`
          );
        }

        const stock = Number(product.quantity);
        if (Number.isFinite(stock) && stock < line.quantity) {
          throw new HttpsError(
            "failed-precondition",
            `Only ${stock} of ${product.name} left in stock.`
          );
        }

        // Work in paise to avoid binary floating-point drift on money.
        const linePaise = Math.round(price * 100) * line.quantity;
        subtotal += linePaise;

        pricedLines.push({
          id: line.id,
          name: product.name ?? "",
          weight: product.weight ?? null,
          image: product.image ?? null,
          quantity: line.quantity,
          unitPrice: price,
          lineTotal: linePaise / 100,
        });
      });

      const total = (subtotal + Math.round(DELIVERY_COST * 100)) / 100;

      const order = {
        orderId: orderRef.collection("_").doc().id,
        placedAt: new Date().toISOString(),
        status: "placed",
        items: pricedLines,
        subtotal: subtotal / 100,
        deliveryCost: DELIVERY_COST,
        total,
      };

      // Append to the user's order list, preserving prior orders as whole
      // orders rather than flattening them into loose items.
      const existing = orderSnap.exists ? orderSnap.data().orders ?? [] : [];
      tx.set(
        orderRef,
        { orders: [...existing, order] },
        { merge: true }
      );

      // Decrement stock and bump the sold counter under the same transaction.
      productSnaps.forEach((snap, index) => {
        if (!snap.exists) return;
        const line = lines[index];
        const update = { ordered: FieldValue.increment(line.quantity) };
        if (Number.isFinite(Number(snap.data().quantity))) {
          update.quantity = FieldValue.increment(-line.quantity);
        }
        tx.set(productRefs[index], update, { merge: true });
      });

      tx.set(cartRef, { cart: [] }, { merge: true });

      return { orderId: order.orderId, total: order.total, items: pricedLines.length };
    });
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error("placeOrder failed", { uid, error });
    throw new HttpsError("internal", "Could not place the order.");
  }
});

/**
 * Validates and de-duplicates the client's cart payload.
 * Only ids and quantities survive; anything else the client sends is dropped.
 */
function normaliseLines(items) {
  if (!Array.isArray(items)) return [];

  const byId = new Map();

  for (const item of items) {
    const id = typeof item?.id === "string" ? item.id.trim() : "";
    if (!id) continue;

    const quantity = Math.floor(Number(item?.quantity));
    if (!Number.isFinite(quantity) || quantity < 1) continue;

    const capped = Math.min(quantity, MAX_QUANTITY_PER_LINE);
    byId.set(id, Math.min((byId.get(id) ?? 0) + capped, MAX_QUANTITY_PER_LINE));
  }

  return Array.from(byId, ([id, quantity]) => ({ id, quantity }));
}
