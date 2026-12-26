import { defineRouteConfig } from "@medusajs/admin-sdk"
import { useEffect, useRef, useState } from "react"

type Attempt = {
  id: string, status: string, externalId: string | null, reference: string | null, orderId: string | null,
  total: number, refunded: number, day: string, issue: string | null, updated: string, refundPending: boolean
}
type Overview = { attempts: Attempt[], simulator: boolean }
type Action = { action: "retry", id: string } | { action: "refund", id: string, cents: number, key: string }

const currency = new Intl.NumberFormat("nl-NL", { style: "currency", currency: "EUR" })
const money = (cents: number) => currency.format(cents / 100)
const statusNames: Record<string, string> = {
  open: "Open", pending: "In afwachting", authorized: "Geautoriseerd", paid: "Betaald",
  failed: "Mislukt", canceled: "Geannuleerd", expired: "Verlopen", processing: "In verwerking",
  review: "Controle nodig", refunded: "Terugbetaald", partial_refund: "Deels terugbetaald"
}
function date(value: string, time = false) {
  const d = new Date(time ? value : value + "T12:00:00Z")
  return Number.isFinite(d.getTime()) ? d.toLocaleString("nl-NL", {
    day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Amsterdam",
    ...(time ? { hour: "2-digit", minute: "2-digit" } : {})
  }) : "Onbekend"
}
const attention = (p: Attempt) => Boolean(p.issue || p.refundPending || p.status === "review")
const refundable = (p: Attempt) => !attention(p) && !!p.orderId && !!p.externalId &&
  ["paid", "partial_refund"].includes(p.status) && p.total > p.refunded
const status = (p: Attempt) => p.refundPending ? "Terugbetaling loopt" :
  Object.hasOwn(statusNames, p.status) ? statusNames[p.status] : "Onbekende status"

async function request(action?: Action, signal?: AbortSignal): Promise<Overview> {
  const response = await fetch("/admin/rookgoed", {
    method: action ? "POST" : "GET", credentials: "include", cache: "no-store", redirect: "error", signal,
    ...(action ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) } : {})
  })
  const body = await response.json()
  if (!response.ok || !Array.isArray(body?.attempts)) {
    throw new Error(typeof body?.error === "string" ? body.error : "De betaalstatus kon niet worden opgehaald.")
  }
  return body
}

// Hergebruik dezelfde sleutel bij een verbroken verbinding of herladen van het tabblad.
// Na een afgeronde deelterugbetaling hoort de volgende aanvraag bij een nieuw saldo.
function refundAction(p: Attempt, cents: number): Action {
  const name = "rookgoed:terugbetaling:" + p.id + ":" + p.refunded + ":" + cents
  const key = sessionStorage.getItem(name) || crypto.randomUUID()
  sessionStorage.setItem(name, key)
  return { action: "refund", id: p.id, cents, key }
}

