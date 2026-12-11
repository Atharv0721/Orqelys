import {
  CalendarClock,
  MessageSquare,
  Plug,
  Settings,
  Workflow,
} from "lucide-react";
import { useSelector } from "react-redux";
import { ThemeToggle } from "./ThemeToggle";
import { OrqelysLogo } from "./OrqelysBrand";
import NotificationBell from "./NotificationBell";

const VIEW_META = {
  automations: { label: "Automations", icon: Workflow },
  connections: { label: "Connected Applications", icon: Plug },
  scheduled: { label: "Scheduled & Reminders", icon: CalendarClock },
  settings: { label: "Settings", icon: Settings },
};

function Nav({ activeView = "chats" }) {
  const { selectedConversation } = useSelector((state) => state.conversation);
  const { messages } = useSelector((state) => state.message);
  const meta = VIEW_META[activeView];

  return (
    <header className="relative z-20 h-14 flex items-center justify-between gap-3 px-4 pl-14 lg:pl-5 border-b border-[var(--orq-border-subtle)] bg-[var(--orq-bg)]/80 backdrop-blur-md shrink-0">
      <div className="flex items-center gap-2.5 min-w-0">
        {activeView !== "chats" && meta ? (
          <>
            <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-violet-500/10 border border-violet-500/20 shrink-0">
              <meta.icon size={13} className="text-violet-400" />
            </div>
            <div className="text-[14px] font-semibold text-[var(--orq-text)] tracking-tight truncate">
              {meta.label}
            </div>
          </>
        ) : selectedConversation ? (
          <>
            <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-violet-500/10 border border-violet-500/20 shrink-0">
              <MessageSquare size={13} className="text-violet-400" />
            </div>
            <div className="text-[14px] font-semibold text-[var(--orq-text)] tracking-tight truncate">
              {selectedConversation?.title || "New Chat"}
            </div>
            <div className="text-[10px] font-medium text-[var(--orq-text-muted)] bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] px-2 py-0.5 rounded-full shrink-0">
              {messages?.length || 0} Messages
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2 lg:hidden">
            <OrqelysLogo size={22} />
            <span className="text-[15px] font-semibold tracking-tight lowercase text-[var(--orq-text)]">
              orqelys
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <NotificationBell />
        <ThemeToggle variant="cycle" />
      </div>
    </header>
  );
}

export default Nav;
