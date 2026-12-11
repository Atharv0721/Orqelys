import { useEffect } from "react";
import MessageList from "./MessageList";
import ChatInput from "./ChatInput";
import { useDispatch, useSelector } from "react-redux";
import getMessages from "../features/getMessages";
import { setArtifacts, setMessages } from "../redux/messageSlice";

function ChatArea({ onNavigateView }) {
  const { selectedConversation } = useSelector((state) => state.conversation);
  const dispatch = useDispatch();

  useEffect(() => {
    const getMesg = async () => {
      if (selectedConversation) {
        if (selectedConversation.title == "New Chat") return;
        const data = await getMessages(selectedConversation?._id);
        dispatch(setMessages(data));
        const latestArtifactMessage = [...data]
          .reverse()
          .find((msg) => msg.artifacts && msg.artifacts.length > 0);
        dispatch(setArtifacts(latestArtifactMessage?.artifacts || []));
      }
    };

    getMesg();
  }, [selectedConversation, dispatch]);

  return (
    <main className="flex-1 flex flex-col min-w-0 min-h-0">
      <MessageList onNavigateView={onNavigateView} />
      <ChatInput />
    </main>
  );
}

export default ChatArea;
