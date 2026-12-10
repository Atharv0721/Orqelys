import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "../context/ThemeContext";

const OPTIONS = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "system", label: "System", icon: Monitor },
];

export function ThemeToggle({ variant = "cycle" }) {
  const { theme, resolvedTheme, setTheme } = useTheme();

  if (variant === "segmented") {
    return (
      <div
        role="group"
        aria-label="Theme preference"
        className="inline-flex items-center gap-1 p-1 rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)]"
      >
        {OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = theme === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setTheme(opt.id)}
              aria-pressed={active}
              title={`${opt.label} theme`}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all duration-150 cursor-pointer ${
                active
                  ? "bg-[var(--orq-bg-elevated)] text-[var(--orq-text)] shadow-sm border border-[var(--orq-border)]"
                  : "text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] border border-transparent"
              }`}
            >
              <Icon size={13} />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const nextTheme = resolvedTheme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(nextTheme)}
      aria-label={`Switch to ${nextTheme} theme`}
      title={`Theme: ${theme} (click to switch to ${nextTheme})`}
      className="flex items-center justify-center w-8 h-8 rounded-lg text-[var(--orq-text-secondary)] hover:text-[var(--orq-text)] hover:bg-[var(--orq-surface-hover)] border border-transparent hover:border-[var(--orq-border-subtle)] transition-colors duration-150 cursor-pointer"
    >
      {resolvedTheme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}
