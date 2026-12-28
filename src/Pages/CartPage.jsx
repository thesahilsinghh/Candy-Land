import { useNavigate } from "react-router-dom";
import { useContext, useEffect, useMemo, useState } from "react";
import Header from "../Components/Header/Header";
import { toast, ToastContainer } from "react-toastify";
import Signup from "../Components/Signup";
import CartSection from "../Components/sections/CartSection";
import { globalContext } from "../utils/context";
import { useFirebase } from "../firebase/firebase";
import { getCookie } from "../utils/cookies";

export default function CartPage() {
  let {
    cartItems,
    updateCart,
    updateOrderHistory,
    products,
    userInfo,
    authReady,
    setLoad,
  } = useContext(globalContext);
  let firebase = useFirebase();
  const navigate = useNavigate();
  const [placing, setPlacing] = useState(false);

  const isItemInList = (list, item) => list.some((x) => x.id === item.id);

  const data = useMemo(
    () => products.filter((item) => isItemInList(cartItems, item)),
    [products, cartItems]
  );

  // Derived from the cart rather than held in state, so it stays correct when
  // quantities change. Previously this was seeded once via useState and went
  // stale as soon as the cart was edited.
  const subtotal = useMemo(
    () =>
      data.reduce((total, item) => {
        const line = cartItems.find((q) => q.id === item.id);
        return total + Number(item.price) * (line?.quantity ?? 0);
      }, 0),
    [data, cartItems]
  );

  const deliveryCost = 300;

  // The age gate is a UX guard only; account data is protected by auth.
  useEffect(() => {
    if (!getCookie("ageValidation")) {
      navigate("/");
    }
  }, [navigate]);

  async function checkoutCart() {
    if (placing) return;
    if (!userInfo) {
      toast.error("Please login first.");
      return;
    }
    if (cartItems.length === 0) {
      toast.error("Your cart is empty.");
      return;
    }

    setPlacing(true);
    setLoad(true);
    try {
      // Send ids and quantities only. The Cloud Function prices the order.
      await firebase.placeOrder(cartItems);
      const refreshed = await firebase.getUserWishlistOrdersAndCart();
      updateOrderHistory(refreshed.orders);
      updateCart(refreshed.cart);
      toast.success("Order placed successfully");
    } catch (err) {
      toast.error(err?.message || "Checking out cart failed, please try again!");
    } finally {
      setPlacing(false);
      setLoad(false);
    }
  }

  return (
    <>
      <section>
        <ToastContainer />
        <Signup />
        <Header prop={{ cartPage: true }} />
        {!authReady ? null : userInfo ? (
          <CartSection
            prop={{ data, subtotal, deliveryCost, checkoutCart, placing }}
          />
        ) : (
          <h1>Please Login First</h1>
        )}
      </section>
    </>
  );
}
