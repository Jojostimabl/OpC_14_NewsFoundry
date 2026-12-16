"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Brand } from "@/components/brand";
import { ChatMarkdown } from "@/components/chat-markdown";
import { ReviewDialog, ReviewList } from "@/components/review-workspace";
import { ChatError, chatService, demoMode } from "@/lib/chats";
import type { Chat, ChatSummary, Review } from "@/lib/chats";
import type { User } from "@/lib/auth-api";

const suggestions = [
  "Quelles sont les dernières nouvelles en politique ?",
  "Génère une revue de presse sur la technologie",
  "Résume l’actualité économique de la semaine",
];

export function ChatWorkspace({ user, onLogout }: { user: User; onLogout: () => void }) {
  const service = useMemo(() => chatService(user.id), [user.id]);
  const [chats, setChats] = useState<ChatSummary[]>([]);
  const [active, setActive] = useState<Chat | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<"list" | "open" | "send" | "review" | "reviews" | null>("list");
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showReviews, setShowReviews] = useState(false);
  const [reviewDialogOpen, setReviewDialogOpen] = useState(false);
  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const alive = useRef(true);
  const locked = useRef(false);
  const logoutRef = useRef(onLogout);
  useEffect(() => { logoutRef.current = onLogout; }, [onLogout]);
  const fail = useCallback((cause: unknown) => {
    if (cause instanceof ChatError && cause.status === 401) { logoutRef.current(); return; }
    setError(cause instanceof Error ? cause.message : "Une erreur est survenue.");
  }, []);
  const refresh = useCallback(async () => {
    setBusy("list"); setError(null);
    try { const items = await service.list(); if (alive.current) setChats(items); }
    catch (cause) { if (alive.current) fail(cause); }
    finally { if (alive.current) setBusy(null); }
  }, [service, fail]);

  useEffect(() => {
    alive.current = true;
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void refresh(); });
    return () => { cancelled = true; alive.current = false; };
  }, [refresh]);
  useEffect(() => {
    if (active?.messages.length || busy === "send") end.current?.scrollIntoView({ behavior: "instant", block: "end" });
  }, [active, busy]);

  async function openChat(id: number) {
    if (locked.current || busy) return;
    locked.current = true; setBusy("open"); setError(null); setMenuOpen(false);
    try {
      const chat = await service.get(id);
      if (alive.current) { setActive(chat); setShowReviews(false); setDraft(""); }
    } catch (cause) { if (alive.current) fail(cause); }
    finally { locked.current = false; if (alive.current) setBusy(null); }
  }
  function newChat() {
    setActive(null); setShowReviews(false); setDraft(""); setError(null); setMenuOpen(false); composer.current?.focus();
  }
  function failReview(cause: unknown) {
    if (cause instanceof ChatError && cause.status === 401) {
      logoutRef.current();
      return;
    }
    setReviewError(cause instanceof Error ? cause.message : "Impossible de charger la revue.");
  }

  async function fetchReviews() {
    try {
      const items = await service.listReviews();
      if (alive.current) setReviews(items);
    } catch (cause) {
      if (alive.current) failReview(cause);
    }
  }

  async function openReviews() {
    if (locked.current || busy || demoMode) return;
    locked.current = true;
    setBusy("reviews");
    setShowReviews(true);
    setMenuOpen(false);
    setError(null);
    setReviewError(null);
    try {
      await fetchReviews();
    } finally {
      locked.current = false;
      if (alive.current) setBusy(null);
    }
  }

  async function generateReview(subject: string) {
    if (!active || locked.current || busy) return;
    locked.current = true;
    setBusy("review");
    setReviewError(null);
    try {
      const review = await service.createReview(active.id, subject);
      if (!alive.current) return;
      setReviews(items => [review, ...items.filter(item => item.id !== review.id)]);
      setReviewDialogOpen(false);
      setShowReviews(true);
      setError(null);
      setBusy("reviews");
      await fetchReviews();
    } catch (cause) {
      if (alive.current) failReview(cause);
    } finally {
      locked.current = false;
      if (alive.current) setBusy(null);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || busy || locked.current) return;
    locked.current = true; setBusy("send"); setError(null);
    try {
      const chat = (!showReviews && active) || await service.create(content.slice(0, 80));
      if (!alive.current) return;
      setActive(chat);
      setShowReviews(false);
      setChats(items => [chat, ...items.filter(item => item.id !== chat.id)]);
      const updated = await service.send(chat.id, content);
      if (!alive.current) return;
      setActive(updated); setDraft("");
      setChats(items => [updated, ...items.filter(item => item.id !== updated.id)]);
    } catch (cause) { if (alive.current) fail(cause); }
    finally { locked.current = false; if (alive.current) { setBusy(null); composer.current?.focus(); } }
  }
  const canSend = !!draft.trim() && !busy;
  return (
    <main className="chat-shell">
      <aside className={menuOpen ? "chat-sidebar is-open" : "chat-sidebar"} id="discussion-sidebar">
        <div className="sidebar-brand"><Brand compact /></div>
        <nav className="discussion-list" aria-label="Discussions">
          {busy === "list" ? <p className="sidebar-empty" role="status">Chargement…</p> : chats.length === 0 ? <p className="sidebar-empty">Vos discussions apparaîtront ici.</p> :
            [...chats].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(chat => (
              <button key={chat.id} className={active?.id === chat.id ? "discussion active" : "discussion"}
                disabled={!!busy} aria-current={active?.id === chat.id ? "page" : undefined} onClick={() => void openChat(chat.id)}>
                <span>{chat.title}</span>
                <time dateTime={chat.updated_at}>{new Date(chat.updated_at).toLocaleDateString("fr-FR")}</time>
              </button>
            ))}
        </nav>
        <button type="button" className="sidebar-sign-out" onClick={onLogout}>
          <Image src="/newsfoundry/sign-out.svg" width={16} height={16} alt="" unoptimized />
          Se déconnecter
        </button>
      </aside>

      <section className="chat-main" aria-label="Espace de discussion">
        <header className="chat-header">
          <button type="button" className="mobile-discussions" aria-controls="discussion-sidebar" aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}>Discussions</button>
          {active && !showReviews ? (
            <>
              <div className="chat-header-discussion">
                <button type="button" className="chat-back" onClick={newChat} disabled={!!busy} aria-label="Retour à l’accueil">
                  <Image src="/newsfoundry/back.svg" width={19} height={7} alt="" unoptimized />
                </button>
                <div className="chat-header-title">
                  <h1>{active.title}</h1>
                  <p>Conversation active</p>
                </div>
              </div>
              {!demoMode && (
                <button type="button" className="gen-review-button" disabled={!!busy || !active.messages.length}
                  aria-label="Générer une revue de presse" onClick={() => { setReviewError(null); setReviewDialogOpen(true); }}>
                  <Image src="/newsfoundry/review-active.svg" width={12} height={15} alt="" unoptimized />
                  <span className="gen-review-label">Générer une revue de presse</span>
                  <span className="gen-review-label-small">Générer la revue</span>
                </button>
              )}
            </>
          ) : (
            <div className="workspace-tabs">
              {showReviews ? (
                <button type="button" className="chat-tab is-inactive" onClick={() => setShowReviews(false)} disabled={!!busy}>
                  <Image src="/newsfoundry/chat-inactive.svg" width={16} height={16} alt="" unoptimized />
                  Chat
                </button>
              ) : (
                <span className="chat-tab" aria-current="page">
                  <Image src="/newsfoundry/chat-tab.svg" width={16} height={16} alt="" unoptimized />
                  Chat
                </span>
              )}
              {showReviews ? (
                <span className="reviews-tab is-current" aria-current="page">
                  <Image src="/newsfoundry/review-active.svg" width={12} height={15} alt="" unoptimized />
                  Revue de presse
                </span>
              ) : (
                <button type="button" className="reviews-tab" disabled={!!busy || demoMode} onClick={() => void openReviews()}>
                  <Image src="/newsfoundry/reviews-tab.svg" width={12} height={15} alt="" unoptimized />
                  Revue de presse
                </button>
              )}
            </div>
          )}
        </header>

        {demoMode && <div className="demo-banner"><strong>Démonstration</strong> · Réponses simulées, conservées dans cet onglet. Aucune IA connectée.</div>}
        {showReviews ? (
          <ReviewList reviews={reviews} loading={busy === "reviews"} error={reviewError} onRetry={() => void openReviews()} />
        ) : (
          <div className={active ? "conversation" : "conversation conversation-home"}>
            {!active ? (
              <section className="chat-welcome" aria-labelledby="welcome-title">
                <div className="welcome-heading">
                  <span className="welcome-robot" aria-hidden="true">
                    <Image src="/newsfoundry/welcome-robot.svg" className="welcome-robot-rest" width={82} height={67} alt="" unoptimized />
                    <Image src="/newsfoundry/welcome-robot-hover.svg" className="welcome-robot-hover" width={82} height={69} alt="" unoptimized />
                  </span>
                  <h1 id="welcome-title">Assistant Revue de Presse IA</h1>
                </div>
                <p>Posez-moi des questions sur l’actualité récente ou demandez-moi de générer une revue de presse sur un sujet spécifique.</p>
                <div className="suggestions">
                  <p>Exemples :</p>
                  <ul>
                    {suggestions.map(text => (
                      <li key={text}>
                        <button type="button" disabled={!!busy} onClick={() => { setDraft(text); composer.current?.focus(); }}>
                          « {text} »
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              </section>
            ) : (
              <div className="message-thread" role="log" aria-label="Historique des messages" aria-live="polite" aria-relevant="additions">
                {active.messages.map(message => (
                  <article key={message.id} className={"chat-message " + message.role}>
                    {message.role === "assistant" ? (
                      <Image src="/newsfoundry/assistant-avatar.svg" className="message-avatar" width={32} height={32} alt="" unoptimized />
                    ) : (
                      <span className="message-avatar user-avatar" aria-hidden="true">
                        <Image src="/newsfoundry/user-head.svg" width={7} height={7} alt="" unoptimized />
                        <Image src="/newsfoundry/user-shoulders.svg" width={11} height={5} alt="" unoptimized />
                      </span>
                    )}
                    <div className="message-bubble">
                      <span className="sr-only">{message.role === "user" ? "Vous" : "NewsFoundry"}</span>
                      {message.role === "assistant" ? (
                        <div className="message-content"><ChatMarkdown content={message.content} /></div>
                      ) : (
                        <p className="message-content">{message.content}</p>
                      )}
                      <time dateTime={message.created_at}>{new Date(message.created_at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</time>
                    </div>
                  </article>
                ))}
              </div>
            )}
            {busy === "send" && <p className="chat-pending" role="status"><span className="spinner" aria-hidden="true" /> {demoMode ? "Préparation de la réponse de démonstration…" : "L’assistant prépare sa réponse…"}</p>}
            {busy === "open" && <p className="chat-pending" role="status">Ouverture de la discussion…</p>}
            <div ref={end} />
          </div>
        )}

        <div className="composer-area">
          <div className="composer-inner">
            {error && <div role="alert" className="form-error">{error} <button type="button" className="text-button" onClick={() => void refresh()} disabled={!!busy}>Actualiser les discussions</button></div>}
            <form className="composer" onSubmit={send} aria-busy={busy === "send"}>
              <label className="sr-only" htmlFor="message">Votre message</label>
              <textarea ref={composer} id="message" value={draft} onChange={event => setDraft(event.target.value)} maxLength={10000} rows={2}
                disabled={!!busy} placeholder="Tapez votre message ici..." aria-describedby="composer-hint"
                onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
              <button type="submit" className="send-message" disabled={!canSend} aria-label="Envoyer le message">
                <Image src={canSend ? "/newsfoundry/send.svg" : "/newsfoundry/send-disabled.svg"} width={16} height={16} alt="" unoptimized />
              </button>
            </form>
            <p className="sr-only" id="composer-hint">Entrée pour envoyer · Maj + Entrée pour une nouvelle ligne</p>
          </div>
        </div>
      </section>
      {reviewDialogOpen && (
        <ReviewDialog busy={busy === "review"} error={reviewError} onClose={() => setReviewDialogOpen(false)}
          onGenerate={subject => void generateReview(subject)} />
      )}
    </main>
  );
}
