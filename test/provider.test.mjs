import test from 'node:test'
import assert from 'node:assert/strict'
import { withProvider } from '../lib/provider.mjs'

const fake = 'mock-session'
const media = '72c33d12-e5ea-444a-bf10-ad850541c221'
const job = '6075fd17-ec33-490a-8195-9704399b2021'
const input = { prompt: 'Follow the brisket across the board.', mediaId: media, ratio: '16:9' }
const upload = 'https://storage.higgsfield.ai/start.png?token=simulated'
const video = 'https://cdn.higgsfield.ai/output.mp4'
const image = Buffer.from('89504e470d0a1a0a0000000d', 'hex')
const fail = { code: 'PROVIDER_ERROR', message: 'Higgsfield kon deze actie niet bevestigen.' }

// Stub the whole HTTP boundary, including the real SDK's MCP handshake. No live requests.
function mock(t, tools, putStatus = 200) {
  const calls = [], puts = [], requests = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const headers = new Headers(init.headers)
    requests.push({ url, init, headers })
    if (init.method === 'PUT') {
      puts.push({ url, init, headers })
      return new Response(null, { status: putStatus })
    }
    if (init.method === 'GET') return new Response(null, { status: 405 })
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    const rpc = JSON.parse(init.body)
    const reply = result => Response.json({ jsonrpc: '2.0', id: rpc.id, result }, {
      headers: { 'Mcp-Session-Id': 'studio-test' }
    })
    if (rpc.method === 'initialize') return reply({
      protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} },
      serverInfo: { name: 'local-stub', version: '1' }
    })
    if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 })
    assert.equal(rpc.method, 'tools/call')
    calls.push(rpc.params)
    const value = tools[rpc.params.name]
    if (!value) throw new Error('Unexpected tool call')
    const payload = typeof value === 'function' ? value(rpc.params.arguments) : value
    return reply(payload.content ? payload : { structuredContent: payload, content: [] })
  })
  return { calls, puts, requests }
}

const uploadResult = url => ({ uploads: [{ content_type: 'image/png', upload_url: url, media_id: media }] })
const quote = { cost: { credits: 45, credits_exact: 45.875 }, quote_ref: 'fixed-quote' }
const generation = { results: [{ id: job, type: 'video', model: 'seedance_2_0' }] }
const complete = { job_id: job, status: 'completed', type: 'video', result_url: video }

test('one session, fixed film settings, exact quote, PUT without credentials and matching video result', async t => {
  const { calls, puts, requests } = mock(t, {
    balance: { content: [{ type: 'text', text: '{"credits":187.5}' }] },
    media_upload: uploadResult(upload),
    media_confirm: { results: [{ media_id: media, status: 'confirmed' }] },
    estimate_video_cost: quote, generate_video: generation, jobs_wait: { jobs: [complete] }
  })
  const result = await withProvider(fake, async provider => {
    assert.equal(await provider.balance(), 187.5)
    assert.equal(await provider.upload(image, 'image/png'), media)
    assert.equal(await provider.quote({ ...input, model: 'other', count: 10 }), 45.875)
    assert.equal(await provider.generate(input), job)
    return provider.status(job)
  })
  assert.deepEqual(result, { status: 'completed', url: video })
  assert.deepEqual(calls.map(c => c.name), ['balance', 'media_upload', 'media_confirm',
    'estimate_video_cost', 'generate_video', 'jobs_wait'])
  assert.deepEqual(calls[3].arguments.params, {
    model: 'seedance_2_0', count: 1, duration: 4, resolution: '1080p', mode: 'std',
    aspect_ratio: '16:9', prompt: input.prompt + ' Silent video. No audio, music or dialogue.',
    medias: [{ role: 'start_image', value: media }]
  })
  assert.deepEqual(calls[4].arguments, { params: { ref: 'fixed-quote' } })
  assert.deepEqual(calls[5].arguments, { jobs: [{ index: 0, job_id: job }], timeout_seconds: 0 })
  assert.equal(puts.length, 1)
  assert.equal(puts[0].url, upload)
  assert.equal(puts[0].headers.has('Authorization'), false)
  assert.equal(puts[0].headers.get('Content-Type'), 'image/png')
  assert.deepEqual(puts[0].init.body, image)
  for (const { url, headers, init } of requests) {
    assert.equal(init.redirect, 'error')
    assert.ok(init.signal)
    if (init.method !== 'PUT') {
      assert.equal(url, 'https://mcp.higgsfield.ai/mcp')
      assert.equal(headers.get('Authorization'), 'Bearer ' + fake)
    }
  }
  assert.equal(requests.at(-1).init.method, 'DELETE')
})

