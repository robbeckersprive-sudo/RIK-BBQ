import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

// Server-only adapter. No caller-supplied tool name, URL, model or billing flags.
const endpoint = 'https://mcp.higgsfield.ai/mcp'
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i
const model = 'seedance_2_0'
const mimeExtensions = new Map([
  ['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/webp', 'webp']
])
const terminal = new Set(['failed', 'canceled', 'nsfw', 'ip_detected'])
const waiting = new Set(['pending', 'waiting', 'queued', 'dna', 'script', 'visuals',
  'vision', 'flow', 'in_progress', 'ip_detect'])

function failure() {
  const error = new Error('Higgsfield kon deze actie niet bevestigen.')
  error.code = 'PROVIDER_ERROR'
  return error
}

function requireValid(value) {
  if (!value) throw failure()
}

function mediaUrl(value, upload = false) {
  requireValid(typeof value === 'string' && value.length < 8192 && !/[\s\\]/.test(value))
  const url = new URL(value)
  requireValid(url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    !url.hash && url.pathname.length > 1)
  // Only provider-controlled hosts. Never widen this to arbitrary storage/CDN tenants.
  const owned = url.hostname.endsWith('.higgsfield.ai')
  const bucket = upload && url.hostname === process.env.HIGGSFIELD_UPLOAD_HOST &&
    /^[a-z0-9-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/.test(url.hostname) &&
    url.searchParams.has('X-Amz-Signature')
  const delivery = !upload && url.hostname === 'd8j0ntlcm91z4.cloudfront.net'
  requireValid(owned || bucket || delivery)
  return url.href
}

function unpack(reply) {
  requireValid(!reply.isError)
  let value = reply.structuredContent
  if (!value) {
    const text = reply.content?.find(part => part.type === 'text')?.text
    requireValid(text && text.length <= 512 * 1024)
    value = JSON.parse(text)
  }
  requireValid(value && !value.error && !value.unlim_choice && !Object.keys(value.adjustments || {}).length)
  return value
}

function image(bytes, mime) {
  requireValid(bytes instanceof Uint8Array && bytes.length >= 12 && bytes.length <= 12 * 1024 * 1024)
  const header = Buffer.from(bytes.subarray(0, 12))
  const ext = mimeExtensions.get(mime)
  requireValid((ext === 'jpg' && header.toString('hex', 0, 3) === 'ffd8ff') ||
    (ext === 'png' && header.toString('hex', 0, 8) === '89504e470d0a1a0a') ||
    (ext === 'webp' && header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8) === 'WEBP'))
  return ext
}

