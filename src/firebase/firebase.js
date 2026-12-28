import { initializeApp } from "firebase/app";
import {
  getAuth,
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";
import { createContext, useContext } from "react";
import { toast } from "react-toastify";
import {
  getFirestore,
  collection,
  query,
  getDoc,
  doc,
  getDocs,
  updateDoc,
  setDoc,
  serverTimestamp,
} from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";

// Firebase web config is not a secret — it identifies the project and is
// visible in any deployed bundle. Access is governed by firestore.rules.
// It is read from the environment so the project can be pointed at a
// separate staging instance without editing source.
const firebaseConfig = {
  apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
  authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID,
  storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.REACT_APP_FIREBASE_APP_ID,
};

const firebaseApp = initializeApp(firebaseConfig);
const firebaseAuth = getAuth(firebaseApp);
export const FirebaseContext = createContext();
export const useFirebase = () => useContext(FirebaseContext);
const googleProvider = new GoogleAuthProvider();
const firestore = getFirestore(firebaseApp);
const functions = getFunctions(firebaseApp);

/**
 * The signed-in user's UID, or null. Every per-user read and write is keyed
 * on this rather than on anything held in a cookie, so an edited cookie can
 * no longer select another account's data.
 */
const currentUid = () => firebaseAuth.currentUser?.uid ?? null;

const requireUid = () => {
  const uid = currentUid();
  if (!uid) throw new Error("Not signed in.");
  return uid;
};

export const FirebaseProvider = (props) => {
  // Lets the app subscribe to auth state instead of reading a cookie.
  const subscribeToAuth = (callback) =>
    onAuthStateChanged(firebaseAuth, callback);

  const getCurrentUser = () => firebaseAuth.currentUser;

  //signup-----------------------------------------------------------
  const signupUserWithEmailPassword = async (email, password) => {
    const credential = await createUserWithEmailAndPassword(
      firebaseAuth,
      email,
      password
    );
    return credential.user;
  };

  //signup google-----------------------------------------------------
  const signupUserWithGoogle = async () => {
    const result = await signInWithPopup(firebaseAuth, googleProvider);
    return result.user;
  };

  /**
   * Creates the profile document for the signed-in user if it does not exist,
   * and returns it. The document id is the Auth UID, so the security rules can
   * prove ownership. Cart, wishlist and order documents share that same id,
   * which removes the separate cartId/wishlistId/orderId indirection that
   * previously let a forged cookie point at another user's records.
   */
  const ensureUserProfile = async (name = "user", contact = "") => {
    const user = firebaseAuth.currentUser;
    if (!user) throw new Error("Not signed in.");

    const profileRef = doc(firestore, "users-info", user.uid);
    const snapshot = await getDoc(profileRef);

    if (snapshot.exists()) {
      return { id: user.uid, ...snapshot.data() };
    }

    const profile = {
      id: user.uid,
      mail: (user.email ?? "").toLowerCase(),
      name: user.displayName || name,
      contact,
      createdAt: serverTimestamp(),
    };

    await setDoc(profileRef, profile);
    await setDoc(doc(firestore, "users-cart", user.uid), { cart: [] });
    await setDoc(doc(firestore, "users-wishlist", user.uid), { wishlist: [] });

    return profile;
  };

  //login---------------------------------------------------------------
  const signinUserWithEmailPassword = async (email, password) => {
    const userCredential = await signInWithEmailAndPassword(
      firebaseAuth,
      email,
      password
    );
    return userCredential.user;
  };

  //logout---------------------------------------------------------------
  const logoutUser = async () => {
    try {
      await signOut(firebaseAuth);
      toast.success("Logged out successfully!");
    } catch (error) {
      toast.error("Failed to log out. Please try again.");
    }
  };

  //update user data-------------------------------------------------
  const updateUserData = async (key, value) => {
    try {
      const uid = requireUid();
      await updateDoc(doc(firestore, "users-info", uid), { [key]: value });
      toast.success("profile updated successfully!");
    } catch (err) {
      toast.error("Error occured! please retry later!");
    }
  };

  //get all products
  const getAllProducts = async () => {
    try {
      const productsRef = collection(firestore, "products");
      const querySnapshot = await getDocs(query(productsRef));
      return querySnapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch (err) {
      toast.error("Error occured! please retry later!");
      return [];
    }
  };

  //get cart, ORDER and wishlist--------------------------------------
  const getUserWishlistOrdersAndCart = async () => {
    try {
      const uid = requireUid();
      const [wishlistSnap, cartSnap, orderSnap] = await Promise.all([
        getDoc(doc(firestore, "users-wishlist", uid)),
        getDoc(doc(firestore, "users-cart", uid)),
        getDoc(doc(firestore, "orders", uid)),
      ]);

      return {
        wishlist: wishlistSnap.exists() ? wishlistSnap.data().wishlist ?? [] : [],
        cart: cartSnap.exists() ? cartSnap.data().cart ?? [] : [],
        orders: orderSnap.exists() ? orderSnap.data().orders ?? [] : [],
      };
    } catch (err) {
      toast.error("Error occured! please retry later!");
      return { wishlist: [], cart: [], orders: [] };
    }
  };

  //update wishlist---------------------------------------------
  const updateWishlist = async (newWishlist) => {
    try {
      const uid = requireUid();
      await setDoc(
        doc(firestore, "users-wishlist", uid),
        { wishlist: newWishlist },
        { merge: true }
      );
    } catch (err) {
      toast.error("Error occured! please retry later!");
    }
  };

  //UPDATE CART-------------------------------------------------
  const updateCart = async (newCart) => {
    try {
      const uid = requireUid();
      await setDoc(
        doc(firestore, "users-cart", uid),
        { cart: newCart },
        { merge: true }
      );
    } catch (err) {
      toast.error("Error occured! please retry later!");
    }
  };

  /**
   * Places an order. Only ids and quantities are sent; the Cloud Function
   * reads prices from Firestore and computes the total, so the amount charged
   * cannot be set by the browser.
   */
  const placeOrder = async (items) => {
    const callable = httpsCallable(functions, "placeOrder");
    const response = await callable({
      items: items.map(({ id, quantity }) => ({ id, quantity })),
    });
    return response.data;
  };

  //get user Orders---------------------------------------------
  const getUserOrders = async () => {
    const uid = requireUid();
    const orderSnapshot = await getDoc(doc(firestore, "orders", uid));
    return orderSnapshot.exists()
      ? { id: orderSnapshot.id, ...orderSnapshot.data() }
      : null;
  };

  //get all brands---------------------------------------------
  const getAllBrands = async () => {
    const querySnapshot = await getDocs(collection(firestore, "brands"));
    return querySnapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
  };

  //get all categories------------------------------------------
  const getAllCategories = async () => {
    const querySnapshot = await getDocs(collection(firestore, "categories"));
    return querySnapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
  };

  //add product review
  const addReview = async (productId, review) => {
    try {
      const uid = requireUid();
      const reviewDocRef = doc(firestore, "reviews", productId);
      const reviewDoc = await getDoc(reviewDocRef);

      if (reviewDoc.exists()) {
        await updateDoc(reviewDocRef, { [`reviews.${uid}`]: review });
      } else {
        await setDoc(reviewDocRef, { reviews: { [uid]: review } });
      }
    } catch (error) {
      toast.error("Could not save your review.");
    }
  };

  const getReviews = async (productId) => {
    try {
      const reviewDoc = await getDoc(doc(firestore, "reviews", productId));
      return reviewDoc.exists() ? reviewDoc.data().reviews ?? {} : {};
    } catch (err) {
      toast.error("Error occured! please retry later!");
      return {};
    }
  };

  // Catalogue writes (products, brands, categories) are admin-only and are
  // enforced by firestore.rules against a custom claim. They are no longer
  // exposed here: seeding is done with scripts/seed-catalogue.js using the
  // Admin SDK, so the browser bundle carries no catalogue-write path at all.

  return (
    <FirebaseContext.Provider
      value={{
        subscribeToAuth,
        getCurrentUser,
        signupUserWithEmailPassword,
        signupUserWithGoogle,
        signinUserWithEmailPassword,
        logoutUser,
        updateUserData,
        updateWishlist,
        updateCart,
        getUserWishlistOrdersAndCart,
        ensureUserProfile,
        getAllProducts,
        placeOrder,
        getUserOrders,
        getAllBrands,
        getAllCategories,
        addReview,
        getReviews,
      }}
    >
      {props.children}
    </FirebaseContext.Provider>
  );
};
