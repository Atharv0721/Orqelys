import { Check, Copy, ExternalLink, Wrench, Workflow, X } from "lucide-react";
import { useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import {
  oneDark,
  oneLight,
} from "react-syntax-highlighter/dist/esm/styles/prism";
import { useTheme } from "../context/ThemeContext";

function MessageBubble({ role, content, images, toolExecutions, workflowRun }) {
  const isUser = role === "user";
  const [lightBox, setLightBox] = useState(null);
  const [copiedCode, setCopiedCode] = useState("");
  const { resolvedTheme } = useTheme();

  const copyCode = async (code) => {
    await navigator.clipboard.writeText(code);
    setCopiedCode(code);
    setTimeout(() => {
      setCopiedCode("");
    }, 2000);
  };

  return (
    <div className={`flex ${isUser ? "justify-end" : "justify-start"}`}>
      <div
        className={`w-fit min-w-0 max-w-full md:max-w-[78%] px-4 py-3 rounded-2xl break-words overflow-hidden leading-relaxed ${
          isUser
            ? "orq-gradient-btn text-white rounded-tr-sm"
            : "bg-[var(--orq-surface)] border border-[var(--orq-border-subtle)] text-[var(--orq-text)] rounded-tl-sm shadow-[var(--orq-card-shadow)]"
        }`}
      >
        {toolExecutions?.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mb-2.5">
            {toolExecutions.map((t, idx) => (
              <span
                key={`${t.name}-${idx}`}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-violet-500/15 text-violet-400 border border-violet-500/25"
              >
                <Wrench size={10} /> {t.name}
              </span>
            ))}
          </div>
        )}

        {workflowRun?.steps?.length > 0 && (
          <div className="mb-3 rounded-xl bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] p-2.5 text-[11px] space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-[var(--orq-text)]">
              <Workflow size={12} className="text-cyan-400" />
              <span>Workflow: {workflowRun.workflowType}</span>
              <span className="ml-auto text-[10px] text-[var(--orq-text-muted)]">
                {workflowRun.creditsCharged || 0} credits
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {workflowRun.steps.map((s) => (
                <span
                  key={s.id}
                  className="px-2 py-0.5 rounded-md bg-[var(--orq-bg-elevated)] border border-[var(--orq-border-subtle)] text-[10px] text-[var(--orq-text-secondary)]"
                >
                  {s.name}: {s.status}
                </span>
              ))}
            </div>
          </div>
        )}

        {images?.length > 0 && (
          <div className="flex flex-wrap gap-3 mt-1 mb-3">
            {images.map((img, i) => (
              <img
                key={i}
                src={img}
                alt={`Search result ${i + 1}`}
                onClick={() => setLightBox(img)}
                loading="lazy"
                onError={(e) => e.currentTarget.remove()}
                className="w-40 h-28 rounded-xl object-cover border border-[var(--orq-border)] cursor-zoom-in hover:opacity-90 transition"
              />
            ))}
          </div>
        )}

        <Markdown
          remarkPlugins={[remarkGfm]}
          components={{
            h1: ({ children }) => (
              <h1 className="text-xl font-bold mt-4 mb-2">{children}</h1>
            ),
            h2: ({ children }) => (
              <h2 className="text-lg font-semibold mt-3.5 mb-2">{children}</h2>
            ),
            h3: ({ children }) => (
              <h3 className="text-base font-semibold mt-3 mb-1.5">{children}</h3>
            ),
            p: ({ children }) => (
              <p className="mb-2.5 last:mb-0 whitespace-pre-wrap break-words">
                {children}
              </p>
            ),
            ul: ({ children }) => (
              <ul className="list-disc pl-5 space-y-1 my-2">{children}</ul>
            ),
            ol: ({ children }) => (
              <ol className="list-decimal pl-5 space-y-1 my-2">{children}</ol>
            ),
            table: ({ children }) => (
              <div className="overflow-x-auto my-3">
                <table className="min-w-full border border-[var(--orq-border)]">
                  {children}
                </table>
              </div>
            ),
            th: ({ children }) => (
              <th className="border border-[var(--orq-border)] bg-[var(--orq-surface-muted)] px-3 py-2 text-left text-xs font-semibold">
                {children}
              </th>
            ),
            td: ({ children }) => (
              <td className="border border-[var(--orq-border)] px-3 py-2 text-sm">
                {children}
              </td>
            ),
            a: ({ href, children }) => (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className={`${
                  isUser
                    ? "text-cyan-200 underline"
                    : "text-violet-500 dark:text-cyan-400 underline"
                } inline-flex items-center gap-1`}
              >
                {children}
                <ExternalLink size={13} />
              </a>
            ),
            code: ({ className, children }) => {
              const value = String(children).trim();

              if (!className) {
                return (
                  <code className="px-1.5 py-0.5 rounded bg-[var(--orq-surface-muted)] text-violet-600 dark:text-cyan-300 text-[0.88em]">
                    {value}
                  </code>
                );
              }

              const language = className.replace("language-", "");

              return (
                <div className="my-3 overflow-hidden rounded-xl border border-[var(--orq-border)] bg-[var(--orq-code-bg)]">
                  <div className="flex items-center justify-between bg-[var(--orq-code-header)] border-b border-[var(--orq-border-subtle)] px-4 py-2">
                    <span className="uppercase text-[11px] font-medium text-[var(--orq-text-muted)]">
                      {language}
                    </span>
                    <button
                      type="button"
                      className="flex items-center gap-1 text-xs text-[var(--orq-text-secondary)] hover:text-[var(--orq-text)] bg-transparent border-none cursor-pointer"
                      onClick={() => copyCode(value)}
                    >
                      {copiedCode === value ? (
                        <>
                          <Check size={13} />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy size={13} />
                          Copy
                        </>
                      )}
                    </button>
                  </div>

                  <SyntaxHighlighter
                    language={language}
                    style={resolvedTheme === "dark" ? oneDark : oneLight}
                    wrapLongLines
                    showLineNumbers
                    customStyle={{
                      margin: 0,
                      padding: "14px",
                      background: "transparent",
                      fontSize: "13px",
                    }}
                  >
                    {value}
                  </SyntaxHighlighter>
                </div>
              );
            },
            img: ({ src }) => {
              if (!src) return null;
              return (
                <img
                  src={src}
                  alt="Generated visual"
                  onClick={() => setLightBox(src)}
                  loading="lazy"
                  onError={(e) => e.currentTarget.remove()}
                  className="w-44 h-32 rounded-xl object-cover border border-[var(--orq-border)] cursor-zoom-in hover:opacity-90 transition my-2"
                />
              );
            },
          }}
        >
          {content}
        </Markdown>
      </div>

      {lightBox && (
        <div className="orq-viewport-layer orq-dialog-overlay fixed inset-x-0 z-50 bg-black/80 backdrop-blur-sm flex justify-center">
          <button
            type="button"
            aria-label="Close image preview"
            className="absolute top-[max(1.25rem,env(safe-area-inset-top))] right-[max(1.25rem,env(safe-area-inset-right))] text-white/80 hover:text-white bg-white/10 rounded-full p-2 cursor-pointer border-none"
            onClick={() => setLightBox(null)}
          >
            <X />
          </button>
          <img
            src={lightBox}
            alt="Full preview"
            className="m-auto max-w-full max-h-[85%] rounded-2xl border border-white/10 shadow-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
}

export default MessageBubble;
