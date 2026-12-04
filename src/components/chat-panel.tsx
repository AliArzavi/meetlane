"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ArrowDown, Bookmark, Check, Copy, LoaderCircle, MessageSquareText, Send, ShieldCheck, Smile } from "lucide-react";
import type { ChatMessage } from "@/lib/backend";
import { cn } from "@/lib/utils";
import { Avatar } from "./meeting-ui";

const QUICK_EMOJIS = ["👍", "😂", "❤️", "🎉", "👏", "🙏", "😮", "🔥", "✅", "👀"];
const GROUP_GAP = 5 * 60_000;
const URL_PATTERN = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;

function dayLabel(date: Date) {
  const today = new Date();
  const yesterday = new Date(today.getTime() - 86_400_000);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(date, today)) return "Today";
  if (same(date, yesterday)) return "Yesterday";
  return date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

/** Turns links into safe, clickable anchors; everything else stays plain text. */
function linkify(text: string): ReactNode[] {
  return text.split(URL_PATTERN).map((part, index) => index % 2 === 1
    ? <a key={index} href={part} target="_blank" rel="noopener noreferrer nofollow">{part}</a>
    : <Fragment key={index}>{part}</Fragment>);
}

function time(date: string) {
  return new Date(date).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

interface ChatPanelBodyProps {
  messages: ChatMessage[];
  isMine: (message: ChatMessage) => boolean;
  isSaved: (message: ChatMessage) => boolean;
  onToggleSaved: (message: ChatMessage) => void;
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  disabled: boolean;
  preview: boolean;
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function ChatPanelBody({ messages, isMine, isSaved, onToggleSaved, draft, onDraftChange, onSend, sending, disabled, preview, textareaRef }: ChatPanelBodyProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottomRef = useRef(true);
  const seenCountRef = useRef(messages.length);
  const [unseen, setUnseen] = useState(0);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  const scrollToBottom = useCallback((smooth: boolean) => {
    const box = scrollRef.current;
    if (!box) return;
    box.scrollTo({ top: box.scrollHeight, behavior: smooth ? "smooth" : "auto" });
    atBottomRef.current = true;
    seenCountRef.current = messages.length;
    setUnseen(0);
  }, [messages.length]);

  // Open at the newest message.
  useLayoutEffect(() => { scrollToBottom(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // New messages: follow along only if you were already at the bottom (or you sent it).
  useEffect(() => {
    const added = messages.length - seenCountRef.current;
    if (added <= 0) { seenCountRef.current = messages.length; return; }
    const latest = messages[messages.length - 1];
    if (atBottomRef.current || (latest && isMine(latest))) scrollToBottom(true);
    else setUnseen(added);
  }, [messages, isMine, scrollToBottom]);

  // Grow the message box with its text, up to about five lines.
  useLayoutEffect(() => {
    const box = textareaRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${Math.min(box.scrollHeight, 132)}px`;
  }, [draft, textareaRef]);

  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(null), 1600); return () => clearTimeout(timer); }, [copied]);

  const onScroll = () => {
    const box = scrollRef.current;
    if (!box) return;
    atBottomRef.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    if (atBottomRef.current) { seenCountRef.current = messages.length; setUnseen(0); }
  };

  const submit = (event?: FormEvent) => { event?.preventDefault(); setEmojiOpen(false); onSend(); };
  const addEmoji = (emoji: string) => {
    const box = textareaRef.current;
    const start = box?.selectionStart ?? draft.length;
    const end = box?.selectionEnd ?? draft.length;
    onDraftChange(draft.slice(0, start) + emoji + draft.slice(end));
    requestAnimationFrame(() => { box?.focus(); box?.setSelectionRange(start + emoji.length, start + emoji.length); });
  };

  return <>
    <div className="chat-scroll" ref={scrollRef} onScroll={onScroll} role="log" aria-label="Messages" aria-live="polite">
      <p className="chat-notice"><ShieldCheck size={14} />{preview ? "Messages stay in this browser’s local preview." : "Messages are saved with this meeting and visible to everyone in it."}</p>
      {messages.map((message, index) => {
        const previous = messages[index - 1];
        const date = new Date(message.createdAt);
        const newDay = !previous || new Date(previous.createdAt).toDateString() !== date.toDateString();
        const grouped = !newDay && previous && previous.userId === message.userId && date.getTime() - new Date(previous.createdAt).getTime() < GROUP_GAP;
        const mine = isMine(message);
        const saved = isSaved(message);
        return <Fragment key={message.id}>
          {newDay && <div className="chat-day"><span>{dayLabel(date)}</span></div>}
          <article className={cn("chat-row", mine && "is-mine", grouped && "is-grouped")}>
            {!mine && <span className="chat-avatar">{!grouped && <Avatar name={message.author} size={30} />}</span>}
            <div className="chat-stack">
              {!grouped && <div className="chat-meta">{!mine && <strong>{message.author}</strong>}<time dateTime={message.createdAt}>{time(message.createdAt)}</time></div>}
              <div className="chat-bubble-line">
                <p className="chat-bubble" dir="auto">{linkify(message.body)}</p>
                <span className="chat-tools">
                  <button aria-label="Copy message" onClick={() => void navigator.clipboard.writeText(message.body).then(() => setCopied(message.id)).catch(() => {})}>{copied === message.id ? <Check size={14} /> : <Copy size={14} />}</button>
                  <button className={cn(saved && "is-saved")} aria-label={saved ? "Unsave message" : "Save message"} onClick={() => onToggleSaved(message)}><Bookmark size={14} fill={saved ? "currentColor" : "none"} /></button>
                </span>
              </div>
            </div>
          </article>
        </Fragment>;
      })}
      {!messages.length && <div className="chat-empty"><span className="chat-empty-art"><MessageSquareText size={28} /><i /><i /></span><p>No messages yet</p><small>Start the conversation. Everyone in the meeting will see it.</small></div>}
    </div>
    {unseen > 0 && <button className="chat-jump" onClick={() => scrollToBottom(true)}><ArrowDown size={16} />{unseen === 1 ? "1 new message" : `${unseen} new messages`}</button>}
    <form className="chat-composer-wrap" onSubmit={submit}>
      {emojiOpen && <div className="chat-emoji" role="toolbar" aria-label="Insert emoji">{QUICK_EMOJIS.map((emoji) => <button type="button" key={emoji} aria-label={`Insert ${emoji}`} onClick={() => addEmoji(emoji)}>{emoji}</button>)}</div>}
      <div className={cn("chat-composer", draft.trim() && "has-text")}>
        <button type="button" className={cn("chat-emoji-toggle", emojiOpen && "is-open")} aria-label="Emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((open) => !open)} disabled={disabled}><Smile size={20} /></button>
        <textarea ref={textareaRef} value={draft} dir="auto" onChange={(event) => onDraftChange(event.target.value)} placeholder="Send a message" maxLength={2000} aria-label="Message" rows={1} disabled={disabled}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); submit(); } if (event.key === "Escape") setEmojiOpen(false); }} />
        <button className="send-button" type="submit" disabled={disabled || !draft.trim() || sending} aria-label="Send message">{sending ? <LoaderCircle size={18} className="spin" /> : <Send size={18} />}</button>
      </div>
      <span className="composer-hint">{draft.length > 1800 ? `${draft.length}/2000` : "Enter to send · Shift+Enter for a new line"}</span>
    </form>
  </>;
}
