import { useEffect, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { Brain, Code2, Globe, Workflow } from "lucide-react";
import MessageBubble from "./MessageBubble";
import LoadingAnimation from "./LoadingAnimation";
import { OrqelysLogo } from "./OrqelysBrand";
import { setDraftPrompt } from "../redux/messageSlice";

const QUICK_CARDS = [
  {
    title: "Ask anything",
    subtitle: "Reason, explain, and synthesize ideas with persistent memory",
    prompt: "Explain how distributed caching with Redis works",
    icon: Brain,
    iconColor: "text-violet-400",
    action: "prompt",
  },
  {
    title: "Automate tasks",
    subtitle: "Run multi-agent workflows, schedules, and connected apps",
    prompt: "Research the latest AI agent frameworks and generate a PDF report",
    icon: Workflow,
    iconColor: "text-indigo-400",
    action: "automations",
  },
  {
    title: "Write code",
    subtitle: "Generate full-stack code, debug, or review architecture",
    prompt: "Build a sleek responsive analytics dashboard in HTML/CSS/JS",
    icon: Code2,
    iconColor: "text-blue-400",
    action: "prompt",
  },
  {
    title: "Research",
    subtitle: "Search the web or inspect GitHub repositories via MCP",
    prompt: "Inspect the GitHub repository octocat/Hello-World and summarize it",
    icon: Globe,
    iconColor: "text-cyan-400",
    action: "prompt",
  },
];

function MessageList({ onNavigateView }) {
  const { selectedConversation } = useSelector((state) => state.conversation);
  const { messages, isLoading } = useSelector((state) => state.message);
  const bottomRef = useRef(null);
  const dispatch = useDispatch();

  useEffect(() => {
    requestAnimationFrame(() => {
      bottomRef?.current?.scrollIntoView({
        behavior: "smooth",
        block: "end",
      });
    });
  }, [messages?.length, isLoading]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-4 md:px-6 py-4 lg:py-6 space-y-5 orq-scrollbar-none">
      {messages.length === 0 || !selectedConversation ? (
        <div className="min-h-full max-w-3xl mx-auto flex flex-col items-center justify-center gap-4 lg:gap-7 text-center px-2">
          <div className="flex flex-col items-center gap-3">
            <OrqelysLogo size={54} />
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight orq-gradient-text">
              Intelligence beyond conversation.
            </h1>
            <p className="text-[13px] font-medium tracking-wide text-[var(--orq-text-muted)]">
              Think. Connect. Execute.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 w-full max-w-2xl">
            {QUICK_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <button
                  key={card.title}
                  type="button"
                  onClick={() => {
                    if (card.action === "automations" && onNavigateView) {
                      onNavigateView("automations");
                    } else {
                      dispatch(setDraftPrompt(card.prompt));
                    }
                  }}
                  className="text-left orq-surface border rounded-2xl p-4 hover:border-violet-500/40 hover:bg-[var(--orq-surface-hover)] transition-all duration-150 cursor-pointer group"
                >
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <Icon size={18} className={card.iconColor} />
                    <span className="text-[14px] font-medium text-[var(--orq-text)]">
                      {card.title}
                    </span>
                  </div>
                  <p className="text-[12px] text-[var(--orq-text-muted)] leading-relaxed">
                    {card.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="max-w-4xl mx-auto space-y-5">
          {messages?.map((msg, i) => (
            <div key={msg._id || msg.id || i}>
              <MessageBubble
                role={msg?.role}
                content={msg?.content}
                images={msg.images || []}
                toolExecutions={msg.toolExecutions}
                workflowRun={msg.workflowRun}
              />
            </div>
          ))}

          {isLoading && <LoadingAnimation />}
          <div ref={bottomRef} />
        </div>
      )}
    </div>
  );
}

export default MessageList;
