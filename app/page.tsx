import { HeroActions } from "@/components/layout/HeroActions";
import { PublicToolList } from "@/components/tools/PublicToolList";

const STEPS = [
  { title: "List", body: "Add the tools gathering dust in your garage." },
  { title: "Request", body: "Ask a neighbor to borrow something for a few days." },
  { title: "Return", body: "Automatic reminders make sure tools find their way home." },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-6xl px-4">
      <section className="py-16 sm:py-24">
        <p className="mb-3 text-sm font-medium text-brand-700">Your neighborhood tool library</p>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight text-stone-900 sm:text-5xl">
          Borrow what you need. Lend what you don&apos;t.
        </h1>
        <p className="mt-4 max-w-xl text-lg text-stone-600">
          LendLoop connects neighbors who have tools with neighbors who need them: no buying a drill
          you&apos;ll use once.
        </p>
        <div className="mt-8">
          <HeroActions />
        </div>
        <ol className="mt-14 grid gap-4 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title} className="rounded-xl bg-white p-5 ring-1 ring-stone-200">
              <span className="text-xs font-semibold text-brand-700">0{i + 1}</span>
              <p className="mt-1 font-medium text-stone-900">{step.title}</p>
              <p className="mt-1 text-sm text-stone-600">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="pb-20">
        <h2 className="mb-4 text-xl font-semibold tracking-tight text-stone-900">Available now</h2>
        <PublicToolList />
      </section>
    </div>
  );
}
