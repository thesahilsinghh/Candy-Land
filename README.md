# Candy Land

An e-commerce storefront built with React and Firebase: catalogue browsing with
brand/category filtering, cart and wishlist, reviews, order history, Google and
email/password auth, and an age gate.

Deployed on Firebase Hosting with Firestore for data and Cloud Functions for
order processing.

---

## Architecture

```
React (CRA)  ──auth──►  Firebase Auth
     │
     ├──reads──►  Firestore  ◄──enforced by──  firestore.rules
     │            (products, users-info, users-cart,
     │             users-wishlist, orders, reviews)
     │
     └──callable──►  Cloud Function: placeOrder
                      (prices the order, decrements stock, clears cart)
```

### Trust boundary

The browser is treated as untrusted. Two rules follow from that:

**Money is never computed on the client.** The cart UI shows a subtotal for
display, but checkout sends only product ids and quantities. `placeOrder` reads
prices from Firestore inside a transaction, recomputes the total in paise,
checks stock and publish state, decrements inventory and clears the cart
atomically. A tampered client cannot change what is charged or oversell stock.

**Identity comes from Firebase Auth, not from client state.** Every per-user
document (`users-info`, `users-cart`, `users-wishlist`, `orders`) is keyed by
the Auth UID, so `firestore.rules` can verify ownership with
`request.auth.uid == userId` rather than trusting an identifier the client
supplies.

Catalogue writes require an `admin` custom claim. Orders are readable by their
owner and writable by nobody — only the Cloud Function, via the Admin SDK,
which is not bound by the rules.

---

## Security rules

`firestore.rules` is covered by 22 emulator tests in `test/`:

```bash
npm run test:rules
```

The suite asserts both directions — that one user cannot read another's cart,
orders or profile; that clients cannot write orders, change prices, bump stock
counters, grant themselves an admin claim, rewrite their own email or overwrite
someone else's review; and that legitimate owner writes and admin catalogue
edits still succeed.

---

## Running locally

```bash
npm install
cp .env.example .env   # fill in your Firebase web config
npm start
```

The Firebase web config is not secret — it identifies the project and is visible
in any deployed bundle. Access control lives entirely in `firestore.rules`. It
is read from the environment so the app can be pointed at a staging project
without editing source.

### Functions

```bash
cd functions && npm install
npm run serve          # firestore + functions emulators
```

---

## Deploying

```bash
npm run build
firebase deploy --only firestore:rules,functions,hosting
```

Granting an admin the catalogue-write claim is a one-off server-side step:

```js
await admin.auth().setCustomUserClaims(uid, { admin: true });
```
