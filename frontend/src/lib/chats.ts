export type Message = { id: string; role: "user" | "assistant"; content: string; created_at: string };
export type Chat = { id: number; title: string; updated_at: string; messages: Message[] };
export type ChatSummary = Omit<Chat, "messages">;
export type Review = {
  id: number;
  chat_id: number;
  topic: string;
  title: string;
  summary: string;
  created_at: string;
  articles: {
    source_id: string;
    title: string;
    publish_date: string;
    url: string;
    summary: string;
  }[];
};
export const demoMode = process.env.NEXT_PUBLIC_CHAT_MODE !== "api";

export class ChatError extends Error {
  constructor(message: string, public status = 0) { super(message); }
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const token = localStorage.getItem("newsfoundry.access_token");
  if (!token) throw new ChatError("Votre session a expiré.", 401);
  let response: Response;
  try {
    response = await fetch(`/api/chats${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store", signal: AbortSignal.timeout(60000),
    });
  } catch {
    throw new ChatError("Le service ne répond pas. Réessayez dans un instant.");
  }
  if (!response.ok) {
    const messages: Record<number, string> = {
      401: "Votre session a expiré.", 403: "Cette discussion ne vous est pas accessible.",
      404: "Cette discussion est introuvable ou le service de discussions n’est pas encore disponible.",
      422: "Vérifiez votre message avant de réessayer.",
    };
    if (path.endsWith("/reviews") && response.status !== 401) {
      const problem = await response.json().catch(() => null);
      if (typeof problem?.detail === "string") {
        throw new ChatError(problem.detail, response.status);
      }
    }
    throw new ChatError(messages[response.status] || "Impossible de terminer cette action. Réessayez.", response.status);
  }
  return response.json() as Promise<T>;
}

export function chatService(userId: number) {
  const key = `newsfoundry.demo-chats.v1.${userId}`;
  const read = (): Chat[] => {
    try {
      const parsed: unknown = JSON.parse(sessionStorage.getItem(key) || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((chat): chat is Chat => chat && typeof chat.id === "number"
        && typeof chat.title === "string" && typeof chat.updated_at === "string"
        && Array.isArray(chat.messages) && chat.messages.every((m: Message) =>
          m && typeof m.id === "string" && typeof m.content === "string"
          && typeof m.created_at === "string" && ["user", "assistant"].includes(m.role)));
    } catch { return []; }
  };
  const save = (chats: Chat[]) => {
    try { sessionStorage.setItem(key, JSON.stringify(chats)); }
    catch { throw new ChatError("Le stockage de démonstration est indisponible ou plein."); }
  };
  return {
    async list(): Promise<ChatSummary[]> { return demoMode ? read() : api<ChatSummary[]>(""); },

    async get(id: number): Promise<Chat> {
      if (!demoMode) return api<Chat>(`/${id}`);
      const chat = read().find(item => item.id === id);
      if (!chat) throw new ChatError("Discussion de démonstration introuvable.", 404);
      return chat;
    },

    async create(title: string): Promise<Chat> {
      if (!demoMode) return api<Chat>("", { title });
      const chat: Chat = { id: Date.now(), title, updated_at: new Date().toISOString(), messages: [] };
      save([chat, ...read()]);
      return chat;
    },

    async send(id: number, content: string): Promise<Chat> {
      if (!demoMode) return api<Chat>(`/${id}/messages`, { content });
      await new Promise(resolve => setTimeout(resolve, 500));
      const chats = read();
      const chat = chats.find(item => item.id === id);
      if (!chat) throw new ChatError("Discussion de démonstration introuvable.", 404);
      const now = new Date().toISOString();
      chat.messages.push(
        { id: crypto.randomUUID(), role: "user", content, created_at: now },
        { id: crypto.randomUUID(), role: "assistant", content: "Réponse de démonstration : votre message a bien été ajouté à cette discussion. L’assistant IA répondra ici lorsque le service Python sera connecté.", created_at: now },
      );
      chat.updated_at = now;
      save(chats);
      return chat;
    },

    async listReviews(): Promise<Review[]> {
      return demoMode ? [] : api<Review[]>("/reviews");
    },

    async createReview(chatId: number, subject: string): Promise<Review> {
      if (demoMode) throw new ChatError("La génération de revue est indisponible en démonstration.");
      return api<Review>(`/${chatId}/reviews`, { content: subject });
    },
  };
}
