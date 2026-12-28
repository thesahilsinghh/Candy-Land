import "./assests/styles/App.css";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import HomePage from "./pages/HomePage";
import VerifyPage from "./pages/LandingPage";
import { useCallback, useEffect, useState } from "react";
import CartPage from "./pages/CartPage";
import WishlistPage from "./pages/WishlistPage";
import AllProductsPage from "./pages/AllProductsPage";
import AccountPage from "./pages/AccountPage";
import ProductDetailsPage from "./pages/ProductDetail";
import { globalContext } from "./utils/context";
import { useFirebase } from "./firebase/firebase";
import { toast } from "react-toastify";

function App() {
  let firebase = useFirebase();
  let [signupShow, setSignUpStatus] = useState(false);
  let [cartItems, updateCart] = useState([]);
  let [wishlistItems, updateWishlist] = useState([]);
  let [orderHistory, updateOrderHistory] = useState([]);
  let [isSignupPage, updateSignupContent] = useState(true);
  let [products, setProducts] = useState([]);
  let [brands, setBrands] = useState([]);
  let [categories, setCategories] = useState([]);
  let [load, setLoad] = useState(false);
  // userInfo is derived from Firebase Auth, not from a cookie, so it cannot
  // be forged by editing document.cookie in devtools.
  let [userInfo, setUserInfo] = useState(null);
  let [authReady, setAuthReady] = useState(false);

  // Catalogue is public and does not depend on who is signed in.
  useEffect(() => {
    async function loadCatalogue() {
      try {
        const [categories, brands, products] = await Promise.all([
          firebase.getAllCategories(),
          firebase.getAllBrands(),
          firebase.getAllProducts(),
        ]);
        setProducts(products);
        setBrands(brands);
        setCategories(categories);
      } catch (err) {
        toast.error("Error Found! please try again later");
      }
    }
    loadCatalogue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Per-user state follows the auth session.
  useEffect(() => {
    const unsubscribe = firebase.subscribeToAuth(async (user) => {
      if (!user) {
        setUserInfo(null);
        updateCart([]);
        updateWishlist([]);
        updateOrderHistory([]);
        setAuthReady(true);
        return;
      }

      try {
        setLoad(true);
        const profile = await firebase.ensureUserProfile();
        const userFindings = await firebase.getUserWishlistOrdersAndCart();
        setUserInfo(profile);
        updateOrderHistory(userFindings.orders);
        updateCart(userFindings.cart);
        updateWishlist(userFindings.wishlist);
      } catch (err) {
        toast.error("Error Found! please try again later");
      } finally {
        setLoad(false);
        setAuthReady(true);
      }
    });

    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  //curd operations for cart and wishlist
  const handleToggleItem = useCallback(
    async (listType, item, quantity = 1) => {
      const isItemInList = (list, candidate) =>
        list.some((x) => x.id === candidate.id);

      if (!firebase.getCurrentUser()) {
        setSignUpStatus(true);
        return;
      }

      if (listType === "cart") {
        const updatedCart = isItemInList(cartItems, item)
          ? cartItems.filter((c) => c.id !== item.id)
          : [...cartItems, { id: item.id, quantity, weight: item.weight }];
        updateCart(updatedCart);
        await firebase.updateCart(updatedCart);
      } else if (listType === "wishlist") {
        const updatedWishlist = isItemInList(wishlistItems, item)
          ? wishlistItems.filter((c) => c.id !== item.id)
          : [...wishlistItems, { id: item.id }];
        updateWishlist(updatedWishlist);
        await firebase.updateWishlist(updatedWishlist);
      }
    },
    [cartItems, wishlistItems, firebase]
  );

  let routes = createBrowserRouter([
    {
      path: "/",
      element: <HomePage />,
    },
    {
      path: "/verify",
      element: <VerifyPage />,
    },
    {
      path: "/about-product",
      element: <ProductDetailsPage />,
    },

    {
      path: "/products",
      element: <AllProductsPage />,
    },
    {
      path: "/cart",
      element: <CartPage />,
    },
    {
      path: "/wishlist",
      element: <WishlistPage />,
    },
    {
      path: "/account",
      element: <AccountPage />,
    },
  ]);

  return (
    <div className="App">
      <div className={load ? "active-spinner" : "hide"}>
        <img src="./spinnerr.gif" alt="" />
      </div>
      <globalContext.Provider
        value={{
          setLoad,
          userInfo,
          setUserInfo,
          authReady,
          signupShow,
          setSignUpStatus,
          products,
          setProducts,
          brands,
          setBrands,
          categories,
          setCategories,
          wishlistItems,
          updateWishlist,
          cartItems,
          updateCart,
          orderHistory,
          updateOrderHistory,
          isSignupPage,
          updateSignupContent,
          handleToggleItem,
        }}
      >
        <RouterProvider router={routes} />
      </globalContext.Provider>
    </div>
  );
}

export default App;