test('only the exact delivery distribution can serve completed clips', async t => {
  const url='https://d8j0ntlcm91z4.cloudfront.net/test.mp4'
  const links=[url,'https://other.cloudfront.net/test.mp4']
  mock(t,{jobs_wait:()=>({jobs:[{...complete,result_url:links.shift()}]})})
  await withProvider(fake,async provider=>{
    assert.equal((await provider.status(job)).url,url)
    await assert.rejects(provider.status(job),fail)
  })
})
test('comparison only estimates prices and cannot authorize a render', async t => {
  const { calls } = mock(t, { estimate_video_cost: quote })
  await withProvider(fake, async provider => {
    const rows = await provider.compare(input)
    assert.equal(rows.length,9)
    assert.equal(rows[0].credits,45.875)
    await assert.rejects(provider.generate(input),fail)
  })
  assert.equal(calls.length,9)
  assert.ok(calls.every(c=>c.name==='estimate_video_cost'))
})
test('reject invalid inputs, unquoted or modified generation and duplicate submission', async t => {
  const { calls } = mock(t, { estimate_video_cost: { cost: quote.cost }, generate_video: generation })
  const portrait = { ...input, ratio: '9:16' }
  await withProvider(fake, async provider => {
    await assert.rejects(provider.status('not-a-job'), fail)
    await assert.rejects(provider.upload(image, 'image/jpeg'), fail)
    await assert.rejects(provider.upload(Buffer.alloc(12), 'image/png'), fail)
    await assert.rejects(provider.quote({ ...input, mediaId: 'https://example.com' }), fail)
    await assert.rejects(provider.quote({ ...input, prompt: 'https://example.com' }), fail)
    await assert.rejects(provider.quote({ ...input, ratio: '4:3' }), fail)
    await assert.rejects(provider.generate(input), fail)
    assert.equal(await provider.quote(portrait), 45.875)
    await assert.rejects(provider.generate(input), fail)
    assert.equal(await provider.generate(portrait), job)
    await assert.rejects(provider.generate(portrait), fail)
  })
  assert.equal(calls.length, 2)
  assert.equal(calls[0].arguments.params.aspect_ratio, '9:16')
  assert.equal(calls[0].arguments.params.duration,8)
  assert.equal(calls[0].arguments.params.resolution,'720p')
  assert.deepEqual(calls[0].arguments, calls[1].arguments)
})

test('reject redirects, untrusted upload URLs and mismatched completed jobs', async t => {
  const queue = ['https://higgsfield.ai.example.org/path', 'https://a.example.org/path',
    'http://cdn.higgsfield.ai/upload', 'https://a@cdn.higgsfield.ai/upload',
    'https://cdn.higgsfield.ai:8443/path', upload]
  const wrong = [{ ...complete, job_id: media }, { ...complete, result_url: 'https://attacker.example/file.mp4' }]
  const { puts, calls } = mock(t, {
    media_upload: () => uploadResult(queue.shift()), jobs_wait: () => ({ jobs: [wrong.shift()] })
  }, 307)
  await withProvider(fake, async provider => {
    for (let i = 0; i < 6; i++) await assert.rejects(provider.upload(image, 'image/png'), fail)
    for (let i = 0; i < 2; i++) await assert.rejects(provider.status(job), fail)
  })
  assert.equal(puts.length, 1)
  assert.equal(calls.some(c => c.name === 'media_confirm'), false)
})

test('refuse adjustments, missing precise prices and unknown payment state, hide provider errors', async t => {
  const responses = [{...quote, adjustments: { duration: { used: 5 } }}, {cost: { credits: 44 }},
    {cost: {credits_exact: -5}}, quote]
  const { calls } = mock(t, {
    estimate_video_cost: () => responses.shift(),
    balance: { error: 'Authorization: Bearer mock-session' },
    generate_video: () => { throw new Error('Token was mock-session') }
  })
  await withProvider(fake, async provider => {
    await assert.rejects(provider.balance(), fail)
    for (let i = 0; i < 3; i++) await assert.rejects(provider.quote(input), fail)
    await provider.quote(input)
    await assert.rejects(provider.generate(input), fail)
    await assert.rejects(provider.generate(input), fail)
  })
  assert.equal(calls.filter(c => c.name === 'generate_video').length, 1)
})

test('pending and blocked statuses do not expose media, terminal errors are not retried', async t => {
  const states = ['queued', 'in_progress', 'nsfw', 'failed', 'ip_detected', 'canceled']
  mock(t, { jobs_wait: () => ({jobs: [{ ...complete, status: states.shift() }]}) })
  await withProvider(fake, async p => {
    for (let i = 0; i < 6; i++) assert.deepEqual(await p.status(job), { status: i < 2 ? 'pending' : 'failed' })
  })
})

test('presigned storage uploads require an explicit pin, even with a branded bucket name', async t => {
  const storage = 'https://higgsfield-not-owned.s3.eu-west-1.amazonaws.com/x?X-Amz-Signature=fake'
  const { puts } = mock(t, { media_upload: uploadResult(storage) })
  await withProvider(fake, async p => {
    await assert.rejects(p.upload(image, 'image/png'), fail)
  })
  assert.equal(puts.length, 0)
})
