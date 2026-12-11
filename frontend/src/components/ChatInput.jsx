import {
  ArrowUp,
  Code2,
  FileText,
  Globe,
  ImageIcon,
  MessageSquare,
  Mic,
  MicOff,
  Paperclip,
  Presentation,
  Workflow,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import getCurrentUser from "../features/getCurrentUser";
import { setUserdata } from "../redux/userSlice";
import { useEffect, useRef, useState } from "react";
import sendMessage from "../features/sendMessage";
import { useDispatch, useSelector } from "react-redux";
import {
  addMessage,
  setArtifacts,
  setDraftPrompt,
  setIsLoading,
  setMessages,
} from "../redux/messageSlice";
import { createConversation } from "../features/createConversation";
import {
  addConversation,
  setConvTitle,
  setSelectedConversation,
} from "../redux/conversationSlice";
import { updateConversation } from "../features/updateConversation";

function ChatInput() {
  const [selectedAgent, setSelectedAgent] = useState("Auto");
  const { selectedConversation } = useSelector((state) => state.conversation);
  const { isLoading, draftPrompt } = useSelector((state) => state.message);
  const value = draftPrompt || "";
  const setValue = (next) => dispatch(setDraftPrompt(next));
  const [selectedFile, setSelectedFile] = useState(null);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);
  const fileRef = useRef(null);
  const dispatch = useDispatch();

  useEffect(() => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = true;

    recognition.onresult = (event) => {
      let transcript = "";
      for (
        let index = event.resultIndex;
        index < event.results.length;
        index++
      ) {
        transcript += event.results[index][0].transcript;
      }
      dispatch(setDraftPrompt(transcript));
    };

    recognition.onend = () => {
      setListening(false);
    };

    recognitionRef.current = recognition;
  }, [dispatch]);

  const toggleMic = () => {
    if (!recognitionRef.current) {
      alert("Speech recognition is not supported in this browser.");
      return;
    }
    if (listening) {
      recognitionRef.current.stop();
      setListening(false);
    } else {
      recognitionRef.current.start();
      setListening(true);
    }
  };

  const submissionPending = useRef(false);
  const handleSendMessage = async () => {
    if ((!value.trim() && !selectedFile) || isLoading || submissionPending.current) return;
    submissionPending.current = true;
    dispatch(setIsLoading(true));
    try {
    let conversation = selectedConversation;
    if (!conversation) {
      dispatch(setMessages([]));
      const conv = await createConversation();
      dispatch(setSelectedConversation(conv));
      dispatch(addConversation(conv));
      conversation = conv;
    }

    if (conversation.title == "New Chat") {
      await updateConversation({
        id: conversation?._id,
        title: value.trim() || selectedFile?.name || "New Chat",
      });
      dispatch(
        setConvTitle({
          conversationId: conversation?._id,
          title: (value || selectedFile?.name || "New Chat").slice(0, 40),
        })
      );
    }

    const formData = new FormData();
    formData.append("prompt", value.trim());
    formData.append("conversationId", conversation?._id);
    formData.append("agent", selectedAgent.toLowerCase());
    if (selectedFile) {
      formData.append("file", selectedFile);
    }

    dispatch(addMessage({ role: "user", content: value.trim() }));
    const data = await sendMessage(formData);
    const currentUser = await getCurrentUser();
    if (currentUser) dispatch(setUserdata(currentUser));
    if (!data?.transportFailed) {
      setValue("");
      setSelectedFile(null);
    }
    dispatch(setArtifacts(data?.artifacts || []));
    dispatch(
      addMessage({
        role: "assistant",
        content: data?.answer || "Unable to complete the request.",
        images: data?.images,
        toolExecutions: data?.toolExecutions,
        workflowRun: data?.workflowRun,
      })
    );
    } catch {
      dispatch(addMessage({ role: "assistant", content: "The request could not be confirmed. Your draft is still available." }));
    } finally {
      submissionPending.current = false;
      dispatch(setIsLoading(false));
    }
  };

  const agents = [
    { id: "auto", icon: Zap, label: "Auto" },
    { id: "chat", icon: MessageSquare, label: "Chat" },
    { id: "coding", icon: Code2, label: "Coding" },
    { id: "pdf", icon: FileText, label: "PDF" },
    { id: "ppt", icon: Presentation, label: "PPT" },
    { id: "vision", icon: ImageIcon, label: "Vision" },
    { id: "search", icon: Globe, label: "Search" },
    { id: "tools", icon: Wrench, label: "Tools" },
    { id: "workflow", icon: Workflow, label: "Workflow" },
  ];

  return (
    <div className="w-full shrink-0 px-3 md:px-6 pb-2 lg:pb-4 pt-2 bg-transparent">
      <div className="max-w-4xl mx-auto flex flex-col gap-1.5 lg:gap-2.5 bg-[var(--orq-composer)] border border-[var(--orq-border)] rounded-2xl px-3 py-2 lg:px-4 lg:py-3 shadow-[var(--orq-card-shadow)] backdrop-blur-md">
        <div className="flex gap-1.5 overflow-x-auto overscroll-x-contain pb-0.5 lg:pb-0 lg:flex-wrap lg:overflow-visible">
          {agents.map((agent) => {
            const isActive = selectedAgent === agent.label;
            const Icon = agent.icon;
            return (
              <button
                type="button"
                key={agent.id}
                onClick={() => setSelectedAgent(agent.label)}
                className={`flex-shrink-0 cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all duration-150 ${
                  isActive
                    ? "orq-gradient-btn border-transparent"
                    : "bg-[var(--orq-surface-muted)] text-[var(--orq-text-secondary)] border-[var(--orq-border-subtle)] hover:bg-[var(--orq-surface-hover)]"
                }`}
              >
                <Icon
                  size={13}
                  className={isActive ? "text-white" : "text-[var(--orq-text-muted)]"}
                />
                {agent.label}
              </button>
            );
          })}
        </div>

        {selectedFile && (
          <div className="my-1">
            <div className="inline-flex max-w-full items-center gap-2.5 rounded-xl border border-[var(--orq-border)] bg-[var(--orq-surface-muted)] px-3 py-2">
              {selectedFile?.type === "application/pdf" ? (
                <FileText size={16} className="shrink-0 text-red-400" />
              ) : (
                selectedFile.type.startsWith("image/") && (
                  <img
                    src={URL.createObjectURL(selectedFile)}
                    alt="Attachment preview"
                    className="h-9 w-9 shrink-0 rounded-lg object-cover"
                  />
                )
              )}

              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[var(--orq-text)]">
                  {selectedFile?.name}
                </p>
                <p className="text-[10px] text-[var(--orq-text-muted)]">
                  {Math.ceil(selectedFile.size / 1024)} KB
                </p>
              </div>
              <button
                type="button"
                aria-label="Remove attachment"
                className="ml-1 shrink-0 text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] bg-transparent border-none cursor-pointer"
                onClick={() => {
                  setSelectedFile(null);
                  if (fileRef.current) fileRef.current.value = "";
                }}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        <textarea
          placeholder="What would you like to accomplish?"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleSendMessage();
            }
          }}
          value={value}
          className="orq-composer-textarea w-full bg-transparent outline-none resize-none text-[14px] text-[var(--orq-text)] placeholder:text-[var(--orq-text-muted)] leading-relaxed orq-scrollbar-none disabled:opacity-50"
          rows={2}
        />

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <input
              type="file"
              accept=".pdf,image/*"
              hidden
              ref={fileRef}
              onChange={(e) => {
                const file = e.target.files[0];
                if (file) {
                  setSelectedFile(file);
                }
              }}
            />

            <button
              type="button"
              aria-label="Attach PDF or image"
              className="flex items-center justify-center w-10 h-10 lg:w-8 lg:h-8 rounded-lg text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] hover:bg-[var(--orq-surface-hover)] border border-transparent hover:border-[var(--orq-border-subtle)] transition-all duration-150 bg-transparent cursor-pointer"
              onClick={() => fileRef.current?.click()}
            >
              <Paperclip size={16} />
            </button>
            <button
              type="button"
              aria-label={listening ? "Stop voice input" : "Start voice input"}
              onClick={toggleMic}
              className={`flex items-center justify-center w-10 h-10 lg:w-8 lg:h-8 rounded-lg transition-all duration-150 cursor-pointer border-none ${
                listening
                  ? "bg-red-500 text-white"
                  : "bg-transparent text-[var(--orq-text-muted)] hover:text-[var(--orq-text)] hover:bg-[var(--orq-surface-hover)]"
              }`}
            >
              {listening ? <Mic size={16} /> : <MicOff size={16} />}
            </button>
          </div>

          <button
            type="button"
            aria-label="Send message"
            disabled={(!value.trim() && !selectedFile) || isLoading}
            onClick={handleSendMessage}
            className={`flex items-center justify-center w-10 h-10 lg:w-9 lg:h-9 rounded-full border-none transition-all duration-150 ${
              (value.trim() || selectedFile) && !isLoading
                ? "orq-gradient-btn cursor-pointer"
                : "bg-[var(--orq-surface-muted)] text-[var(--orq-text-muted)] cursor-not-allowed"
            }`}
          >
            <ArrowUp size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

export default ChatInput;
