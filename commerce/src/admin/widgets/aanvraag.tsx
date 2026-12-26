import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { AdminOrder, DetailWidgetProps } from "@medusajs/framework/types"
import { useEffect, useState } from "react"

const dutch = new Intl.DateTimeFormat("nl-NL", {
  weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Amsterdam",
})

type Payment = {
  id: string, orderId: string | null, reference: string | null, status: string,
  issue: string | null, refundPending: boolean, refunded: number
}

function Keuken({ attempt, order }: { attempt: string, order: AdminOrder }) {
  const [check, setCheck] = useState<Payment | "loading" | null>("loading")
  useEffect(() => {
    let active: AbortController | undefined
    async function refresh() {
      active?.abort()
      active = new AbortController()
      const { signal } = active
      try {
        const response = await fetch("/admin/rookgoed", {
          credentials: "include", cache: "no-store", redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])
        })
        if (!response.ok) throw new Error()
        const { attempts }: { attempts: Payment[] } = await response.json()
        const current = attempts.find(p => p.id === attempt && p.orderId === order.id &&
          p.reference === "RG-" + order.display_id)
        if (!signal.aborted) setCheck(current || null)
      } catch {
        if (!signal.aborted) setCheck(null)
      }
    }
    setCheck("loading")
    void refresh()
    const timer = window.setInterval(() => { if (!document.hidden) void refresh() }, 30000)
    window.addEventListener("focus", refresh)
    return () => {
      active?.abort()
      window.clearInterval(timer)
      window.removeEventListener("focus", refresh)
    }
  }, [attempt, order.id, order.display_id])
  const payment = check && check !== "loading" && check.id === attempt && check.orderId === order.id ? check : null
  const paid = payment?.status === "paid" && !payment.issue && !payment.refundPending && payment.refunded === 0
  const reason = check === "loading" ? "Status controleren…" : !payment ? "Betaling niet geverifieerd" :
    payment.refundPending ? "Terugbetaling in behandeling" :
    payment.refunded > 0 ? "Terugbetaling geregistreerd" : "Controleer de betaalstatus"
  return <div style={{flex:"2 0 210px", fontSize: 14, lineHeight:1.55}}>
    <strong role="status" style={{color:paid ? "#9de1b0" : "#ff9679"}}>
      {paid ? "Keuken · Testbetaling bevestigd" : "Keuken · Pauze"}
    </strong>
    <div>{paid ? "Alleen voor de proef · niet bereiden" : reason}</div>
    <a style={{display:"inline-block", textDecoration:"underline", textUnderlineOffset:3, marginTop:5}}
      href={"/app/betalingen?poging=" + encodeURIComponent(attempt)}>Bekijk testbetaling →</a>
  </div>
}

function Aanvraag({ data }: DetailWidgetProps<AdminOrder>) {
  const meta = data.metadata
  if (!meta?.rookgoed_request && !meta?.rookgoed_payment) return null
  const attempt = typeof meta.rookgoed_payment === "string" ? meta.rookgoed_payment : ""
  const day = new Date(String(meta.voorkeursdag) + "T12:00:00Z")
  return <section aria-label="Aanvraag bij rookgoed." style={{
    color: "#fff1db", background: "#191512", borderRadius: 12, padding: "18px 22px",
    display: "flex", flexWrap: "wrap", alignItems: "center", gap: "14px 28px",
  }}>
    <div style={{flex: "1 0 170px"}}>
      <div style={{fontWeight: 800, fontSize: 24, lineHeight: 1.15, letterSpacing: "-1.2px"}}>
        rookgoed<span style={{color:"#ff542e"}}>.</span>
      </div>
      <div style={{fontSize: 13, marginTop: 6}}>
        {attempt ? "Order" : "Aanvraag"} RG-{data.display_id} · {attempt ? "Testomgeving" : String(meta.omgeving)}
      </div>
    </div>
    <div style={{flex:"2 0 210px", fontSize: 14, lineHeight:1.55}}>
      <strong style={{color:"#ff9679"}}>Voorkeursdag</strong>
      <div>{Number.isFinite(day.getTime()) ? dutch.format(day) : "Nog af te stemmen"}</div>
    </div>
    {attempt ? <Keuken attempt={attempt} order={data}/> : <div style={{flex:"2 0 210px", fontSize: 14, lineHeight:1.55}}>
      <strong style={{color:"#ff9679"}}>Keuken · {String(meta.beoordeling)}</strong>
      <div>{String(meta.betaling)} · {String(meta.keuken)}</div>
    </div>}
  </section>
}

export const config = defineWidgetConfig({ zone: "order.details.before" })
export default Aanvraag
