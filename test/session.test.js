import test from 'node:test'
import assert from 'node:assert/strict'
import { createSession } from '../core/session.js'
import {
  calculate,
  local,
  safeUrl,
  tools,
  planSteps,
  classify,
  matchName,
  distance,
  parseConversation,
  routineTargets,
  sensitive,
  isCommonApp,
} from '../core/policy.js'
import { events, request } from '../core/providers.js'
const target = { kind: 'site', id: 'docs', name: 'Docs', url: 'https://example.org/' }
function decision(choice = 'launch', direct = 0.99, score = 0.97) {
  return {
    answers: {
      route: {
        type: 'choice',
        choice,
        confidence: score,
        probabilities: Object.fromEntries(
          ['launch', 'insert', 'plan', 'answer', 'other'].map((label) => [
            label,
            label === choice ? score : (1 - score) / 4,
          ]),
        ),
      },
      direct: { type: 'noul', noul: direct, confidence: Math.max(direct, 1 - direct) },
    },
  }
}
function setup(options = {}, responses = []) {
  const launches = [],
    calls = [],
    updates = [],
    keys = { Google: 'key-google', Groq: 'key-groq' }
  let saved
  const engine = createSession({
    read: () => ({ targets: [structuredClone(target)], cloud: true, ...options }),
    write: (v) => (saved = structuredClone(v)),
    info: () => ({ desktop: true, handsAvailable: true }),
    key: (k) => keys[k],
    setKey: (k, v) => (keys[k] = v),
    emit: (v) => updates.push(v),
    launch: (t) => launches.push(t),
    transport: async (url, { body, headers, signal }) => {
      calls.push({ url, body: JSON.parse(body), headers, signal })
      const r = responses.shift()
      if (!r) throw Error('Unexpected external call')
      return typeof r === 'function' ? r(signal) : r instanceof Response ? r : Response.json(r)
    },
  })
  return {
    ...engine,
    submit: (text, mode = 'Auto', x) => engine.invoke('submit', { text, mode, ...x }),
    launches,
    calls,
    updates,
    stored: () => saved,
  }
}
const googleResponse = () =>
  new Response(
    'data: {"candidates":[{"content":{"parts":[{"text":"x","thought":true},{"text":"hello"}]}}]}\n\ndata: {"candidates":[{"content":{"parts":[{"text":" world"}]},"finishReason":"STOP"}],"usageMetadata":{"totalTokenCount":25}}\n\n',
  )
const groqResponse = () =>
  new Response('data: {"choices":[{"delta":{"content":"ok"}}]}\r\n\r\ndata: [DONE]\n\n')
