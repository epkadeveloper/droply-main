import type { ReactNode } from "react";

export function Article({ title, intro, sections }: { title: string; intro: string; sections: [string, ReactNode][] }) {
  return (
    <article className="mx-auto max-w-2xl pt-4">
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h1>
      <p className="mt-3 text-lg text-muted">{intro}</p>
      <div className="mt-8 space-y-4">
        {sections.map(([heading, body]) => (
          <section key={heading} className="rounded-3xl border border-line bg-surface p-5 shadow-soft sm:p-6">
            <h2 className="text-lg font-bold">{heading}</h2>
            <div className="mt-2 space-y-2 leading-relaxed text-muted">{body}</div>
          </section>
        ))}
      </div>
    </article>
  );
}
