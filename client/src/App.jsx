import { ChatPage } from "./features/chat/ChatPage.jsx";
import { SharedConversationPage } from "./features/chat/SharedConversationPage.jsx";

export default function App() {
  const match = window.location.pathname.match(/^\/share\/([^/]+)\/?$/);
  if (match) return <SharedConversationPage token={safeDecode(match[1])} />;
  return <ChatPage />;
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