function RefundDialog({ payment, close, save }: {
  payment: Attempt, close: () => void, save: (action: Action) => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const acknowledge = useRef<HTMLInputElement>(null)
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [checking, setChecking] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState("")
  const remaining = payment.total - payment.refunded
  const [value, setValue] = useState((remaining / 100).toFixed(2).replace(".", ","))
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => { if (checking) acknowledge.current?.focus() }, [checking])
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(value.trim())
  const cents = match ? Number(match[1] + (match[2] || "").padEnd(2, "0")) : 0
  async function submit() {
    if (pending.current) return
    if (!Number.isSafeInteger(cents) || cents < 1 || cents > remaining) {
      setError("Vul een bedrag in tussen € 0,01 en " + money(remaining) + ".")
      return
    }
    setError("")
    if (!checking) return setChecking(true)
    if (!confirmed) return
    pending.current = true
    setBusy(true)
    try {
      await save(refundAction(payment, cents))
      close()
    } catch (e) {
      setError(e instanceof Error ? e.message : "Controleer de uitkomst voordat je verdergaat.")
      pending.current = false
      setBusy(false)
    }
  }
  return <dialog ref={dialog} aria-labelledby="rg-title" onCancel={e => { e.preventDefault(); if (!busy) close() }}>
    <form onSubmit={e => { e.preventDefault(); void submit() }}>
      <small>Testomgeving · {payment.reference}</small>
      <h2 id="rg-title">{checking ? "Laatste controle" : "Testterugbetaling"}</h2>
      {checking ? <>
        <p>Je betaalt <strong>{money(cents)}</strong> terug op testbetaling <strong>{payment.externalId}</strong>.</p>
        <p>Na verwerking blijft {money(remaining - cents)} van deze betaling over.</p>
        <label className="rg-ack">
          <input ref={acknowledge} type="checkbox" checked={confirmed} required disabled={busy}
            onChange={event => setConfirmed(event.target.checked)}/>
          Ik heb de order en het bedrag gecontroleerd.
        </label>
      </> : <>
        <p>Van de {money(payment.total)} is {money(payment.refunded)} terugbetaald. Je kunt nu maximaal {money(remaining)} terugbetalen.</p>
        <label>Bedrag in euro’s
          <input value={value} inputMode="decimal" maxLength={14} onChange={e => { setError(""); setValue(e.target.value) }}
            aria-describedby="rg-amount-help" autoComplete="off" autoFocus/>
        </label>
        <p id="rg-amount-help">Laat het volledige bedrag staan of vul een deelbedrag in.</p>
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="rg-actions">
        <button type="button" disabled={busy} onClick={close}>Annuleren</button>
        {checking && <button type="button" disabled={busy} onClick={() => { setConfirmed(false); setChecking(false); setError("") }}>Wijzig</button>}
        <button type="submit" className="rg-primary" disabled={busy || (checking && !confirmed)}>
          {busy ? "Verwerken…" : checking ? "Bevestig testterugbetaling" : "Bevestig bedrag"}
        </button>
      </div>
    </form>
  </dialog>
}

function Betalingen() {
  const [data, setData] = useState<Overview>()
  const [selected, setSelected] = useState<Attempt>()
  const [busy, setBusy] = useState("")
  const [error, setError] = useState("")
  const [feedback, setFeedback] = useState("")
  const [search, setSearch] = useState(() => new URLSearchParams(location.search).get("poging") || "")
  const [issuesOnly, setIssuesOnly] = useState(false)
  const locked = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    request(undefined, controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result)
    }).catch(() => {
      if (!controller.signal.aborted) setError("Kon de betalingen niet ophalen. Controleer je sessie en vernieuw het overzicht.")
    })
    return () => controller.abort()
  }, [])

  async function update(action?: Action) {
    if (locked.current) return
    locked.current = true
    setBusy(action?.id || "all")
    setError("")
    setFeedback("")
    try {
      const result = await request(action)
      setData(result)
      const current = result.attempts.find(p => p.id === action?.id)
      setFeedback(current ? (current.reference || current.externalId || "Betaalpoging") + " · " + status(current) :
        "Betalingen bijgewerkt.")
    } catch (cause) {
      const message = cause instanceof Error && !(cause instanceof TypeError || cause instanceof SyntaxError) ?
        cause.message : "Geen bevestiging ontvangen. Controleer de status opnieuw."
      if (action?.action === "refund") throw new Error(message)
      setError(message)
    } finally {
      locked.current = false
      setBusy("")
    }
  }

  const attempts = data?.attempts || []
  const query = search.trim().toLowerCase()
  const visible = attempts.filter(p => (!issuesOnly || attention(p)) &&
    [p.id, p.reference, p.externalId].some(s => s?.toLowerCase().includes(query)))
  return <section className="rg-admin" aria-label="Testbetalingen">
    <style>{styles}</style>
    <header>
      <div>
        <small>rookgoed<span>.</span> &nbsp; / &nbsp; {data ? data.simulator ? "Simulator" : "Mollie-test" : "Testomgeving"}</small>
        <h1>Betalingen<span>.</span></h1>
      </div>
      <button disabled={!!busy || (!data && !error)} onClick={() => void update()}>
        {busy === "all" ? "Vernieuwen…" : "Vernieuw overzicht"}
      </button>
    </header>
    {data && <div className="rg-tools">
      <input type="search" value={search} onChange={e => setSearch(e.target.value)}
        aria-label="Zoek op order, betaal-ID of poging" placeholder="Zoek op order of betaal-ID"/>
      {search && <button onClick={() => setSearch("")}>Wis zoekopdracht</button>}
      <button aria-pressed={issuesOnly} onClick={() => setIssuesOnly(!issuesOnly)}>
        Aandacht nodig · {attempts.filter(attention).length}
      </button>
    </div>}
    {error && <p role="alert">{error}</p>}
    <div role="status">{!data && !error ? "Betalingen ophalen…" : feedback}</div>
    {data && !visible.length && <p>{attempts.length ? "Geen betalingen gevonden." : "Er zijn nog geen testbetalingen."}</p>}
    {visible.map(p => <article key={p.id} aria-label={p.reference || p.externalId || p.id}>
      <div className="rg-row">
        <div>
          <h2>{p.reference && p.orderId ?
            <a href={"/app/orders/" + encodeURIComponent(p.orderId)}>{p.reference} ↗</a> : p.reference || "Nog geen order"}</h2>
          <code>{p.externalId || p.id}</code>
        </div>
        <div>
          <small>Voorkeursdag</small>
          <strong>{date(p.day)}</strong>
        </div>
        <div>
          <small>Bijgewerkt · {date(p.updated, true)}</small>
          <strong className={attention(p) ? "rg-warn" : p.status === "paid" ? "rg-paid" : ""}>{status(p)}</strong>
        </div>
        <div className="rg-money">
          <h2>{money(p.total)}</h2>
          {p.refunded > 0 && <small>{money(p.refunded)} terugbetaald</small>}
        </div>
      </div>
      {p.issue && <p className="rg-warn">{p.issue}</p>}
      <div className="rg-actions">
        <button disabled={!!busy} onClick={() => void update({action:"retry", id:p.id})}>
          {busy === p.id ? "Controleren…" : "Opnieuw controleren"}
        </button>
        {refundable(p) && <button disabled={!!busy} className="rg-primary" onClick={() => setSelected(p)}>Testterugbetaling</button>}
      </div>
    </article>)}
    {selected && <RefundDialog payment={selected} close={() => setSelected(undefined)} save={update}/>}
  </section>
}

