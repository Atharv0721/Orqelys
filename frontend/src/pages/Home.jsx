import ServiceStatus from "../components/ServiceStatus";
import { warmupEnabled } from "../features/warmService";
import { useEffect, useState } from "react";
import { signInWithPopup } from "firebase/auth";
import { auth, googleProvider } from "../../utils/firebase";
import api from "../../utils/axios";
import { FcGoogle } from "react-icons/fc";
import { useDispatch, useSelector } from "react-redux";
import { setUserdata } from "../redux/userSlice";
import SideBar from "../components/SideBar";
import ChatArea from "../components/ChatArea";
import Artifact from "../components/Artifact";
import AutomationsDashboard from "../components/AutomationsDashboard";
import ConnectionsView from "../components/ConnectionsView";
import ScheduledView from "../components/ScheduledView";
import SettingsView from "../components/SettingsView";
import BillingDrawer from "../components/BillingDrawer";
import Nav from "../components/Nav";
import { OrqelysLogo } from "../components/OrqelysBrand";
import { ThemeToggle } from "../components/ThemeToggle";

const VALID_VIEWS = new Set([
  "chats",
  "automations",
  "connections",
  "scheduled",
  "settings",
]);

function getInitialView() {
  try {
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab && VALID_VIEWS.has(tab)) return tab;
  } catch {
    // ignore
  }
  return "chats";
}

function Home() {
  const { userData } = useSelector((state) => state.user);
  const dispatch = useDispatch();
  const [activeView, setActiveView] = useState(getInitialView);
  const [showBilling, setShowBilling] = useState(false);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const mobile = window.matchMedia("(max-width: 1023px), (pointer: coarse)");
    const styles = document.documentElement.style;
    const reset = () => {
      styles.removeProperty("--orq-viewport-height");
      styles.removeProperty("--orq-viewport-top");
    };
    let frame;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!mobile.matches || Math.abs(viewport.scale - 1) > 0.01) return reset();
        styles.setProperty("--orq-viewport-height", Math.floor(viewport.height) + "px");
        styles.setProperty("--orq-viewport-top", Math.max(0, Math.floor(viewport.offsetTop)) + "px");
      });
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      reset();
    };
  }, []);

  const handleLogin = async (token) => {
    try {
      const { data } = await api.post("/api/auth/login", { token });
      dispatch(setUserdata(data));
    } catch (error) {
      console.warn("Sign-in request failed", { status: error.response?.status });
    }
  };

  const googleLogin = async () => {
    const data = await signInWithPopup(auth, googleProvider);
    const token = await data.user.getIdToken();
    await handleLogin(token);
  };

  return (
    <div className="orq-app flex orq-ambient-bg text-[var(--orq-text)] overflow-hidden transition-colors duration-200">
      <SideBar
        activeView={activeView}
        onSelectView={setActiveView}
        onOpenBilling={() => setShowBilling(true)}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <Nav activeView={activeView} />
        {warmupEnabled && userData && <ServiceStatus key={showBilling ? "billing" : activeView} feature={showBilling ? "billing" : ["automations", "connections", "scheduled"].includes(activeView) ? "automation" : activeView === "chats" ? "chat" : "session"} />}

        {activeView === "chats" && (
          <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
            <ChatArea onNavigateView={setActiveView} />
            <Artifact />
          </div>
        )}
        {activeView === "automations" && (
          <AutomationsDashboard onOpenBilling={() => setShowBilling(true)} />
        )}
        {activeView === "connections" && <ConnectionsView />}
        {activeView === "scheduled" && <ScheduledView />}
        {activeView === "settings" && (
          <SettingsView onOpenBilling={() => setShowBilling(true)} />
        )}
      </div>

      <BillingDrawer open={showBilling} onClose={() => setShowBilling(false)} />

      {!userData && (
        <div className="orq-viewport-layer orq-dialog-overlay fixed inset-x-0 z-50 flex justify-center bg-black/60 backdrop-blur-md">
          <div className="orq-dialog-panel w-full max-w-[380px] orq-surface border rounded-2xl p-7 flex flex-col gap-6 relative">
            <div className="absolute top-4 right-4">
              <ThemeToggle />
            </div>
            <div className="flex flex-col items-center text-center gap-3 pt-1">
              {warmupEnabled && <ServiceStatus feature="session" />}
              <OrqelysLogo size={52} />
              <div className="flex flex-col gap-1">
                <h2 className="text-[20px] font-semibold text-[var(--orq-text)] tracking-tight">
                  Welcome to Orqelys
                </h2>
                <p className="text-[12px] font-medium orq-gradient-text tracking-wide">
                  Think. Connect. Execute.
                </p>
                <p className="text-[13px] text-[var(--orq-text-muted)] mt-1">
                  Sign in to access your AI agents, memory, MCP tools, and workflows.
                </p>
              </div>
            </div>

            <button
              type="button"
              className="w-full flex items-center justify-center gap-3 py-[11px] rounded-xl text-sm font-medium bg-[var(--orq-text)] text-[var(--orq-bg)] hover:opacity-90 transition-all duration-150 cursor-pointer border-none"
              onClick={googleLogin}
            >
              <FcGoogle size={18} />
              Continue with Google
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default Home;