test('whole aliases work offline, never accept a prefix, negation or chained actions', async () => {
  const s = setup({ cloud: false })
  await s.submit(' OPEN    Docs ')
  for (const text of [
    'open Docs and Calculator',
    'please open Docs',
    'do not open Docs',
    'open Docs — actually no',
    'open Docs\nopen Docs',
    '“open Docs”',
  ])
    await assert.rejects(s.submit(text), /Local mode/)
  assert.deepEqual(s.launches, [target])
  assert.equal(s.calls.length, 0)
})
test('local tools evaluate without executing code', () => {
  assert.equal(local('open calculator', tools).id, 'calculator')
  assert.equal(local('Start a 5 minute timer', tools).seconds, 300)
  assert.equal(calculate('12.5 * (-3 + 4) / .5'), 25)
  assert.equal(calculate('3-2*3'), -3)
  for (const v of ['5/0', '1;alert(2)', '(2*4', '3.2.2', '1 1', '']) assert.throws(() => calculate(v))
})
test('only explicit safe grants and unique aliases', async () => {
  for (const url of [
    'javascript:alert(1)',
    'https://foo:bar@example.org',
    'http://example.org',
    'file:///private',
  ])
    assert.throws(() => safeUrl(url))
  const s = setup()
  for (const name of ['Docs', 'calculator', 'docs and more', 'not Docs', '!'])
    await assert.rejects(s.invoke('add', { name, url: target.url }))
  await s.invoke('add', { name: 'News', url: target.url })
  const id = s.status().targets.at(-1).id
  await s.invoke('remove', { id })
  assert(!s.status().targets.some((t) => t.id === id))
})
test('direct.noul is not confidence, ties and malformed distributions are not executable', () => {
  const invalid = decision()
  invalid.answers.route.probabilities.insert = 2
  for (const d of [
    decision('launch', 0.01),
    decision('launch', 0.99, 0.8),
    invalid,
    {},
    decision('other'),
  ])
    assert.throws(() => classify(d, 'Please open Docs', [target]))
  for (const text of ['Do not open Docs', 'Open Docs if it is Friday', 'Open Docs and Calculator'])
    assert.throws(() => classify(decision(), text, [target]))
  assert.equal(classify(decision('insert'), 'type: HELLO', [target]).text, 'HELLO')
})
test('decision sends only final text, cloud actions require single-use approval', async () => {
  const s = setup({}, [decision()])
  const { id } = await s.submit('Could you bring up Docs for me?')
  assert.equal(s.launches.length, 0)
  assert.equal(s.calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/decisions')
  assert.equal(s.calls[0].body.model, 'gemini-decision-1')
  assert(!JSON.stringify(s.calls[0].body).includes(target.url))
  await s.invoke('approve', { id })
  await assert.rejects(s.invoke('approve', { id }))
  assert.deepEqual(s.launches, [target])
})
test('approval expires and revocation or pause invalidates pending work', async (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  for (const op of ['cancel', 'pause', 'remove', 'expire']) {
    const s = setup({}, [decision()])
    const { id } = await s.submit('Launch Docs')
    if (op === 'expire') t.mock.timers.tick(30001)
    else await s.invoke(op, { id: 'docs', value: true })
    await assert.rejects(s.invoke('approve', { id }))
    assert.equal(s.launches.length, 0)
  }
})
test('plans restricted to approved ids, no arbitrary arguments or forward references', () => {
  const launch = { kind: 'launch', target_id: 'docs' }
  for (const steps of [
    [],
    [launch, launch, launch, launch],
    [{ ...launch, url: 'https://evil.com' }],
    [{ kind: 'launch', target_id: 'other' }],
    [{ kind: 'shell', text: 'open' }],
    [{ kind: 'insert', draft_index: 1 }],
    [{ kind: 'manual', instruction: 'stop' }, launch],
  ])
    assert.throws(() => planSteps({ version: 1, steps }, [target]))
})
test('compound request: exactly two calls, nonstreaming plan, no application paths leaked', async () => {
  const plan = {
    version: 1,
    steps: [
      { kind: 'launch', target_id: 'docs' },
      { kind: 'draft', text: 'Hi' },
      { kind: 'insert', draft_index: 1 },
    ],
  }
  const s = setup({ provider: 'Groq' }, [
    decision('plan', 0.01),
    { choices: [{ message: { content: JSON.stringify(plan) }, finish_reason: 'stop' }] },
  ])
  const result = await s.submit('Open docs and draft a greeting')
  assert.deepEqual(result.steps[2], { kind: 'copy', text: 'Hi' })
  assert.equal(s.calls.length, 2)
  assert.equal(s.calls[1].body.stream, false)
  assert(!JSON.stringify(s.calls[1].body).includes(target.url))
  assert.equal(s.launches.length, 0)
})
test('stream answers with explicit follow-up and usage, not thoughts', async () => {
  const s = setup({ provider: 'Google' }, [googleResponse(), googleResponse(), googleResponse()])
  const first = await s.submit('Sensitive conversation', 'Ask')
  assert.equal(first.text, 'hello world')
  assert.equal(s.status().activity[0].tokens, 25)
  await s.submit('Why?', 'Ask', { follow: true })
  assert.equal(s.calls[1].body.contents.length, 3)
  await s.invoke('clear')
  await s.submit('Again?', 'Ask', { follow: true })
  assert.equal(s.calls[2].body.contents.length, 1)
  assert(!JSON.stringify(s.stored()).includes('Sensitive conversation'))
  assert(!JSON.stringify(s.status()).includes('key-google'))
})
test('Google routing then Groq, Ask bypasses Decision, images never go to Groq', async () => {
  const s = setup({ provider: 'Groq' }, [
    decision('answer', 0.01),
    groqResponse(),
    groqResponse(),
    googleResponse(),
  ])
  await s.submit('Help me reason.')
  await s.submit('Reason', 'Deep')
  await s.submit('Explain', 'Auto', { image: 'data:image/jpeg;base64,YWJj' })
  assert.equal(s.calls.length, 4)
  assert.equal(s.calls[1].headers.Authorization, 'Bearer key-groq')
  assert.equal(s.calls[2].body.reasoning_effort, 'medium')
  assert.equal(s.calls[3].body.contents[0].parts[1].inlineData.data, 'YWJj')
  assert.equal(s.calls[3].headers['x-goog-api-key'], 'key-google')
})
test('no automatic retry or alternate provider on errors and limit enforced', async () => {
  const s = setup({ limit: 1 }, [new Response(null, { status: 429 })])
  await assert.rejects(s.submit('question'), /429/)
  await assert.rejects(s.submit('again'), /limit/)
  assert.equal(s.calls.length, 1)
})
test('late provider result cannot revive a cancelled action', async () => {
  const late = Promise.withResolvers(),
    s = setup({}, [() => late.promise])
  const pending = s.submit('Launch Docs')
  await s.submit('Open timer')
  late.resolve(Response.json(decision()))
  assert.deepEqual(await pending, { cancelled: true })
  assert.equal(s.launches.length, 0)
})
test('SSE split across UTF-8 boundaries and truncated response', async () => {
  const bytes = new TextEncoder().encode('data: {"test":"🚀"}\r\n\r\ndata: [DONE]\n')
  const chunks = Array.from(bytes, (n) => Uint8Array.of(n))
  assert.deepEqual(await Array.fromAsync(events(chunks)), [{ test: '🚀' }, null])
  const s = setup({ provider: 'Groq' }, [
    new Response('data: {"choices":[{"delta":{"content":"hello"}}]}\n'),
  ])
  await assert.rejects(s.submit('question', 'Ask'), /Incomplete/)
})
test('identical proposed launches are rejected and only one built-in tool can open per plan', () => {
  const launch = (target_id) => ({ kind: 'launch', target_id })
  assert.throws(() => planSteps({ version: 1, steps: [launch('docs'), launch('docs')] }, [target]))
  assert.throws(() => planSteps({ version: 1, steps: [launch('timer'), launch('note')] }, tools))
})
test('transient failure circuit opens without affecting offline commands', async () => {
  const s = setup(
    {},
    Array.from({ length: 3 }, () => new Response(null, { status: 503 })),
  )
  for (let n = 0; n < 3; n++) await assert.rejects(s.submit('question'), /503/)
  await assert.rejects(s.submit('question'), /temporarily paused/)
  assert.equal(s.calls.length, 3)
  assert.equal((await s.submit('open calculator')).tool, 'calculator')
})
test('local pause blocks calls, reset erases credentials and targets', async () => {
  const s = setup()
  await s.invoke('pause', { value: true })
  await assert.rejects(s.submit('Open Docs'), /paused/)
  const p = await s.invoke('reset')
  assert(!p.cloud && !p.keys.Google && !p.keys.Groq)
  assert.deepEqual(p.targets, tools)
})
test('do not send known secrets to providers', async () => {
  const s = setup()
  await assert.rejects(s.submit('gsk_' + 'x'.repeat(32), 'Ask'), /credentials/)
  assert.equal(s.calls.length, 0)
})
test('alias matching: aliases resolve, fuzzy corrects single typos, no prefix match', () => {
  const apps = [
    { id: 'chrome', name: 'Chrome', aliases: ['browser'], kind: 'app' },
    { id: 'calc', name: 'Calculator', aliases: ['calc'], kind: 'tool' },
  ]
  assert.equal(matchName('chrome', apps).id, 'chrome')
  assert.equal(matchName('browser', apps).id, 'chrome')
  assert.equal(matchName('Browser', apps).id, 'chrome')
  assert.equal(matchName('calc', apps).id, 'calc')
  assert.equal(matchName('calcualtor', apps).id, 'calc')
  assert.equal(matchName('chromee', apps).id, 'chrome')
  assert.equal(matchName('xyz', apps), undefined)
  assert.equal(matchName('c', apps), undefined)
  assert.equal(matchName('data', apps), undefined)
})
test('fuzzy distance handles transpositions and rejects distant strings', () => {
  assert.equal(distance('calculator', 'calculator'), 0)
  assert.equal(distance('calcualtor', 'calculator'), 2)
  assert.equal(distance('chrme', 'chrome'), 1)
  assert.equal(distance('docs', 'doc'), 1)
  assert.equal(distance('docs', 'data'), 3)
})
test('conversational alias creation works locally without API calls', async () => {
  const s = setup({ cloud: false })
  const r = await s.submit('when I say wiki, open Docs')
  assert.match(r.text, /Shortcut created/)
  assert.match(r.text, /wiki/)
  assert.equal(s.calls.length, 0)
  const r2 = await s.submit('open wiki')
  assert.equal(s.launches.length, 1)
  assert.equal(s.launches[0].id, target.id)
  assert.deepEqual(s.stored().targets[0].aliases, ['wiki'])
})
test('conversational site creation validates HTTPS and rejects unsafe URLs', async () => {
  const s = setup({ cloud: false })
  const r = await s.submit('remember that classroom is https://classroom.google.com')
  assert.match(r.text, /Website shortcut created/)
  assert.equal(s.status().targets.at(-1).name, 'classroom')
  await s.invoke('remove', { id: s.status().targets.at(-1).id })
  await assert.rejects(s.submit('remember that evil is http://bad.com'), /Local mode/)
  assert.equal(s.calls.length, 0)
})
test('conversational routine creation needs approved targets', async () => {
  const s = setup({ cloud: false })
  const r = await s.submit('when I say coding, open Docs and Calculator')
  assert.match(r.text, /Routine created/)
  assert.equal(s.status().routines.length, 1)
  assert.equal(s.status().routines[0].targetIds.length, 2)
  await assert.rejects(s.submit('when I say bad, open Docs and nonexistent'), /Local mode/)
})
test('routine trigger proposes all launches for single-use review', async () => {
  const s = setup({ cloud: false })
  await s.submit('when I say coding, open Docs and Calculator')
  const result = await s.submit('coding')
  assert.equal(result.steps.length, 2)
  assert.equal(result.steps[0].kind, 'launch')
  assert.equal(result.steps[1].kind, 'launch')
  assert.equal(s.launches.length, 0)
  await s.invoke('approve', { id: result.id })
  assert.equal(s.launches.length, 1)
  assert.equal(s.launches[0].name, 'Docs')
  assert.equal(s.calls.length, 0)
})
test('routine and alias operations validate names and limits', async () => {
  const s = setup()
  await s.invoke('alias', { id: 'docs', name: 'wiki' })
  const docs = s.status().targets.find((t) => t.id === 'docs')
  assert.deepEqual(docs.aliases, ['wiki'])
  await assert.rejects(s.invoke('alias', { id: 'docs', name: 'wiki' }), /already in use/)
  await assert.rejects(s.invoke('alias', { id: 'docs', name: 'open' }), /command words/)
  await assert.rejects(s.invoke('alias', { id: 'calculator', name: 'x' }), /custom app or site/)
  await s.invoke('removeAlias', { id: 'docs', name: 'wiki' })
  assert.equal(s.status().targets.find((t) => t.id === 'docs').aliases.length, 0)
  await s.invoke('routine', { name: 'work', actions: ['Docs', 'calculator'] })
  assert.equal(s.status().routines.length, 1)
  await assert.rejects(s.invoke('routine', { name: 'work', actions: ['Docs'] }), /at least two/)
  await s.invoke('removeRoutine', { id: s.status().routines[0].id })
  assert.equal(s.status().routines.length, 0)
})
test('removing a target also removes dependent routines', async () => {
  const s = setup()
  await s.invoke('routine', { name: 'work', actions: ['Docs', 'calculator'] })
  assert.equal(s.status().routines.length, 1)
  await s.invoke('remove', { id: 'docs' })
  assert.equal(s.status().routines.length, 0)
})
test('discovery returns candidates and onboard flag persists', async () => {
  const discovered = [{ name: 'Chrome', path: '/usr/bin/chrome' }]
  const engine = createSession({
    read: () => ({ cloud: false, onboarded: false }),
    write: () => {},
    info: () => ({}),
    key: () => null,
    setKey: () => {},
    emit: () => {},
    launch: () => {},
    discover: async () => discovered,
  })
  const apps = await engine.invoke('discover')
  assert.deepEqual(apps, [{ name: 'Chrome', path: '/usr/bin/chrome' }])
  await engine.invoke('onboard')
  assert.equal(engine.status().onboarded, true)
})
test('parseConversation extracts alias, routine and site intents', () => {
  assert.deepEqual(parseConversation('when i say music, open spotify'), {
    kind: 'alias',
    name: 'music',
    target: 'spotify',
  })
  assert.deepEqual(parseConversation('whenever i say coding, open vs code, github and spotify'), {
    kind: 'routine',
    name: 'coding',
    actions: ['vs code', 'github', 'spotify'],
  })
  assert.deepEqual(parseConversation('remember that classroom is https://classroom.google.com'), {
    kind: 'site',
    name: 'classroom',
    url: 'https://classroom.google.com/',
  })
  assert.equal(parseConversation('open calculator'), undefined)
  assert.equal(parseConversation('remember that evil is http://bad.com'), undefined)
})
test('sensitive content detection blocks passwords, cards and SSNs', () => {
  assert.equal(sensitive('my password is hunter2'), 'This text mentions a password.')
  assert.equal(sensitive('card number 4111 1111 1111 1111'), 'This text may contain card details.')
  assert.equal(sensitive('SSN 123-45-6789'), 'This text may contain a Social Security number.')
  assert.equal(sensitive('pin: 1234'), 'This text may contain a secret code.')
  assert.equal(sensitive('what is the weather'), null)
  assert.equal(sensitive('open calculator'), null)
  assert.equal(sensitive('explain quantum computing'), null)
})
test('auto-suggest offers one-click approval for common installed apps', async () => {
  const discovered = [{ name: 'Google Chrome', path: '/usr/bin/google-chrome' }]
  const engine = createSession({
    read: () => ({ cloud: false }),
    write: () => {},
    info: () => ({}),
    key: () => null,
    setKey: () => {},
    emit: () => {},
    launch: () => {},
    discover: async () => discovered,
  })
  // "open chrome" is a common app, not approved → should suggest
  const result = await engine.invoke('submit', { text: 'open chrome', mode: 'Auto' })
  assert.ok(result.suggest, 'should return a suggest object')
  assert.equal(result.suggest.name, 'chrome')
  assert.equal(result.suggest.path, '/usr/bin/google-chrome')
})
test('auto-suggest does not trigger for compound or negated commands', async () => {
  const engine = createSession({
    read: () => ({ cloud: false }),
    write: () => {},
    info: () => ({}),
    key: () => null,
    setKey: () => {},
    emit: () => {},
    launch: () => {},
    discover: async () => [{ name: 'Chrome', path: '/usr/bin/chrome' }],
  })
  for (const text of ['open chrome and firefox', 'do not open chrome', 'please open chrome'])
    await assert.rejects(engine.invoke('submit', { text, mode: 'Auto' }), /Local mode/)
})
test('quickApprove adds and immediately launches an app', async () => {
  const launches = []
  const engine = createSession({
    read: () => ({ cloud: false }),
    write: () => {},
    info: () => ({}),
    key: () => null,
    setKey: () => {},
    emit: () => {},
    launch: (t) => launches.push(t),
    pick: async (name, path) => ({ path, stamp: '1-2-3-4', kind: 'app' }),
  })
  const result = await engine.invoke('quickApprove', { name: 'Chrome', path: '/usr/bin/chrome' })
  assert.match(result.text, /Approved and launching Chrome/)
  assert.equal(launches.length, 1)
  assert.equal(engine.status().targets.find((t) => t.name === 'Chrome')?.kind, 'app')
})
test('common app registry includes popular apps', () => {
  assert.ok(isCommonApp('chrome'))
  assert.ok(isCommonApp('Google Chrome'))
  assert.ok(isCommonApp('spotify'))
  assert.ok(isCommonApp('vs code'))
  assert.ok(isCommonApp('notepad'))
  assert.ok(!isCommonApp('my custom app'))
  assert.ok(!isCommonApp('xyz random'))
})
test('sensitive content blocks provider calls in cloud mode', async () => {
  const s = setup({}, [googleResponse()])
  await assert.rejects(s.submit('my password is hunter2', 'Ask'), /password/)
  assert.equal(s.calls.length, 0)
})
const showResponse = () =>
  Response.json({
    candidates: [{
      content: { parts: [{ text: JSON.stringify({
        elements: [{
          label: 'Save button',
          description: 'Top-left of the toolbar, blue icon.',
          annotation: { type: 'ring', x: 120, y: 45, radius: 28 },
          confidence: 0.95,
          nextStep: 'Click the blue floppy disk icon to save.',
        }],
        summary: 'Save button found',
      }) }] },
      finishReason: 'STOP',
    }],
  })

test('Show me mode requires image and cloud, explains without acting', async () => {
  const s = setup({}, [showResponse()])
  await assert.rejects(s.submit('where is the save button', 'Show'), /Point at a screen/)
  assert.equal(s.calls.length, 0)
  const r = await s.submit('where is save', 'Show', { image: 'data:image/jpeg;base64,YWJj' })
  assert.ok(r.text.includes('Save button'))
  assert.equal(r.show, true)
  assert.equal(r.shapes.length, 1)
  assert.equal(r.shapes[0].type, 'ring')
  assert.equal(r.shapes[0].x, 120)
  assert.equal(r.summary, 'Save button found')
  // Show mode uses non-streaming generateContent (JSON), not streamGenerateContent.
  assert.equal(s.calls[0].url.includes('generateContent'), true)
  assert.equal(s.calls.length, 1)
})
test('master trust switch disables cloud, cancels and pauses', async () => {
  const s = setup({ cloud: true })
  await s.invoke('trust')
  const p = s.status()
  assert.equal(p.cloud, false)
  assert.equal(p.paused, true)
  await assert.rejects(s.submit('Open Docs'), /paused/)
  // After resuming, cloud is still off
  await s.invoke('pause', { value: false })
  await assert.rejects(s.submit('explain AI', 'Ask'), /Local mode/)
})
test('accessibility preferences persist and validate', async () => {
  const s = setup()
  await s.invoke('a11y', { contrast: true, textSize: 'large' })
  assert.equal(s.status().contrast, true)
  assert.equal(s.status().textSize, 'large')
  await s.invoke('a11y', { contrast: false, textSize: 'normal' })
  assert.equal(s.status().contrast, false)
  assert.equal(s.status().textSize, 'normal')
  await assert.rejects(s.invoke('a11y', { contrast: 'yes', textSize: 'normal' }), /Invalid/)
  await assert.rejects(s.invoke('a11y', { contrast: true, textSize: 'huge' }), /Invalid/)
})

// ── HANDS MODE TESTS ────────────────────────────────────────────
const handsResponse = () =>
  Response.json({
    candidates: [{
      content: { parts: [{ text: JSON.stringify({
        version: 1,
        actions: [
          { type: 'click', x: 100, y: 200 },
          { type: 'type', text: 'hello' },
          { type: 'key', combo: 'enter' },
        ],
        note: 'I will click the text box and type hello.',
      }) }] },
      finishReason: 'STOP',
    }],
  })

test('Hands mode requires an image', async () => {
  const s = setup({ cloud: true, provider: 'Google' }, [handsResponse()])
  await assert.rejects(s.submit('click the button', 'Hands'), /Capture the screen/)
})

test('Hands mode proposes actions for review from screenshot', async () => {
  const s = setup({ cloud: true, provider: 'Google' }, [handsResponse()])
  const r = await s.submit('type hello', 'Hands', { image: 'data:image/jpeg;base64,YWJj' })
  assert.equal(r.steps.length, 3)
  assert.equal(r.steps[0].kind, 'action')
  assert.equal(r.steps[0].type, 'click')
  assert.equal(r.steps[1].type, 'type')
  assert.equal(r.steps[1].text, 'hello')
  assert.equal(r.steps[2].type, 'key')
  assert.ok(r.id)
})

test('Hands mode requires cloud', async () => {
  const s = setup({ cloud: false, provider: 'Google' }, [handsResponse()])
  await assert.rejects(
    s.submit('type hello', 'Hands', { image: 'data:image/jpeg;base64,YWJj' }),
    /Local mode/,
  )
})

test('Hands mode with empty actions gives helpful message', async () => {
  const s = setup({ cloud: true, provider: 'Google' }, [
    Response.json({
    candidates: [{
      content: { parts: [{ text: JSON.stringify({
        version: 1, actions: [], note: 'Cannot identify target.',
      }) }] },
      finishReason: 'STOP',
    }],
  }),
  ])
  await assert.rejects(
    s.submit('do something', 'Hands', { image: 'data:image/jpeg;base64,YWJj' }),
    /Cannot identify target/,
  )
})

// ── VOICE / DICTATION SETTINGS TESTS ────────────────────────────
test('voice output and dictation settings persist and validate', async () => {
  const s = setup()
  await s.invoke('settings', {
    provider: 'Groq',
    cloud: false,
    limit: 50,
    shortcut: 'Control+Alt+Space',
    point: 'Control+Alt+P',
    talk: 'Control+Alt+V',
    voiceOutput: true,
    voiceRate: 1.2,
    voiceName: 'Samantha',
    hands: true,
    dictation: true,
    dictationShortcut: 'Super+Control+Space',
  })
  const st = s.status()
  assert.equal(st.voiceOutput, true)
  assert.equal(st.voiceRate, 1.2)
  assert.equal(st.voiceName, 'Samantha')
  assert.equal(st.hands, true)
  assert.equal(st.dictation, true)
  assert.equal(st.dictationShortcut, 'Super+Control+Space')
})

test('dictation defaults are off', async () => {
  const s = setup()
  const st = s.status()
  assert.equal(st.hands, false)
  assert.equal(st.dictation, false)
})

// ── System commands (quick voice commands without AI) ──────────
import { matchSystemCommand, matchRecallCommand } from '../core/policy.js'

test('system commands match tab management phrases', () => {
  assert.equal(local('new tab')?.system?.combo, 'ctrl+t')
  assert.equal(local('close the tab')?.system?.combo, 'ctrl+w')
  assert.equal(local('next tab')?.system?.combo, 'ctrl+tab')
  assert.equal(local('reopen tab')?.system?.combo, 'ctrl+shift+t')
})

test('system commands match window management phrases', () => {
  assert.equal(local('snap left')?.system?.combo, 'win+left')
  assert.equal(local('snap right')?.system?.combo, 'win+right')
  assert.equal(local('maximize')?.system?.combo, 'win+up')
  assert.equal(local('minimize')?.system?.combo, 'win+down')
})

test('system commands match volume and media phrases', () => {
  assert.equal(local('volume up')?.system?.combo, 'volume_up')
  assert.equal(local('mute')?.system?.combo, 'volume_mute')
  assert.equal(local('play')?.system?.combo, 'media_play_pause')
  assert.equal(local('next track')?.system?.combo, 'media_next')
})

test('system commands match screenshot and clipboard phrases', () => {
  assert.equal(local('screenshot')?.system?.combo, 'print_screen')
  assert.equal(local('copy')?.system?.combo, 'ctrl+c')
  assert.equal(local('paste')?.system?.combo, 'ctrl+v')
  assert.equal(local('undo')?.system?.combo, 'ctrl+z')
})

test('web search command builds a URL', () => {
  const r = local('search for cats and dogs')
  assert.ok(r?.system?.type === 'openUrl')
  assert.ok(r.system.url.includes('cats%20and%20dogs'))
})

test('non-command phrases return null from system matcher', () => {
  assert.equal(matchSystemCommand('what is the weather'), null)
  assert.equal(matchSystemCommand('tell me a joke'), null)
})

test('knot move-to-corner commands', () => {
  assert.equal(local('move to top-left')?.system?.type, 'moveKnot')
  assert.equal(local('move to top-right')?.system?.corner, 'top-right')
  assert.equal(local('move to bottom-left')?.system?.corner, 'bottom-left')
  assert.equal(local('move to bottom-right')?.system?.corner, 'bottom-right')
  assert.equal(local('move to center')?.system?.corner, 'center')
  assert.equal(local('move to centre')?.system?.corner, 'center')
})

// ── Recall commands ────────────────────────────────────────────
test('recall commands match search phrases', () => {
  assert.equal(local('where did I put budget')?.recall?.action, 'search')
  assert.equal(local('find file report')?.recall?.action, 'search')
  assert.equal(local('recall notes')?.recall?.action, 'search')
})

test('recall commands match index phrases', () => {
  assert.equal(local('index folder /home/user/docs')?.recall?.action, 'index')
  assert.equal(local('remember folder /work')?.recall?.action, 'index')
})

test('recall stats and clear commands', () => {
  assert.equal(local('what do you remember')?.recall?.action, 'stats')
  assert.equal(local('forget everything')?.recall?.action, 'clear')
})

// ── RecallIndex: indexing and search ────────────────────────────
test('RecallIndex indexes and searches file contents', async () => {
  const { RecallIndex } = await import('../core/recall.js')
  const idx = new RecallIndex()
  idx.addFile('/docs/budget.md', '# Budget\nQuarterly budget report with revenue and expenses.')
  idx.addFile('/docs/notes.txt', 'Meeting notes from Tuesday. Discussed the budget cut.')
  const results = idx.search('budget')
  assert.equal(results.length, 2)
  // Both files contain "budget" — the one with it in the title should rank high
  assert.ok(results[0].name === 'budget.md' || results[0].score >= results[1].score)
})

test('RecallIndex handles multi-word queries with ranking', async () => {
  const { RecallIndex } = await import('../core/recall.js')
  const idx = new RecallIndex()
  idx.addFile('/a.txt', 'revenue report')
  idx.addFile('/b.txt', 'revenue and expenses report with budget')
  idx.addFile('/c.txt', 'nothing relevant here')
  const results = idx.search('revenue report')
  assert.ok(results.length >= 2)
  // c.txt should not appear
  assert.ok(!results.find((r) => r.name === 'c.txt'))
})

test('RecallIndex serializes and deserializes', async () => {
  const { RecallIndex } = await import('../core/recall.js')
  const idx = new RecallIndex()
  idx.addFile('/test.md', 'hello world test content')
  const json = idx.toJSON()
  const restored = RecallIndex.fromJSON(json)
  assert.equal(restored.files.size, 1)
  const results = restored.search('hello')
  assert.equal(results.length, 1)
  assert.equal(results[0].name, 'test.md')
})

test('RecallIndex getStats reports counts', async () => {
  const { RecallIndex } = await import('../core/recall.js')
  const idx = new RecallIndex()
  idx.addFile('/a.txt', 'one two three')
  idx.addFile('/b.txt', 'four five six')
  const stats = idx.getStats()
  assert.equal(stats.files, 2)
  assert.ok(stats.words >= 6)
})

// ── Walkthrough system ─────────────────────────────────────────
test('Walkthrough creates steps and advances', async () => {
  const { Walkthrough } = await import('../core/walkthrough.js')
  const wt = new Walkthrough({ title: 'Test' })
  wt.addStep({ title: 'Step 1' })
  wt.addStep({ title: 'Step 2' })
  wt.addStep({ title: 'Step 3' })
  assert.equal(wt.steps.length, 3)
  assert.equal(wt.current()?.title, 'Step 1')
  const next = wt.next()
  assert.equal(next?.title, 'Step 2')
  assert.equal(wt.steps[0].done, true)
})

test('Walkthrough completes after all steps', async () => {
  const { Walkthrough } = await import('../core/walkthrough.js')
  const wt = new Walkthrough({ title: 'Test' })
  wt.addStep({ title: 'A' })
  wt.addStep({ title: 'B' })
  wt.next()
  const last = wt.next()
  assert.equal(last, null)
  assert.equal(wt.completed, true)
})

test('Walkthrough replay resets all steps', async () => {
  const { Walkthrough } = await import('../core/walkthrough.js')
  const wt = new Walkthrough({ title: 'Test' })
  wt.addStep({ title: 'A' })
  wt.addStep({ title: 'B' })
  wt.next()
  wt.next()
  assert.equal(wt.completed, true)
  wt.replay()
  assert.equal(wt.completed, false)
  assert.equal(wt.currentStep, 0)
  assert.equal(wt.steps[0].done, false)
})

test('Walkthrough checklist shows progress', async () => {
  const { Walkthrough } = await import('../core/walkthrough.js')
  const wt = new Walkthrough({ title: 'Test' })
  wt.addStep({ title: 'A' })
  wt.addStep({ title: 'B' })
  wt.addStep({ title: 'C' })
  wt.next()
  const list = wt.checklist()
  assert.equal(list.length, 3)
  assert.equal(list[0].done, true)
  assert.equal(list[1].current, true)
  assert.equal(list[2].done, false)
})

test('planToWalkthrough converts AI plan steps', async () => {
  const { planToWalkthrough } = await import('../core/walkthrough.js')
  const plan = {
    steps: [
      { kind: 'click', label: 'Submit button' },
      { kind: 'type', text: 'Hello world' },
      { kind: 'key', combo: 'ctrl+s' },
    ],
  }
  const wt = planToWalkthrough(plan, 'My task')
  assert.equal(wt.title, 'My task')
  assert.equal(wt.steps.length, 3)
  assert.ok(wt.steps[0].title.includes('Submit'))
  assert.ok(wt.steps[1].title.includes('Hello'))
  assert.ok(wt.steps[2].title.includes('ctrl+s'))
})

