export type Address = {
  guest: string
  email: string
  postcode: string
  houseNumber: string
  addition: string
  street: string
  town: string
  day: string
}

function clean(value: unknown, length: number, label: string): string {
  if (typeof value !== "string" || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}<>]/u.test(value)) {
    throw new Error("Controleer " + label + ".")
  }
  const normalized = value.trim().normalize("NFC").replace(/\s+/gu, " ")
  if (!normalized || normalized.length > length) throw new Error("Controleer " + label + ".")
  return normalized
}

function postalCode(value: unknown): string {
  const match = /^([1-9]\d{3}) ?([a-zA-Z]{2})$/.exec(clean(value, 7, "je postcode"))
  if (!match) throw new Error("Gebruik vier cijfers en twee letters, zoals 1234 AB.")
  return match[1] + " " + match[2].toUpperCase()
}

export function address(input: unknown): Address {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Vul je bezorggegevens in.")
  }
  const data = input as Partial<Record<keyof Address, unknown>>
  const guest = clean(data.guest, 70, "je naam")
  const email = clean(data.email, 254, "je e-mailadres")
  if (!/^[^\s@,;]+@[^\s@,;.]+(?:\.[^\s@,;.]+)+$/.test(email) || email.includes("..")) {
    throw new Error("Vul een geldig e-mailadres in.")
  }
  const postcode = postalCode(data.postcode)
  const houseNumber = clean(data.houseNumber, 6, "je huisnummer")
  if (!/^[1-9]\d{0,5}$/.test(houseNumber)) throw new Error("Vul een positief huisnummer in.")
  const addition = data.addition === undefined || data.addition === "" ? "" :
    clean(data.addition, 10, "de toevoeging")
  const street = clean(data.street, 90, "je straat")
  const town = clean(data.town, 90, "je woonplaats")
  const day = clean(data.day, 10, "je voorkeursdag")
  const date = new Date(day + "T12:00:00Z")
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
    throw new Error("Kies een geldige voorkeursdag.")
  }
  return { guest, email, postcode, houseNumber, addition, street, town, day }
}

const amsterdam = new Intl.DateTimeFormat("nl-NL", {
  timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", hourCycle: "h23"
})
const dayLabel = new Intl.DateTimeFormat("nl-NL", {
  timeZone: "Europe/Amsterdam", weekday: "long", day: "numeric", month: "long"
})
const configError = "We kunnen de bezorging nu niet berekenen. Probeer het later opnieuw."

function setting(key: string, fallback: number, max: number): number {
  const value = process.env[key]?.trim() ?? String(fallback)
  if (!/^\d+$/.test(value) || Number(value) > max) throw new Error(configError)
  return Number(value)
}

export function delivery(postcode: string, usage: Record<string, number>, now = new Date()) {
  const code = Number(postalCode(postcode).slice(0, 4))
  const ranges = (process.env.ROOK_POSTCODES ?? "1000-3999,5000-6999").split(",").map(entry => {
    const range = /^([1-9]\d{3})(?:-([1-9]\d{3}))?$/.exec(entry.trim())
    if (!range) throw new Error(configError)
    const from = Number(range[1]), to = Number(range[2] ?? range[1])
    if (from > to) throw new Error(configError)
    return { from, to }
  })
  if (!ranges.some(({from, to}) => from <= code && code <= to)) {
    throw new Error("We bezorgen nog niet op deze postcode.")
  }
  const weekdays = (process.env.ROOK_DAYS ?? "3,5,6").split(",").map(d => d.trim())
  if (weekdays.some(day => !/^[1-7]$/.test(day)) || !Number.isFinite(now.getTime())) {
    throw new Error(configError)
  }
  const cutoff = setting("ROOK_CUTOFF_HOUR", 14, 23)
  const lead = setting("ROOK_LEAD_DAYS", 2, 30)
  const capacity = setting("ROOK_DAY_CAPACITY", 50, Number.MAX_SAFE_INTEGER)
  const shipping = setting("ROOK_SHIPPING_CENTS", 695, Number.MAX_SAFE_INTEGER)

  // Bepaal eerst de dag en het uur in Amsterdam. Tel daarna kalenderdagen,
  // zodat de klokwissel in maart en oktober nooit een bezorgdag verschuift.
  const parts = Object.fromEntries(amsterdam.formatToParts(now).map(p => [p.type, Number(p.value)]))
  const start = lead + Number(parts.hour >= cutoff)
  const days: Array<{date: string, label: string}> = []
  for (let offset = start; offset <= 30 && days.length < 4; offset++) {
    const localDay = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + offset, 12))
    if (!weekdays.includes(String(localDay.getUTCDay() || 7))) continue
    const date = localDay.toISOString().slice(0, 10)
    if ((usage[date] ?? 0) >= capacity) continue
    days.push({date, label: dayLabel.format(localDay)})
  }
  if (!days.length) throw new Error("Alle bezorgdagen zijn vol. Probeer het later opnieuw.")
  return {days, shipping}
}
