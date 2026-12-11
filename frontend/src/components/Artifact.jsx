import {
  Check,
  Code2,
  Copy,
  Eye,
  PanelRightClose,
  PanelRightOpen,
  X,
} from "lucide-react";
import { useState } from "react";
import { useSelector } from "react-redux";
import { AnimatePresence, easeInOut, motion } from "motion/react";
import Editor from "@monaco-editor/react";
import { useTheme } from "../context/ThemeContext";

function detectLanguage(fileName = "") {
  const name = fileName.toLowerCase();
  if (name.endsWith(".html")) return "html";
  if (name.endsWith(".css")) return "css";
  if (name.endsWith(".js") || name.endsWith(".jsx")) return "javascript";
  if (name.endsWith(".ts") || name.endsWith(".tsx")) return "typescript";
  if (name.endsWith(".json")) return "json";
  if (name.endsWith(".py")) return "python";
  if (name.endsWith(".java")) return "java";
  if (name.endsWith(".cpp")) return "cpp";
  if (name.endsWith(".c")) return "c";
  return "plaintext";
}

function PanelContent({
  onClose,
  collapsed,
  setCollapsed,
  artifact,
  file,
  activeFile,
  setActiveFile,
  tab,
  setTab,
  canPreview,
  previewDoc,
  copied,
  handleCopy,
  resolvedTheme,
}) {
  if (collapsed) {
    return (
      <div className="hidden lg:flex h-full border-l border-[var(--orq-border-subtle)] bg-[var(--orq-bg-elevated)] flex-col items-center py-4 gap-3 shrink-0">
        <button
          type="button"
          aria-label="Expand artifact panel"
          className="flex items-center justify-center w-7 h-7 rounded-lg text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] hover:bg-[var(--orq-surface-hover)] transition-colors duration-150 bg-transparent border-none cursor-pointer shrink-0"
          onClick={() => setCollapsed(false)}
        >
          <PanelRightOpen size={16} />
        </button>
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div
            className="text-[10px] font-medium text-[var(--orq-text-muted)] tracking-widest uppercase whitespace-nowrap"
            style={{ writingMode: "vertical-lr", transform: "rotate(180deg)" }}
          >
            {artifact?.title}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-[var(--orq-bg-elevated)]">
      <div className="h-14 px-4 border-b border-[var(--orq-border-subtle)] flex items-center gap-3 shrink-0">
        <button
          type="button"
          aria-label={onClose ? "Close artifact drawer" : "Collapse artifact panel"}
          className="flex items-center justify-center w-7 h-7 rounded-lg text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] hover:bg-[var(--orq-surface-hover)] transition-colors duration-150 bg-transparent border-none cursor-pointer shrink-0"
          onClick={onClose ?? (() => setCollapsed(true))}
        >
          {onClose ? <X size={15} /> : <PanelRightClose size={16} />}
        </button>

        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="flex items-center justify-center w-6 h-6 rounded-md bg-violet-500/10 border border-violet-500/20 shrink-0">
            <Code2 className="text-violet-500 dark:text-violet-400" size={12} />
          </div>
          <div className="text-[13px] font-medium text-[var(--orq-text)] truncate">
            {artifact?.title}
          </div>
        </div>

        <button
          type="button"
          aria-label="Copy current file"
          onClick={handleCopy}
          className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] hover:bg-[var(--orq-surface-hover)] rounded-lg transition-colors duration-150 bg-transparent border-none cursor-pointer shrink-0"
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
        </button>

        {canPreview && (
          <div className="flex items-center gap-1 bg-[var(--orq-surface-muted)] border border-[var(--orq-border-subtle)] p-1 rounded-lg">
            <button
              type="button"
              onClick={() => setTab("code")}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors duration-150 cursor-pointer border-none ${
                tab === "code"
                  ? "orq-gradient-btn"
                  : "bg-transparent text-[var(--orq-text-muted)] hover:text-[var(--orq-text)]"
              }`}
            >
              <Code2 size={11} /> Code
            </button>
            <button
              type="button"
              onClick={() => setTab("preview")}
              className={`flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md transition-colors duration-150 cursor-pointer border-none ${
                tab === "preview"
                  ? "orq-gradient-btn"
                  : "bg-transparent text-[var(--orq-text-muted)] hover:text-[var(--orq-text)]"
              }`}
            >
              <Eye size={11} /> Preview
            </button>
          </div>
        )}
      </div>

      {tab === "code" && (
        <div className="flex h-auto border-b border-[var(--orq-border-subtle)] overflow-x-auto orq-scrollbar-none shrink-0">
          {artifact?.files?.map((f, index) => (
            <button
              type="button"
              key={f?.name || index}
              onClick={() => setActiveFile(index)}
              className={`px-4 py-2.5 text-[11px] font-medium whitespace-nowrap transition-colors duration-150 border-r border-[var(--orq-border-subtle)] relative cursor-pointer bg-transparent border-t-0 border-l-0 border-b-0 ${
                activeFile === index
                  ? "text-violet-500 dark:text-violet-300"
                  : "text-[var(--orq-text-muted)] hover:text-[var(--orq-text)]"
              }`}
            >
              {f?.name}
              {activeFile === index && (
                <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-violet-500 rounded-t-full" />
              )}
            </button>
          ))}
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-hidden">
        {tab === "preview" && canPreview ? (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.35 }}
            className="w-full h-full"
          >
            <iframe
              title="preview"
              srcDoc={previewDoc}
              sandbox="allow-scripts"
              className="w-full h-full bg-white"
            />
          </motion.div>
        ) : (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.35 }}
            className="w-full h-full"
          >
            <Editor
              theme={resolvedTheme === "dark" ? "vs-dark" : "light"}
              language={detectLanguage(file?.name)}
              value={file?.content}
              options={{
                readOnly: true,
                minimap: { enabled: false },
                fontSize: 13,
                wordWrap: "on",
                automaticLayout: true,
                scrollBeyondLastLine: false,
                padding: { top: 16 },
                lineNumbers: "on",
                renderLineHighlight: "none",
              }}
            />
          </motion.div>
        )}
      </div>
    </div>
  );
}

function Artifact() {
  const [collapsed, setCollapsed] = useState(false);
  const { artifacts } = useSelector((state) => state.message);
  const [tab, setTab] = useState("code");
  const [activeFile, setActiveFile] = useState(0);
  const [copied, setCopied] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { resolvedTheme } = useTheme();

  if (!artifacts || artifacts.length === 0) return null;

  const artifact = artifacts[0];
  const file = artifact?.files?.[activeFile];
  const htmlFile = artifact?.files?.find((f) => f.name == "index.html");
  const cssFile = artifact?.files?.find((f) => f.name == "style.css");
  const jsFile = artifact?.files?.find((f) => f.name == "script.js");

  const canPreview = Boolean(htmlFile);

  const previewDoc = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>${cssFile?.content || ""}</style>
</head>
<body>
  ${htmlFile?.content || ""}
  <script>${jsFile?.content || ""}</script>
</body>
</html>`;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(file?.content || "");
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
    }, 2000);
  };

  const panelProps = {
    collapsed,
    setCollapsed,
    artifact,
    file,
    activeFile,
    setActiveFile,
    tab,
    setTab,
    canPreview,
    previewDoc,
    copied,
    handleCopy,
    resolvedTheme,
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="lg:hidden order-first self-end shrink-0 m-2 flex items-center gap-2 px-3.5 py-2 rounded-xl orq-gradient-btn text-[12px] font-medium border-none cursor-pointer"
      >
        <Code2 size={13} />
        View Code
      </button>

      <AnimatePresence>
        {mobileOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setMobileOpen(false)}
              className="lg:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
            />

            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ duration: 0.25, ease: "easeInOut" }}
              className="orq-viewport-layer orq-artifact-panel lg:hidden fixed right-0 z-50 w-[88vw] max-w-[420px] border-l border-[var(--orq-border-subtle)] overflow-hidden"
            >
              <PanelContent {...panelProps} onClose={() => setMobileOpen(false)} />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <motion.div
        initial={{ width: 400 }}
        animate={{ width: collapsed ? 48 : 400 }}
        transition={{ duration: 0.25, ease: easeInOut }}
        className="hidden lg:flex h-full border-l border-[var(--orq-border-subtle)] flex-col overflow-hidden shrink-0"
      >
        <PanelContent {...panelProps} />
      </motion.div>
    </>
  );
}

export default Artifact;