function videoParams({ prompt, ratio, mediaId }) {
  requireValid(typeof mediaId === 'string' && uuid.test(mediaId))
  requireValid(typeof prompt === 'string' && prompt.trim() && prompt.length <= 4000 &&
    !/(?:https?|file|data|ftp):|:\/\//i.test(prompt))
  requireValid(ratio === '16:9' || ratio === '9:16')
  // Seedance has no reliable generate_audio switch. Also strip audio in the final encode.
  return {
    model, count: 1, duration: ratio==='16:9'?4:8, resolution: ratio==='16:9'?'1080p':'720p', mode: 'std', aspect_ratio: ratio,
    prompt: prompt.trim() + ' Silent video. No audio, music or dialogue.',
    medias: [{ role: 'start_image', value: mediaId }]
  }
}

function createProvider(client, active) {
  let requests = 0
  let submitted = false
  const quotes = new Map()
  const call = async (name, args) => {
    requireValid(active() && ++requests <= 16)
    return unpack(await client.callTool({ name, arguments: args }, undefined, { timeout: 25000 }))
  }
  // SDK and storage fetch errors may include response bodies or signed URLs.
  const safe = fn => async (...args) => {
    try { return await fn(...args) } catch (e) {
      if (e?.code==='PROVIDER_ERROR') throw e
      throw failure()
    }
  }
  return Object.freeze({
    balance: safe(async () => {
      const { credits } = await call('balance', {})
      requireValid(Number.isFinite(credits) && credits >= 0)
      return credits
    }),

    upload: safe(async (bytes, mime) => {
      const ext = image(bytes, mime)
      const { uploads } = await call('media_upload', {
        filename: 'vuurpost-start.' + ext, content_type: mime, method: 'upload_url'
      })
      requireValid(uploads?.length === 1)
      const slot = uploads[0]
      requireValid(slot.content_type === mime && typeof slot.media_id === 'string' && uuid.test(slot.media_id))
      const response = await fetch(mediaUrl(slot.upload_url, true), {
        method: 'PUT', body: bytes, headers: { 'content-type': mime },
        credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(25000)
      })
      await response.body?.cancel()
      requireValid(response.status === 200)
      const { results } = await call('media_confirm', { type: 'image', media_id: slot.media_id })
      requireValid(results?.length === 1 && results[0].media_id === slot.media_id &&
        /^(confirmed|completed|success|ready|ok|uploaded)$/i.test(results[0].status))
      return slot.media_id
    }),

    // Informational estimates only. Never retain a generation reference.
    compare: safe(async input => {
      const base = videoParams(input)
      const rows = []
      for (const [resolution,duration,mode] of [
        ['1080p',4,'std'],['1080p',5,'std'],['720p',8,'std'],['720p',7,'std'],
        ['720p',6,'std'],['720p',5,'std'],['720p',4,'std'],['720p',8,'fast'],['720p',6,'fast']
      ]) {
        const params = {...base,resolution,duration,mode}
        let credits = null
        try {
          const result = await call('estimate_video_cost', {params})
          const value = result.cost?.credits_exact
          if (Number.isFinite(value) && value>=0) credits=value
        } catch { /* No extrapolation for an unsupported preset. */ }
        rows.push({resolution,duration,mode,credits})
      }
      return rows
    }),
    quote: safe(async input => {
      const params = videoParams(input)
      const key = JSON.stringify(params)
      quotes.delete(key)
      const { cost, quote_ref } = await call('estimate_video_cost', { params })
      requireValid(Number.isFinite(cost?.credits_exact) && cost.credits_exact >= 0)
      if (quote_ref != null) requireValid(typeof quote_ref === 'string' && quote_ref.length > 0 && quote_ref.length <= 2048)
      quotes.set(key, quote_ref)
      return cost.credits_exact
    }),

    generate: safe(async input => {
      const params = videoParams(input)
      const key = JSON.stringify(params)
      requireValid(!submitted && quotes.has(key))
      submitted = true // An ambiguous timeout must not be automatically retried.
      const ref = quotes.get(key)
      const { results } = await call('generate_video', { params: ref ? { ref } : params })
      requireValid(results?.length === 1 && results[0].type === 'video' &&
        typeof results[0].id === 'string' && uuid.test(results[0].id))
      return results[0].id
    }),

    status: safe(async jobId => {
      requireValid(typeof jobId === 'string' && uuid.test(jobId))
      const { jobs } = await call('jobs_wait', { jobs: [{ index: 0, job_id: jobId }], timeout_seconds: 0 })
      requireValid(jobs?.length === 1 && jobs[0].job_id === jobId)
      const job = jobs[0]
      if (terminal.has(job.status)) return { status: 'failed' }
      if (job.status === 'lookup_failed') return { status: job.retryable === true ? 'pending' : 'failed' }
      if (waiting.has(job.status)) return { status: 'pending' }
      requireValid(job.status === 'completed' && (!job.type || job.type === 'video') && !job.error)
      try {
        return { status: 'completed', url: mediaUrl(job.result_url) }
      } catch {
        const error=failure()
        const host=URL.parse(job.result_url)?.hostname
        error.resultHost=host && /^[a-z0-9.-]{1,180}$/.test(host) ? host : 'onbekend'
        throw error
      }
    })
  })
}

export async function withProvider(token, callback) {
  requireValid(typeof token === 'string' && token.length <= 16384 && /^[\x21-\x7e]+$/.test(token))
  let active = true
  let requests = 0
  const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
    fetch: async (target, init = {}) => {
      requireValid(String(target) === endpoint && ++requests <= 24)
      const headers = new Headers(init.headers)
      headers.set('Authorization', 'Bearer ' + token)
      const deadline = AbortSignal.timeout(25000)
      const signal = init.signal ? AbortSignal.any([init.signal, deadline]) : deadline
      return fetch(endpoint, { ...init, headers, signal, credentials: 'omit', redirect: 'error' })
    },
    reconnectionOptions: { initialReconnectionDelay: 1000, maxReconnectionDelay: 1000, reconnectionDelayGrowFactor: 1, maxRetries: 0 }
  })
  const client = new Client({ name: 'vuurpost-filmstudio', version: '1.0.0' })
  try {
    try { await client.connect(transport, { timeout: 15000 }) } catch { throw failure() }
    return await callback(createProvider(client, () => active))
  } finally {
    active = false
    if (transport.sessionId) await transport.terminateSession().catch(() => {})
    await client.close().catch(() => {})
  }
}
