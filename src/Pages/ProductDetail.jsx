import { useLocation, useNavigate } from "react-router-dom";
import { useContext, useEffect } from "react";
import Header from "../Components/Header/Header";
import { ToastContainer } from "react-toastify";
import Signup from "../Components/Signup";
import ProductTile from "../Components/PorductTile/ProductTile";
import { globalContext } from "../utils/context";
import { getCookie } from "../utils/cookies";

export default function ProductDetailsPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { item } = location.state || {};
  const { userInfo } = useContext(globalContext);

  // Navigate to verification if age validation fails
  useEffect(() => {
    if (!getCookie("ageValidation")) {
      navigate("/verify");
    }
  }, [navigate]);

  return (
    <section>
      <ToastContainer />
      <Signup />
      <Header prop={{}} />
      {userInfo ? (
        <>
          <ProductTile prop={{ item, isProduct: true, isProductPage: true }} />
        </>
      ) : (
        <h1>Please Login First</h1>
      )}
    </section>
  );
}
