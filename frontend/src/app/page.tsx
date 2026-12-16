"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { ChatWorkspace } from "@/components/chat-workspace";
import { Brand } from "@/components/brand";
import { useAuth } from "@/components/auth-provider";

export default function Home() {
  const { user, loading, error, retry, signOut } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user && !error) router.replace("/login");
  }, [loading, user, error, router]);

  if (loading || !user) {
    return (
      <main className="session-screen">
        <Brand />
        {error ? (
          <div className="session-error" role="alert">
            <p>{error}</p>
            <button className="primary-button" onClick={retry}>Réessayer</button>
            <button className="text-button" onClick={signOut}>Revenir à la connexion</button>
          </div>
        ) : <p role="status"><span className="spinner" aria-hidden="true" /> Vérification de votre session…</p>}
      </main>
    );
  }

  function logout() {
    signOut();
    router.replace("/login");
  }

  return <ChatWorkspace key={user.id} user={user} onLogout={logout} />;
}
