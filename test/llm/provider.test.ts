import {createServer, type IncomingMessage} from 'node:http'
import type {AddressInfo} from 'node:net'

import {afterAll, beforeAll, describe, expect, it} from 'vitest'

import {
  commandProvider,
  httpProvider,
  selectProvider,
} from '../../src/llm/provider.ts'

const requests: {
  headers: IncomingMessage['headers']
  body: unknown
  url?: string
}[] = []
let status = 200
const HELLO = {choices: [{message: {content: 'hello'}}]}
let reply: unknown = HELLO
let base = ''
const server = createServer((req, res) => {
  let raw = ''
  req.on('data', (chunk) => (raw += chunk))
  req.on('end', () => {
    requests.push({
      headers: req.headers,
      body: JSON.parse(raw),
      ...(req.url ? {url: req.url} : {}),
    })
    res.statusCode = status
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify(reply))
  })
})

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/`
})
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())))

describe('httpProvider', () => {
  it('posts an OpenAI-compatible chat completion', async () => {
    requests.length = 0
    status = 200
    const text = await httpProvider({
      baseUrl: base,
      model: 'gpt-x',
      apiKey: 'sk-1',
    }).complete('sys', 'usr')
    expect(text).toBe('hello')
    expect(requests[0]?.url).toBe('/v1/chat/completions')
    expect(requests[0]?.headers.authorization).toBe('Bearer sk-1')
    expect(requests[0]?.body).toEqual({
      model: 'gpt-x',
      messages: [
        {role: 'system', content: 'sys'},
        {role: 'user', content: 'usr'},
      ],
      max_tokens: 16000,
    })
  })

  it('asks for the output tokens it is given, and names no limit for 0', async () => {
    requests.length = 0
    status = 200
    await httpProvider({baseUrl: base, model: 'm', maxTokens: 1234}).complete(
      's',
      'u',
    )
    expect(requests[0]?.body).toMatchObject({max_tokens: 1234})
    // 0 leaves the limit to the endpoint: some models refuse the field.
    await httpProvider({baseUrl: base, model: 'm', maxTokens: 0}).complete(
      's',
      'u',
    )
    expect(requests[1]?.body).not.toHaveProperty('max_tokens')
    await selectProvider({
      baseUrl: base,
      model: 'm',
      maxTokens: 2000,
    })?.complete('s', 'u')
    expect(requests[2]?.body).toMatchObject({max_tokens: 2000})
  })

  it('takes only a whole number of output tokens', () => {
    // Digits enough to read as Infinity would go out as `"max_tokens": null`.
    for (const maxTokens of [Number('9'.repeat(400)), Number.NaN, -1, 1.5]) {
      expect(() =>
        httpProvider({baseUrl: base, model: 'm', maxTokens}),
      ).toThrow('llm-max-tokens must be a whole number')
      expect(() =>
        selectProvider({baseUrl: base, model: 'm', maxTokens}),
      ).toThrow('llm-max-tokens must be a whole number')
    }
    for (const maxTokens of [0, 1234, undefined])
      expect(() =>
        httpProvider({
          baseUrl: base,
          model: 'm',
          ...(maxTokens === undefined ? {} : {maxTokens}),
        }),
      ).not.toThrow()
  })

  it('throws when the answer was cut at the output token limit', async () => {
    status = 200
    reply = {
      choices: [
        {
          message: {content: '{"verdict":"safe","head'},
          finish_reason: 'length',
        },
      ],
      usage: {completion_tokens: 4096},
    }
    try {
      await expect(
        httpProvider({baseUrl: base, model: 'm'}).complete('s', 'u'),
      ).rejects.toThrow(
        'LLM answer was cut at the output token limit after 4096 tokens (max_tokens sent: 16000)',
      )
      await expect(
        httpProvider({baseUrl: base, model: 'm', maxTokens: 0}).complete(
          's',
          'u',
        ),
      ).rejects.toThrow('after 4096 tokens (max_tokens sent: none)')
      // An endpoint that does not count the tokens still says the answer was cut.
      reply = {choices: [{message: {content: '{'}, finish_reason: 'length'}]}
      await expect(
        httpProvider({baseUrl: base, model: 'm'}).complete('s', 'u'),
      ).rejects.toThrow(
        'LLM answer was cut at the output token limit (max_tokens sent: 16000)',
      )
      reply = {choices: [{message: {content: 'whole'}, finish_reason: 'stop'}]}
      expect(
        await httpProvider({baseUrl: base, model: 'm'}).complete('s', 'u'),
      ).toBe('whole')
    } finally {
      reply = HELLO
    }
  })

  it('omits the authorization header without a key and throws on errors', async () => {
    requests.length = 0
    status = 200
    await httpProvider({baseUrl: base, model: 'm'}).complete('s', 'u')
    expect(requests[0]?.headers.authorization).toBeUndefined()
    status = 500
    await expect(
      httpProvider({baseUrl: base, model: 'm'}).complete('s', 'u'),
    ).rejects.toThrow(/500/)
  })
})

describe('commandProvider', () => {
  it('passes the prompt on stdin', async () => {
    expect(await commandProvider({command: 'cat'}).complete('sys', 'usr')).toBe(
      'sys\n\nusr',
    )
  })

  it('runs in an empty temporary directory', async () => {
    const out = await commandProvider({command: 'pwd; ls -A | wc -l'}).complete(
      '',
      '',
    )
    const [dir, count] = out.trim().split('\n')
    expect(dir).toContain('bumplens-llm-')
    expect(count?.trim()).toBe('0')
  })

  it('throws when the command fails', async () => {
    await expect(
      commandProvider({command: 'exit 3'}).complete('', ''),
    ).rejects.toThrow(/exited 3/)
  })
})

describe('provider ids', () => {
  it('tell apart commands that share a first word and models on one endpoint', () => {
    const a = commandProvider({command: "claude -p --model a --tools ''"})
    const b = commandProvider({command: "claude -p --model b --tools ''"})
    expect(a.label).toBe(b.label)
    expect(a.id).not.toBe(b.id)
    const base = 'https://llm.example.com/v1'
    expect(httpProvider({baseUrl: base, model: 'x'}).id).not.toBe(
      httpProvider({baseUrl: base, model: 'y'}).id,
    )
  })
})

describe('selectProvider', () => {
  it('prefers the command, then HTTP, else none', () => {
    expect(
      selectProvider({command: 'claude -p', baseUrl: base, model: 'm'})?.label,
    ).toBe('claude')
    expect(selectProvider({baseUrl: base, model: 'm'})?.label).toBe('m')
    expect(selectProvider({baseUrl: base})).toBeNull()
  })
})
