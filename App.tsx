import React, { useState, useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Chat } from '@google/genai';
import { ChatBubble } from './components/ChatBubble';
import { ChatInput } from './components/ChatInput';
import { Sidebar } from './components/Sidebar';
import { SettingsModal } from './components/SettingsModal';
import { Logo } from './components/Logo';
import { createChatSession, sendMessageStream } from './services/geminiService';
import { ChatMessage, Role, ChatSession, ModelType, AppSettings } from './types';
import { DEFAULT_MODEL, INITIAL_SYSTEM_INSTRUCTION } from './constants';

const App: React.FC = () => {
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  
  const [settings, setSettings] = useState<AppSettings>({
    systemInstruction: INITIAL_SYSTEM_INSTRUCTION,
    temperature: 0.7
  });

  const chatInstanceRef = useRef<Chat | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!currentSessionId) {
      handleNewChat();
    }
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Re-initialize chat when settings change (for new messages context)
  // Note: Changing system instruction mid-chat usually requires a new session or reset, 
  // but for this MVP we will apply it to the next turn or new session. 
  // Ideally, system instruction is set at creation. 
  // We will re-create the chat instance preserving history when settings change.
  useEffect(() => {
    if (currentSessionId && messages.length > 0) {
        chatInstanceRef.current = createChatSession(DEFAULT_MODEL, settings, messages);
    }
  }, [settings]);

  const handleNewChat = () => {
    const newId = uuidv4();
    const newSession: ChatSession = {
      id: newId,
      title: 'New Chat',
      messages: [],
      updatedAt: Date.now(),
    };
    
    setSessions(prev => [newSession, ...prev]);
    setCurrentSessionId(newId);
    setMessages([]);
    
    chatInstanceRef.current = createChatSession(DEFAULT_MODEL, settings, []);
    setIsSidebarOpen(false);
  };

  const handleSelectSession = (id: string) => {
    const session = sessions.find(s => s.id === id);
    if (session) {
      setCurrentSessionId(id);
      setMessages(session.messages);
      // Re-hydrate the chat instance with history
      chatInstanceRef.current = createChatSession(DEFAULT_MODEL, settings, session.messages);
    }
    setIsSidebarOpen(false);
  };

  const updateSessionTitle = (sessionId: string, firstMessage: string) => {
    setSessions(prev => prev.map(s => {
      if (s.id === sessionId && s.title === 'New Chat') {
        return { ...s, title: firstMessage.slice(0, 30) + (firstMessage.length > 30 ? '...' : '') };
      }
      return s;
    }));
  };

  const handleSend = async (text: string) => {
    if (!currentSessionId) return;

    // Ensure chat instance exists
    if (!chatInstanceRef.current) {
        chatInstanceRef.current = createChatSession(DEFAULT_MODEL, settings, messages);
    }

    const userMessage: ChatMessage = {
      id: uuidv4(),
      role: Role.USER,
      content: text,
      timestamp: Date.now(),
    };

    const newMessages = [...messages, userMessage];
    setMessages(newMessages);
    updateSessionTitle(currentSessionId, text);
    setIsLoading(true);

    const assistantMessageId = uuidv4();
    const assistantMessage: ChatMessage = {
      id: assistantMessageId,
      role: Role.MODEL,
      content: '',
      timestamp: Date.now(),
      isStreaming: true,
    };
    
    setMessages(prev => [...prev, assistantMessage]);

    try {
      const stream = sendMessageStream(chatInstanceRef.current, text);
      let fullText = '';

      for await (const chunk of stream) {
        fullText += chunk;
        setMessages(prev => 
          prev.map(msg => 
            msg.id === assistantMessageId 
              ? { ...msg, content: fullText } 
              : msg
          )
        );
      }

      const completedAssistantMessage = { ...assistantMessage, content: fullText, isStreaming: false };

      setMessages(prev => 
        prev.map(msg => 
          msg.id === assistantMessageId 
            ? completedAssistantMessage
            : msg
        )
      );

      setSessions(prev => prev.map(s => {
        if (s.id === currentSessionId) {
          return {
            ...s,
            messages: [...newMessages, completedAssistantMessage],
            updatedAt: Date.now()
          };
        }
        return s;
      }));

    } catch (error) {
      console.error(error);
      setMessages(prev => 
        prev.map(msg => 
          msg.id === assistantMessageId 
            ? { ...msg, content: "Error generating response. Please try again.", isStreaming: false } 
            : msg
        )
      );
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="flex h-screen bg-gray-900 text-gray-100 font-sans overflow-hidden">
      <SettingsModal 
        isOpen={isSettingsOpen} 
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onSave={setSettings}
      />

      <Sidebar 
        isOpen={isSidebarOpen}
        toggleSidebar={() => setIsSidebarOpen(!isSidebarOpen)}
        sessions={sessions}
        currentSessionId={currentSessionId || ''}
        onSelectSession={handleSelectSession}
        onNewChat={handleNewChat}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <div className="flex-1 flex flex-col relative h-full">
        {/* Header (Mobile) */}
        <div className="md:hidden flex items-center justify-between p-4 border-b border-white/5 bg-[#1a1a23] z-10">
          <button onClick={() => setIsSidebarOpen(true)} className="text-gray-400 hover:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="12" x2="21" y2="12"></line><line x1="3" y1="6" x2="21" y2="6"></line><line x1="3" y1="18" x2="21" y2="18"></line></svg>
          </button>
          <span className="font-semibold text-gray-200">Neon AI</span>
          <button onClick={handleNewChat} className="text-gray-400 hover:text-white">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
          </button>
        </div>

        {/* Model Selector (Desktop) */}
        <div className="hidden md:flex items-center justify-center p-2 border-b border-white/5 bg-[#1a1a23] text-gray-300 text-sm font-medium z-10">
           <div className="px-3 py-1 rounded-full bg-gray-800/50 flex items-center gap-2 border border-white/5">
             <span className="text-cyan-400">Neon</span>
             <span>Flash 3.0</span>
           </div>
        </div>

        {/* Chat Area */}
        <div className="flex-1 overflow-y-auto pb-40 scroll-smooth bg-gray-900">
           {messages.length === 0 ? (
             <div className="h-full flex flex-col items-center justify-center text-gray-100 p-8 space-y-8 animate-in fade-in duration-700">
                <div className="relative">
                    <div className="absolute -inset-4 bg-cyan-500/20 rounded-full blur-xl animate-pulse-slow"></div>
                    <div className="w-24 h-24 flex items-center justify-center relative">
                         <Logo className="w-full h-full" />
                    </div>
                </div>
                <div className="text-center space-y-2">
                    <h2 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-cyan-400 to-blue-500">
                        How can I help you today?
                    </h2>
                    <p className="text-gray-400 max-w-md mx-auto">
                        Experience the power of real-time AI. Ask me anything about code, creative writing, or analysis.
                    </p>
                </div>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl w-full pt-4">
                     {["Explain quantum computing", "Write a python script", "Design a logo concept", "Analyze this data"].map((prompt) => (
                        <button 
                            key={prompt}
                            onClick={() => handleSend(prompt)}
                            className="p-4 rounded-xl bg-[#2d2d3a] border border-white/5 hover:bg-[#3d3d4d] hover:border-cyan-500/30 transition-all text-left text-sm text-gray-300 hover:text-white"
                        >
                            {prompt} &rarr;
                        </button>
                     ))}
                </div>
             </div>
           ) : (
             <div className="flex flex-col w-full h-full pt-4">
               {messages.map((msg) => (
                 <ChatBubble key={msg.id} message={msg} />
               ))}
               <div ref={bottomRef} className="h-2" />
             </div>
           )}
        </div>

        {/* Input Area */}
        <ChatInput onSend={handleSend} isLoading={isLoading} />
      </div>
    </div>
  );
};

export default App;