"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ChatMarkdown } from "@/components/chat-markdown";
import type { Review } from "@/lib/chats";

const reviewDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "full", timeStyle: "short" });
const articleDate = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" });

export function ReviewDialog({ busy, error, onClose, onGenerate }: {
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onGenerate: (subject: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [subject, setSubject] = useState("");

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    input.current?.focus();
    return () => { element?.close(); };
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && subject.trim()) onGenerate(subject.trim());
  }

  return (
    <dialog ref={dialog} className="review-dialog" aria-labelledby="review-dialog-title" aria-describedby="review-dialog-description"
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
      <div className="review-dialog-content">
        <button type="button" className="review-close" disabled={busy} onClick={onClose}>Fermer</button>
        <div className="review-dialog-heading">
          <h2 id="review-dialog-title">Générer une revue de presse</h2>
          <p id="review-dialog-description">Donner un titre à votre revue de presse</p>
        </div>
        <form className="review-form" onSubmit={submit} aria-busy={busy}>
          <div className="field">
            <label htmlFor="review-topic">Thème de la revue de presse</label>
            <input ref={input} id="review-topic" value={subject} onChange={event => setSubject(event.target.value)}
              maxLength={160} required readOnly={busy} />
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button type="submit" className="primary-button" disabled={busy || !subject.trim()}>
            {busy ? <><span className="spinner" aria-hidden="true" /> Génération en cours…</> : "Générer"}
          </button>
          {busy && <p className="sr-only" role="status">L’assistant prépare la revue.</p>}
        </form>
      </div>
    </dialog>
  );
}

function ReviewCard({ review }: { review: Review }) {
  const [copyStatus, setCopyStatus] = useState<"idle" | "copied" | "error">("idle");

  async function copyReview() {
    const lines = [
      review.title,
      review.summary,
      ...review.articles.map(article => [
        article.title,
        articleDate.format(new Date(article.publish_date)),
        article.summary,
        article.url,
      ].join("\n")),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n\n"));
      setCopyStatus("copied");
    } catch {
      setCopyStatus("error");
    }
  }

  return (
    <article className="saved-review">
      <header className="saved-review-header">
        <div>
          <h2>{review.title}</h2>
          <p className="saved-review-date">
            <Image src="/newsfoundry/review-calendar.svg" width={16} height={16} alt="" unoptimized />
            <time dateTime={review.created_at}>{reviewDate.format(new Date(review.created_at))}</time>
          </p>
        </div>
        <button type="button" className="primary-button review-copy" onClick={() => void copyReview()}
          aria-label={"Copier la revue " + review.title}>
          Copier
        </button>
      </header>
      {copyStatus === "copied" && <p className="review-copy-feedback" role="status">Revue copiée.</p>}
      {copyStatus === "error" && <p className="form-error" role="alert">Impossible de copier la revue. Réessayez.</p>}
      <div className="saved-review-body">
        <ChatMarkdown content={review.summary} />
        <ul className="review-articles">
          {review.articles.map(article => (
            <li key={article.source_id}>
              <h3><a href={article.url} target="_blank" rel="noopener noreferrer">{article.title}</a></h3>
              <time dateTime={article.publish_date}>{articleDate.format(new Date(article.publish_date))}</time>
              <ChatMarkdown content={article.summary} />
            </li>
          ))}
        </ul>
      </div>
    </article>
  );
}

export function ReviewList({ reviews, loading, error, onRetry }: {
  reviews: Review[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <section className="review-library" aria-labelledby="review-library-title" aria-busy={loading}>
      <div className="review-library-heading">
        <h1 id="review-library-title">Revues de Presse</h1>
        <p>Consultez et gérez vos revues de presse générées par l’IA</p>
      </div>
      {error && <div className="form-error" role="alert">{error} <button type="button" className="text-button" onClick={onRetry}>Réessayer</button></div>}
      {loading && <p className="chat-pending" role="status"><span className="spinner" aria-hidden="true" /> Chargement des revues…</p>}
      {!loading && !error && reviews.length === 0 && <p className="review-empty">Vos revues apparaîtront ici. Ouvrez une discussion pour en générer une.</p>}
      {reviews.map(review => <ReviewCard key={review.id} review={review} />)}
    </section>
  );
}
