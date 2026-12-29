import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { ApiError, signInAgain } from "@/lib/api";
import { useMe } from "@/lib/queries";
import { useWindowTitle } from "@/lib/title";
import { cn } from "@/lib/utils";
import { BUCKETS, DEFAULT_NAME, NAME_SHAPE, REGIONS, SETUP_PATH, X, type Bucket } from "./words";

// "Look around with example data": what the console looks like once it is connected,
// with made-up buckets, reached from the first setup page, and one button back to setup.
//
// It is a page of the web app and nothing else. The made-up buckets are written into the page (words.ts), and a bucket made
// here lives in this page's memory until the page is left. So there is no example mode on the server, no route, no
// setting and no made-up person: the console's sign-in and its gate before setup stand exactly as they were, and
// nothing here can open the console to anyone who is not signed in. Nothing is read from AWS or sent to it.

const BOX = "touch-44 h-[38px] w-full rounded-control border border-line-2 bg-panel px-3";

function Rail({ product }: { product: string }) {
  return (
    <aside className="flex flex-col gap-4 border-b border-line bg-panel p-5 md:w-[270px] md:shrink-0 md:border-b-0 md:border-e">
      <div className="flex items-center gap-3 md:mb-3">
        <span className="grid size-9 shrink-0 place-items-center">
          <img src="/app/brand/tidewater-icon-light.svg" alt="" width={36} height={36} className="brand-light size-9" />
          <img src="/app/brand/tidewater-icon-dark.svg" alt="" width={36} height={36} className="brand-dark size-9" />
        </span>
        <div className="min-w-0 leading-tight">
          <div className="truncate font-semibold">{product}</div>
          <div className="truncate text-muted">{X.under}</div>
        </div>
      </div>
      {/* The pages the example names. They are names, not links: Home is the only page that is drawn. */}
      <ol className="flex flex-wrap gap-1 md:flex-col" aria-label={X.menuName}>
        {X.menu.map((name, n) => (
          <li key={name} aria-current={n === 0 ? "page" : undefined}
            className={cn("flex items-center gap-3 rounded-control p-2.5", n === 0 ? "bg-accent-soft font-medium text-accent" : "text-muted")}>
            <span aria-hidden className={cn("grid size-[26px] shrink-0 place-items-center rounded-full border text-[13px]", n === 0 ? "border-accent" : "border-line-2")}>{name[0]}</span>
            {name}
          </li>
        ))}
      </ol>
      <p className="text-muted md:mt-auto md:pt-6">{X.foot}</p>
    </aside>
  );
}

function PlanRow({ title, how }: { title: ReactNode; how: string }) {
  return (
    <div className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 gap-y-1 border-t border-line py-3.5 first:border-t-0 first:pt-0 last:pb-0">
      <span aria-hidden className="row-span-2 grid size-[26px] place-items-center rounded-full bg-ok-soft text-ok"><Check className="size-3.5" /></span>
      <b className="font-medium">{title}</b>
      <p className="col-start-2 text-muted">{how}</p>
    </div>
  );
}

/** The New bucket card: the form, then the plan, then the bucket is in the list. Nothing leaves the page. */
function NewBucket({ open, onOpenChange, made }: { open: boolean; onOpenChange: (o: boolean) => void; made: (b: Bucket) => void }) {
  const [name, setName] = useState(DEFAULT_NAME);
  const [region, setRegion] = useState<string>(REGIONS[0]);
  const [wrong, setWrong] = useState(false);
  const [plan, setPlan] = useState(false);
  const clean = name.trim().toLowerCase();
  const see = () => {
    const ok = NAME_SHAPE.test(clean);
    setName(clean);
    setWrong(!ok);
    setPlan(ok);
  };
  const make = () => {
    made([clean, region, X.newSize, X.newWho]);
    setPlan(false);
    setName(DEFAULT_NAME);
    onOpenChange(false);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={X.newBucket}>
      {plan ? (
        <div className="flex flex-col gap-3.5">
          <p className="text-muted">{X.planNote}</p>
          <Card>
            <h3 className="mb-3.5 font-semibold">{X.plan}</h3>
            <PlanRow title={<>{X.make}<span className="break-all font-mono">{clean}</span></>} how={X.makeHow(region)} />
            <PlanRow title={X.cost} how={X.costHow} />
          </Card>
          <div className="flex flex-wrap gap-3">
            <Button variant="primary" onClick={make} data-initial-focus>{X.agree}</Button>
            <Button onClick={() => setPlan(false)}>{X.back}</Button>
          </div>
        </div>
      ) : (
        <form className="flex flex-col" noValidate onSubmit={(e) => { e.preventDefault(); see(); }}>
          <p className="mb-4 text-muted">{X.formNote}</p>
          <label className="mb-1.5 font-medium" htmlFor="example-bucket-name">{X.name}</label>
          <input id="example-bucket-name" className={cn(BOX, wrong && "border-crit")} type="text" value={name} autoComplete="off" spellCheck={false}
            aria-invalid={wrong || undefined} aria-describedby={wrong ? "example-bucket-name-wrong" : undefined}
            onChange={(e) => setName(e.target.value)} />
          {wrong && <p id="example-bucket-name-wrong" role="alert" className="mt-1.5 text-crit">{X.nameWrong}</p>}
          <label className="mb-1.5 mt-3 font-medium" htmlFor="example-bucket-region">{X.region}</label>
          <select id="example-bucket-region" className={BOX} value={region} onChange={(e) => setRegion(e.target.value)}>
            {REGIONS.map((r) => <option key={r}>{r}</option>)}
          </select>
          <div className="mt-4"><Button variant="primary" type="submit">{X.seePlan}</Button></div>
        </form>
      )}
    </Sheet>
  );
}

