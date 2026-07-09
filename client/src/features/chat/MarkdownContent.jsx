import { lazy, Suspense } from "react";

const ReactMarkdown = lazy(() => import("react-markdown"));

export function MarkdownContent({ text, className = "" }) {
  return (
    <div className={`break-words ${className}`}>
      <Suspense fallback={<p className="whitespace-pre-wrap">{text}</p>}>
        <ReactMarkdown
          components={{
            a: ({ children, href }) => (
              <a className="font-medium text-mesh underline underline-offset-2" href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            ),
            blockquote: ({ children }) => <blockquote className="my-3 border-l-2 border-slate-300 pl-3 text-slate-600">{children}</blockquote>,
            code: ({ children }) => <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.9em] text-slate-800">{children}</code>,
            h1: ({ children }) => <h1 className="mb-2 mt-4 text-xl font-bold text-slate-900 first:mt-0">{children}</h1>,
            h2: ({ children }) => <h2 className="mb-2 mt-4 text-lg font-bold text-slate-900 first:mt-0">{children}</h2>,
            h3: ({ children }) => <h3 className="mb-2 mt-4 font-bold text-slate-900 first:mt-0">{children}</h3>,
            li: ({ children }) => <li className="my-1">{children}</li>,
            ol: ({ children }) => <ol className="my-3 list-decimal space-y-1 pl-5 marker:text-slate-500">{children}</ol>,
            p: ({ children }) => <p className="mb-4 last:mb-0">{children}</p>,
            pre: ({ children }) => <pre className="my-3 overflow-x-auto rounded-lg bg-slate-900 p-3 text-sm text-slate-100">{children}</pre>,
            ul: ({ children }) => <ul className="my-3 list-disc space-y-1 pl-5 marker:text-slate-500">{children}</ul>,
          }}
        >
          {text}
        </ReactMarkdown>
      </Suspense>
    </div>
  );
}
