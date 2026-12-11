import {
  CalendarClock,
  Coins,
  LogOut,
  Menu,
  MessageSquare,
  PanelLeftIcon,
  PanelRight,
  Plug,
  Plus,
  Settings,
  User,
  Workflow,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { getConversations } from "../features/getConversations";
import { useDispatch, useSelector } from "react-redux";
import {
  setConversations,
  setSelectedConversation,
} from "../redux/conversationSlice";
import logOut from "../features/logOut";
import { setUserdata } from "../redux/userSlice";
import { OrqelysLogo, OrqelysWordmark } from "./OrqelysBrand";

const NAV_ITEMS = [
  { id: "chats", label: "Chats", icon: MessageSquare },
  { id: "automations", label: "Automations", icon: Workflow },
  { id: "connections", label: "Connections", icon: Plug },
  { id: "scheduled", label: "Scheduled", icon: CalendarClock },
  { id: "settings", label: "Settings", icon: Settings },
];

function SideBar({ activeView, onSelectView, onOpenBilling }) {
  const [collapsed, setCollapsed] = useState(false);
  const dispatch = useDispatch();
  const [imageError, setImageError] = useState(false);
  const { conversations, selectedConversation } = useSelector(
    (state) => state.conversation
  );
  const { userData } = useSelector((state) => state.user);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const getConv = async () => {
      if (!userData?._id) return;
      const data = await getConversations();
      dispatch(setConversations(data));
    };
    getConv();
  }, [userData?._id, dispatch]);

  const handleNewChat = () => {
    onSelectView?.("chats");
    dispatch(setSelectedConversation(null));
    setMobileOpen(false);
  };

  return (
    <>
      {collapsed && (
      <aside className="hidden lg:flex flex-col items-center w-[64px] h-full overflow-y-auto bg-[var(--orq-bg-elevated)] border-r border-[var(--orq-border-subtle)] py-4 gap-2 shrink-0">
        <button
          type="button"
          aria-label="Expand sidebar"
          className="flex items-center justify-center w-9 h-9 rounded-xl hover:bg-[var(--orq-surface-hover)] transition-colors duration-150 bg-transparent border-none cursor-pointer"
          onClick={() => setCollapsed(false)}
        >
          <OrqelysLogo size={26} />
        </button>

        <button
          type="button"
          aria-label="Expand navigation"
          className="flex items-center justify-center w-9 h-9 rounded-xl text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] hover:bg-[var(--orq-surface-hover)] transition-colors duration-150 bg-transparent border-none cursor-pointer"
          onClick={() => setCollapsed(false)}
        >
          <PanelRight size={17} />
        </button>

        <button
          type="button"
          aria-label="New chat"
          title="New chat"
          className="flex items-center justify-center w-9 h-9 rounded-xl orq-gradient-btn border-none cursor-pointer"
          onClick={handleNewChat}
        >
          <Plus size={17} />
        </button>

        <div className="w-full px-2.5 pt-2 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                type="button"
                key={item.id}
                title={item.label}
                aria-label={item.label}
                onClick={() => onSelectView?.(item.id)}
                className={`w-full flex items-center justify-center p-2 rounded-[10px] border cursor-pointer transition-colors ${
                  active
                    ? "bg-violet-500/15 border-violet-500/30 text-violet-400"
                    : "bg-transparent border-transparent text-[var(--orq-text-muted)] hover:bg-[var(--orq-surface-hover)]"
                }`}
              >
                <Icon size={16} />
              </button>
            );
          })}
        </div>

        <div className="flex-1" />

        <button
          type="button"
          aria-label="Open billing"
          onClick={onOpenBilling}
          className="flex items-center justify-center w-9 h-9 rounded-xl text-amber-500 hover:bg-[var(--orq-surface-hover)] cursor-pointer border-none bg-transparent"
        >
          <Coins size={16} />
        </button>

        <div className="relative shrink-0">
          {userData?.avatar && !imageError ? (
            <img
              className="w-9 h-9 rounded-[10px] object-cover border-2 border-violet-500/30"
              src={userData?.avatar}
              alt={userData?.name || "User"}
              onError={() => setImageError(true)}
            />
          ) : (
            <div className="w-9 h-9 rounded-[10px] bg-[var(--orq-surface-muted)] flex items-center justify-center">
              <User size={15} className="text-[var(--orq-text-muted)]" />
            </div>
          )}
        </div>
      </aside>
      )}
      <button
        type="button"
        aria-label="Open navigation menu"
        className="orq-mobile-menu lg:hidden fixed z-40 flex items-center justify-center w-8 h-8 rounded-lg bg-[var(--orq-surface)] border border-[var(--orq-border-subtle)] text-[var(--orq-text-secondary)] hover:text-[var(--orq-text)] transition-colors duration-150 cursor-pointer"
        onClick={() => setMobileOpen(true)}
      >
        <Menu size={15} />
      </button>

      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="lg:hidden fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
        />
      )}

      <aside
        className={`orq-viewport-layer orq-sidebar-panel fixed lg:static left-0 z-50 w-[268px] max-w-full lg:h-full shrink-0 bg-[var(--orq-bg-elevated)] border-r border-[var(--orq-border-subtle)] transition-transform duration-200 ${
          mobileOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        } ${collapsed ? "lg:hidden" : ""}`}
      >
        <div className="flex flex-col h-full">
          <div className="flex shrink-0 items-center gap-2 px-4 py-3.5 border-b border-[var(--orq-border-subtle)]">
            <div className="flex-1 min-w-0">
              <OrqelysWordmark size={28} />
            </div>

            <span className="text-[10px] font-semibold uppercase text-violet-500 dark:text-violet-300 bg-violet-500/10 border border-violet-500/20 px-2 py-0.5 rounded-full tracking-wide shrink-0">
              {userData?.plan || "free"}
            </span>

            <button
              type="button"
              aria-label="Collapse sidebar"
              className="hidden lg:flex items-center justify-center w-7 h-7 rounded-lg text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] hover:bg-[var(--orq-surface-hover)] transition-colors duration-150 bg-transparent border-none cursor-pointer"
              onClick={() => setCollapsed(true)}
            >
              <PanelLeftIcon size={15} />
            </button>

            <button
              type="button"
              aria-label="Close navigation menu"
              onClick={() => setMobileOpen(false)}
              className="lg:hidden flex items-center justify-center w-7 h-7 rounded-lg text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] hover:bg-[var(--orq-surface-hover)] transition-colors duration-150 bg-transparent border-none cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain lg:overflow-visible">
          <div className="px-3.5 pt-3.5 pb-2">
            <button
              type="button"
              className="w-full flex items-center justify-center gap-2 text-sm font-medium orq-gradient-btn rounded-xl py-[9px] border-none cursor-pointer transition-all duration-150"
              onClick={handleNewChat}
            >
              <Plus size={15} />
              New chat
            </button>
          </div>

          <nav aria-label="Primary navigation" className="px-2.5 space-y-0.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => {
                    onSelectView?.(item.id);
                    setMobileOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-[13px] font-medium border cursor-pointer transition-colors ${
                    active
                      ? "bg-violet-500/12 border-violet-500/25 text-[var(--orq-text)]"
                      : "bg-transparent border-transparent text-[var(--orq-text-secondary)] hover:bg-[var(--orq-surface-hover)] hover:text-[var(--orq-text)]"
                  }`}
                >
                  <Icon
                    size={15}
                    className={
                      active
                        ? "text-violet-500 dark:text-violet-300"
                        : "text-[var(--orq-text-muted)]"
                    }
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="px-4 pt-4 pb-1.5 text-[10.5px] font-semibold uppercase tracking-widest text-[var(--orq-text-muted)]">
            {conversations.length === 0 ? "No Recent Chats" : "Recents"}
          </div>

          <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto px-2.5 pb-2 orq-scrollbar-none">
            {conversations?.map((conv, i) => {
              const isActive =
                activeView === "chats" &&
                selectedConversation?._id == conv?._id;
              return (
                <button
                  type="button"
                  key={conv?._id || i}
                  onClick={() => {
                    onSelectView?.("chats");
                    dispatch(setSelectedConversation(conv));
                    setMobileOpen(false);
                  }}
                  className={`w-full text-left flex items-center gap-2.5 cursor-pointer mb-0.5 px-3 py-2 rounded-[10px] border transition-colors duration-150 ${
                    isActive
                      ? "bg-violet-500/12 border-violet-500/25"
                      : "bg-transparent border-transparent hover:bg-[var(--orq-surface-hover)]"
                  }`}
                >
                  <MessageSquare
                    size={13}
                    className={
                      isActive
                        ? "text-violet-400 shrink-0"
                        : "text-[var(--orq-text-muted)] shrink-0"
                    }
                  />
                  <span
                    className={`text-[12.5px] font-medium truncate ${
                      isActive
                        ? "text-[var(--orq-text)]"
                        : "text-[var(--orq-text-secondary)]"
                    }`}
                  >
                    {conv?.title || "New Chat"}
                  </span>
                </button>
              );
            })}
          </div>

          </div>

          <div className="mx-2.5 h-px shrink-0 bg-[var(--orq-border-subtle)]" />
          <div className="shrink-0 px-3 py-3">
            {userData ? (
              <div className="flex items-center gap-2.5 rounded-xl px-2.5 py-2 hover:bg-[var(--orq-surface-hover)] transition-colors duration-150">
                <div className="relative shrink-0">
                  {userData?.avatar && !imageError ? (
                    <img
                      className="w-9 h-9 rounded-[10px] object-cover border-2 border-violet-500/30"
                      src={userData?.avatar}
                      alt={userData?.name || "User"}
                      onError={() => setImageError(true)}
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-[10px] bg-[var(--orq-surface-muted)] flex items-center justify-center">
                      <User size={15} className="text-[var(--orq-text-muted)]" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-[var(--orq-text)] truncate">
                    {userData?.name || "User"}
                  </p>
                  <p className="text-[11px] text-[var(--orq-text-muted)] mt-px capitalize">
                    {userData?.credits ?? 0} credits · {userData?.plan || "free"}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    aria-label="Open billing and credits"
                    onClick={onOpenBilling}
                    className="flex items-center justify-center w-7 h-7 rounded-[7px] border-none bg-transparent text-amber-500 cursor-pointer hover:bg-[var(--orq-surface-muted)] transition-all duration-150"
                  >
                    <Coins size={16} />
                  </button>
                  <button
                    type="button"
                    aria-label="Sign out"
                    className="flex items-center justify-center w-7 h-7 rounded-[7px] border-none bg-transparent text-[var(--orq-text-muted)] cursor-pointer hover:bg-[var(--orq-surface-muted)] hover:text-[var(--orq-text)] transition-all duration-150"
                    onClick={() => {
                      logOut();
                      dispatch(setUserdata(null));
                    }}
                  >
                    <LogOut size={16} />
                  </button>
                </div>
              </div>
            ) : (
              <div className="w-full flex items-center justify-center text-xs font-medium text-[var(--orq-text-muted)] py-2">
                Sign in required
              </div>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}

export default SideBar;