const styles = [
  ".rg-admin {color:#fff1db;background:#191512;border-radius:16px;padding:clamp(16px,3vw,32px);font-size:14px;line-height:1.45;overflow-wrap:anywhere;container-type:inline-size}",
  ".rg-admin :is(header,.rg-tools,.rg-actions) {display:flex;align-items:center;gap:10px;flex-wrap:wrap}",
  ".rg-admin header {justify-content:space-between;margin-bottom:22px}",
  ".rg-admin h1 {font-weight:780;letter-spacing:-.05em;line-height:1.1;font-size:clamp(30px,5vw,47px);margin-top:5px}",
  ".rg-admin header span {color:#ff6039}",
  ".rg-admin small {display:block;font-size:13px;color:#dacdbf}",
  ".rg-admin header small {color:#ffac93;font-size:15px;font-weight:720}",
  ".rg-admin button,.rg-admin input {border-radius:9px;min-height:42px;padding:8px 14px;border:1px solid #fff1db59;color:#fff1db;font-size:14px}",
  ".rg-admin button {font-weight:650;cursor:pointer;background:transparent}",
  ".rg-admin button:disabled {opacity:.55;cursor:wait}",
  ".rg-admin button:hover:not(:disabled) {border-color:#ff9679;filter:brightness(1.1)}",
  ".rg-admin .rg-primary,.rg-admin button[aria-pressed=true] {background:#ff6039;color:#191512;border-color:transparent}",
  ".rg-admin input {background:#251f1b;min-width:0;flex:1 1 190px;font-size:16px}",
  ".rg-admin :focus-visible {outline:2px solid #ffc8a7;outline-offset:3px}",
  ".rg-admin :is(.rg-tools,[role=status]:not(:empty),[role=alert]) {margin-bottom:18px}",
  ".rg-admin article {border-top:1px solid #fff1db38;padding-block:20px}",
  ".rg-admin article:last-child {padding-bottom:0}",
  ".rg-admin .rg-row {display:grid;align-items:center;grid-template-columns:1.2fr 1fr 1.65fr auto;gap:14px 20px}",
  ".rg-admin .rg-row>div {min-width:0}",
  ".rg-admin .rg-money {text-align:right;font-variant-numeric:tabular-nums}",
  ".rg-admin h2 {font-size:19px;font-weight:730;letter-spacing:-.035em;line-height:1.25}",
  ".rg-admin code {color:#dacdbf;font-size:12px}",
  ".rg-admin a {text-decoration:underline;text-underline-offset:4px;text-decoration-color:#ff6039}",
  ".rg-admin .rg-actions {justify-content:flex-end;margin-top:16px}",
  ".rg-admin .rg-paid {color:#9de1b0}",
  ".rg-admin .rg-warn,.rg-admin [role=alert] {color:#ffa588}",
  ".rg-admin p {margin-block:12px}",
  ".rg-admin dialog {color:#fff1db;background:#211b17;margin:auto;border:1px solid #fff1db42;border-radius:16px;width:min(460px,94vw);padding:24px}",
  ".rg-admin dialog::backdrop {background:#080604bd}",
  ".rg-admin dialog h2 {margin-top:7px;font-size:27px}",
  ".rg-admin dialog input {display:block;width:100%;margin-top:6px}",
  ".rg-admin .rg-ack {display:flex;align-items:center;gap:12px;cursor:pointer;min-height:44px}",
  ".rg-admin .rg-ack input {appearance:auto;accent-color:#ff6039;flex:none;width:20px;height:20px;min-height:0;padding:0;margin:0}",
  "@container (max-width:740px) {.rg-admin .rg-row{grid-template-columns:1fr 1fr}.rg-admin .rg-money{text-align:left}.rg-admin .rg-actions{justify-content:flex-start}}",
  "@container (max-width:410px) {.rg-admin .rg-row{grid-template-columns:1fr}.rg-admin .rg-actions button{width:100%}}"
].join("\n")

export const config = defineRouteConfig({ label: "Betalingen" })
export default Betalingen