/** /example: the frame and the one page of the example. */
export function ExamplePage() {
  const me = useMe();
  const go = useNavigate();
  const [made, setMade] = useState<Bucket[]>([]); // gone when the page is left: nothing keeps them
  const [form, setForm] = useState(false);
  const product = me.data?.product?.name || "Tidewater";
  useWindowTitle(X.under);
  // Nothing of the console is drawn for someone who is not signed in, the example included.
  if (!me.data) {
    return (
      <main className="mx-auto max-w-[480px] p-6">
        {me.isPending ? <Loading what={X.loading} />
          : me.error instanceof ApiError && me.error.status === 401
            ? <p role="status" className="text-warn">Your sign-in has ended. <a className="font-medium text-accent underline" href={signInAgain()}>Sign in again</a></p>
            : <Problem error={me.error} />}
      </main>
    );
  }
  const toSetup = () => go(SETUP_PATH);
  const rows = [...made, ...BUCKETS];
  return (
    <div className="flex min-h-screen flex-col md:flex-row" data-testid="example-data">
      <Rail product={product} />
      <main id="content" className="min-w-0 flex-1 px-4 py-8 md:px-10 md:py-14">
        <div className="mx-auto flex max-w-[660px] flex-col">
          <div role="note" className="mb-5 flex flex-col items-start justify-between gap-4 rounded-tile bg-warn-soft px-4 py-3.5 sm:flex-row sm:items-center">
            <div><b className="font-semibold">{X.barBold}</b> {X.bar}</div>
            <Button variant="primary" className="shrink-0" onClick={toSetup}>{X.connect}</Button>
          </div>
          <h1 className="page-title mb-2.5 text-[38px] leading-[1.1]">{X.title}</h1>
          <p className="mb-7 max-w-[58ch] text-[17px] text-muted">{X.lead}</p>
          <dl className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4" aria-label={X.numbers}>
            {X.kpis(rows.length).map(([label, value]) => (
              <Card key={label} className="flex flex-col p-4 sm:p-4">
                <dt className="text-muted">{label}</dt>
                <dd className="font-mono text-[26px] font-medium leading-[1.3]">{value}</dd>
              </Card>
            ))}
          </dl>
          <Card className="p-5 sm:p-6">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h2 className="text-[17px] font-semibold">{X.buckets}</h2>
              <Button onClick={() => setForm(true)}>{X.newBucket}</Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse" aria-label={X.buckets}>
                <thead><tr>{X.columns.map((c) => <th key={c} scope="col" className="whitespace-nowrap border-b border-line py-2.5 pe-3 text-start font-medium text-muted">{c}</th>)}</tr></thead>
                <tbody>{rows.map((b, n) => (
                  <tr key={`${rows.length - n}`} className="[&:last-child>td]:border-b-0">
                    {b.map((cell, k) => <td key={k} className={cn("whitespace-nowrap border-b border-line py-2.5 pe-3", k === 0 && "font-mono")}>{cell}</td>)}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </Card>
          <p className="mt-4 text-muted">{X.leaving[0]}<b className="font-semibold">{X.leaving[1]}</b>{X.leaving[2]}</p>
        </div>
      </main>
      <NewBucket open={form} onOpenChange={setForm} made={(b) => setMade((was) => [b, ...was])} />
    </div>
  );
}
