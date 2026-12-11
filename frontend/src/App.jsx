import { warmService } from "./features/warmService";
import { useEffect } from "react";
import Home from "./pages/Home";
import getCurrentUser from "./features/getCurrentUser";
import { useDispatch } from "react-redux";
import { setUserdata } from "./redux/userSlice";

function App() {
  const dispatch = useDispatch();

  useEffect(() => {
    const getUser = async () => {
      await warmService("session");
      const data = await getCurrentUser();
      dispatch(setUserdata(data));
    };
    getUser();
  }, [dispatch]);

  return <Home />;
}

export default App;
