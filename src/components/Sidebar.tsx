import React, { useMemo, useState } from 'react';
import {
  Plus,
  MessageSquare,
  Wrench,
  Image,
  Code2,
  FileText,
  Settings,
  User,
  Search,
  Trash2,
  Download,
  LogIn,
  LogOut,
  X,
  Globe,
  Languages,
  Sparkles,
  ShieldCheck,
  Activity,
} from 'lucide-react';
import type { AuthUser, Conversation, SidebarSection } from '../types/vexora';
import { filterConversations } from '../utils/vexoraLogic';
import { VexoraMark } from './VexoraMark';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeSection: SidebarSection;
  onSelectSection: (section: SidebarSection) => void;
  conversations: Conversation[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewChat: () => void;
  onDeleteConversation: (id: string) => void;
  onExportConversation: (id: string) => void;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onSignOut: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  activeSection,
  onSelectSection,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewChat,
  onDeleteConversation,
  onExportConversation,
  user,
  onOpenAuth,
  onSignOut,
}) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredConversations = useMemo(
    () => filterConversations(conversations, searchQuery),
    [conversations, searchQuery]
  );

  const navItems: Array<{
    id: SidebarSection;
    label: string;
    icon: React.ReactNode;
    badge?: string;
  }> = [
    { id: 'live-web', label: 'Live Web Pulse', icon: <Activity className="h-4 w-4 text-emerald-500" /> },
    { id: 'translator', label: 'Translator & Captions', icon: <Languages className="h-4 w-4 text-cyan-500" /> },
    { id: 'gemini-lab', label: 'VEXORA Lab', icon: <Sparkles className="h-4 w-4 text-cyan-500" /> },
    { id: 'google-apps', label: 'Google Apps', icon: <Globe className="h-4 w-4 text-cyan-500" /> },
    { id: 'tools', label: 'AI Tools', icon: <Wrench className="h-4 w-4" /> },
    { id: 'image-gen', label: 'Image Generator', icon: <Image className="h-4 w-4" />, badge: 'Soon' },
    { id: 'code', label: 'Code Assistant', icon: <Code2 className="h-4 w-4" /> },
    { id: 'documents', label: 'Document Analysis', icon: <FileText className="h-4 w-4" /> },
    { id: 'security', label: 'Security & Legal', icon: <ShieldCheck className="h-4 w-4 text-emerald-500" /> },
    { id: 'settings', label: 'Settings', icon: <Settings className="h-4 w-4" /> },
    { id: 'profile', label: 'User Profile', icon: <User className="h-4 w-4" /> },
  ];

  const handleNavClick = (section: SidebarSection) => {
    onSelectSection(section);
    if (window.innerWidth < 1024) onClose();
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary Navigation"
        className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col border-r border-slate-200 dark:border-slate-800/80 bg-white/95 dark:bg-[#070C1A]/95 backdrop-blur-xl transition-transform duration-200 lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-4 border-b border-slate-200 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              if (window.innerWidth < 1024) onClose();
            }}
            className="flex items-center gap-2.5 text-left focus:outline-none"
          >
            <VexoraMark className="h-7 w-7 shrink-0" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
              VEXORA AI
            </span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              if (window.innerWidth < 1024) onClose();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 via-blue-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-cyan-500/15 hover:opacity-95 transition-opacity whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>New Chat</span>
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="px-3 space-y-1" aria-label="Workspace sections">
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-700 dark:text-cyan-300'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge && (
                  <span className="text-[11px] font-medium text-violet-600 dark:text-violet-400">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Chat History Section */}
        <div className="mt-4 flex flex-1 flex-col min-h-0 border-t border-slate-200 dark:border-slate-800/80 pt-3 px-3">
          <div className="flex items-center justify-between px-1 mb-2">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
              Chat History
            </span>
            <span className="text-xs tabular-nums text-slate-400">
              {conversations.length}
            </span>
          </div>

          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search chats..."
              aria-label="Search chat history"
              className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 pl-8 pr-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200 placeholder:text-slate-400 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          <div className="flex-1 overflow-y-auto space-y-1 pr-0.5 pb-3">
            {filteredConversations.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-slate-400">
                {searchQuery ? 'No matching chats' : 'No saved conversations yet'}
              </p>
            ) : (
              filteredConversations.map((conv) => {
                const isSelected = activeSection === 'chat' && activeConversationId === conv.id;
                return (
                  <div
                    key={conv.id}
                    className={`group flex items-center justify-between gap-1 rounded-xl px-2.5 py-2 text-xs transition-colors ${
                      isSelected
                        ? 'bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-white font-medium'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/70 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectConversation(conv.id);
                        if (window.innerWidth < 1024) onClose();
                      }}
                      className="flex flex-1 items-center gap-2 text-left min-w-0"
                    >
                      <MessageSquare className="h-3.5 w-3.5 shrink-0 text-cyan-500" />
                      <span className="truncate">{conv.title}</span>
                    </button>
                    <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100 shrink-0">
                      <button
                        type="button"
                        onClick={() => onExportConversation(conv.id)}
                        aria-label={`Export chat "${conv.title}"`}
                        title="Export chat"
                        className="rounded p-1 text-slate-400 hover:text-cyan-500 transition-colors"
                      >
                        <Download className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteConversation(conv.id)}
                        aria-label={`Delete chat "${conv.title}"`}
                        title="Delete chat"
                        className="rounded p-1 text-slate-400 hover:text-rose-500 transition-colors"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Bottom User Profile Bar */}
        <div className="border-t border-slate-200 dark:border-slate-800/80 p-3">
          {user ? (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleNavClick('profile')}
                className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-85 transition-opacity"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-cyan-500 to-violet-600 text-xs font-bold text-white">
                  {user.name.slice(0, 1).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                    {user.name}
                  </p>
                  <p className="truncate text-[11px] text-cyan-600 dark:text-cyan-400">
                    Titan &amp; Swift Unlocked
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Sign out"
                title="Sign out"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-500 dark:hover:bg-slate-800 transition-colors shrink-0"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                  Guest Session
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  VEXORA Core only
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAuth}
                className="flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 transition-opacity shrink-0 whitespace-nowrap"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
            </div>
          )}
        </div>
      </aside>
    </>
  );
};
