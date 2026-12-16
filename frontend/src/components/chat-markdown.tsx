import { memo } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";

export const ChatMarkdown = memo(function ChatMarkdown({ content }: { content: string }) {
  return (
    <div className="chat-markdown">
      <Markdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={["img"]}
        components={{
          a: ({ href, children }) => (
            href ? (
              <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>
            ) : <span>{children}</span>
          ),
          table: ({ children }) => (
            <div className="chat-table-scroll" role="region" aria-label="Tableau de la réponse" tabIndex={0}>
              <table>{children}</table>
            </div>
          ),
        }}
      >
        {content}
      </Markdown>
    </div>
  );
});
