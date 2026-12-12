import { describe, it, expect, vi } from 'vitest'
import {
  agentFailure,
  parseAgentAction,
  runAgent,
  readAgentOptions,
  type AgentStep,
  requestedRuntime,
  desktopWriteRequested,
  desktopWriteCompletion,
  fileIntent,
  fileWriteCompletion,
  missingOperationInput,
  hostResultEvidence,
  runtimeCompletion,
  needsLocalEvidence,
} from '../../app/utils/agent'
import { parseTitle, titleDue, titleMessages } from '../../app/utils/titles'
import type { Conversation } from '../../app/utils/chat'
function fixture() {
  return {
    question: 'Check 2 + 3',
    recent: '',
    options: { maxSteps: 4, javascript: true },
    web: false,
    library: false,
    steps: [] as AgentStep[],
    sources: [],
    cancelled: () => false,
    status: () => {},
    plan: vi.fn(),
    execute: vi.fn(),
  }
}
describe('bounded local agent', () => {
  it('preserves real runtime output rather than asking the model to rewrite hashes or paths', () => {
    const output = hostResultEvidence({
      ok: true,
      runtime: 'python',
      executedAt: 'test',
      phases: [
        {
          phase: 'run',
          result: {
            stdout: 'actual-digest\n```\n<path>\n',
            stderr: '',
            exitCode: 0,
            timedOut: false,
            cancelled: false,
            outputLimited: false,
          },
        },
      ],
    })
    const step: AgentStep = {
      id: 's',
      tool: 'python',
      status: 'done',
      input: 'real code',
      output: JSON.stringify(output),
      startedAt: 0,
    }
    expect(runtimeCompletion([step])).toContain('````text\nactual-digest\n```\n<path>\n````')
    const bounded = hostResultEvidence({
      ok: true,
      runtime: 'python',
      executedAt: 'test',
      phases: [
        {
          phase: 'run',
          result: {
            stdout: '"\\'.repeat(8000),
            stderr: 'warning'.repeat(1000),
            exitCode: 0,
            timedOut: false,
            cancelled: false,
            outputLimited: false,
          },
        },
      ],
    })
    expect(JSON.stringify(bounded).length).toBeLessThan(8000)
    expect(bounded.outputTruncated).toBe(true)
    expect(JSON.parse(JSON.stringify(bounded)).stdout.length).toBeGreaterThan(0)
  })
  it('normalizes common file-tool names and parameter casing without enabling unknown tools', () => {
    expect(
      parseAgentAction(JSON.stringify({ name: 'read_file', arguments: { path: 'Documents/a.md' } }))
        .tool,
    ).toBe('file_read')
    const edit = parseAgentAction(
      JSON.stringify({
        tool: 'edit_file',
        read_id: 'native-id',
        old_text: 'red',
        new_text: 'blue',
      }),
    )
    expect(edit.readId).toBe('native-id')
    expect(edit.oldText).toBe('red')
    expect(edit.newText).toBe('blue')
    expect(() =>
      parseAgentAction('{"name":"delete_file","arguments":{"path":"Documents/a.md"}}'),
    ).toThrow()
  })
  it('routes reads, listings, edits, other formats and follow-ups as file tasks', () => {
    expect(fileIntent('Read C:\\Work\\notes.md')).toBe('read')
    expect(fileIntent('List files in Documents/Project')).toBe('list')
    expect(fileIntent('Edit the note.txt file on Desktop')).toBe('edit')
    expect(fileIntent('Append a line to it', 'assistant: Updated C:\\Work\\notes.md')).toBe('edit')
    expect(fileIntent('Write a Python script to read a file')).toBeNull()
  })
  it('requires an actual read before editing and produces a verified edit receipt', async () => {
    const f = {
      ...fixture(),
      question: 'Edit C:\\Work\\notes.md to replace red with blue',
      options: { maxSteps: 4, javascript: true, host: true },
    }
    f.plan
      .mockResolvedValueOnce(
        JSON.stringify({ tool: 'file_edit', readId: 'guessed', oldText: 'red', newText: 'blue' }),
      )
      .mockResolvedValueOnce(JSON.stringify({ tool: 'file_read', path: 'C:/Work/notes.md' }))
      .mockResolvedValue(
        JSON.stringify({ tool: 'file_edit', readId: 'real-read', oldText: 'red', newText: 'blue' }),
      )
    f.execute
      .mockResolvedValueOnce({
        ok: true,
        output: JSON.stringify({
          readId: 'real-read',
          path: 'C:/Work/notes.md',
          content: 'Color: red',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        output: JSON.stringify({
          operation: 'edit',
          path: 'C:/Work/notes.md',
          verified: true,
          backupPath: 'backup.bak',
        }),
      })
    await runAgent(f)
    expect(f.execute).toHaveBeenCalledTimes(2)
    expect(f.steps[0]?.status).toBe('error')
    expect(agentFailure(f.question, f.steps)).toBeNull()
    expect(fileWriteCompletion(f.steps)).toContain('Original backup')
  })
  it('uses general file creation for Markdown on Desktop and paths elsewhere', async () => {
    for (const question of [
      'Create config.json on Desktop',
      'Create notes.md in Documents/Project',
    ]) {
      const f = { ...fixture(), question, options: { maxSteps: 4, javascript: true, host: true } }
      f.plan.mockResolvedValue(
        JSON.stringify({
          tool: 'file_write',
          path: 'Documents/Project/notes.md',
          content: '# Note',
        }),
      )
      f.execute.mockResolvedValue({
        ok: true,
        output: JSON.stringify({
          operation: 'create',
          path: 'Documents/Project/notes.md',
          verified: true,
        }),
      })
      await runAgent(f)
      expect(f.plan.mock.calls[0]?.[0][0].content).toContain('native file tools')
      expect(f.execute).toHaveBeenCalledTimes(1)
      expect(agentFailure(question, f.steps)).toBeNull()
    }
  })
  it('does not allow a read request to write files or use JavaScript as file evidence', async () => {
    const f = {
      ...fixture(),
      question: 'Read C:/Work/notes.md',
      options: { maxSteps: 4, javascript: true, host: true },
    }
    f.plan
      .mockResolvedValueOnce(
        JSON.stringify({ tool: 'file_write', path: 'C:/Work/notes.md', content: 'changed' }),
      )
      .mockResolvedValueOnce(JSON.stringify({ tool: 'javascript', code: 'return "file read"' }))
      .mockResolvedValue('{"tool":"finish"}')
    await runAgent(f)
    expect(f.execute).not.toHaveBeenCalled()
    expect(agentFailure(f.question, f.steps)).toContain('No file read')
  })
  it('withholds success when a file read succeeds but the requested edit fails', () => {
    const steps: AgentStep[] = [
      {
        id: 'r',
        tool: 'file_read',
        status: 'done',
        input: 'path',
        output: 'read content',
        startedAt: 1,
      },
      {
        id: 'e',
        tool: 'file_edit',
        status: 'error',
        input: 'edit',
        output: 'The file changed after the preview.',
        startedAt: 1,
      },
    ]
    expect(agentFailure('Update C:/Work/note.txt', steps)).toContain('changed after the preview')
    expect(fileWriteCompletion(steps)).toBeNull()
    expect(agentFailure('Change that to blue', steps)).toContain('No saved file change')
    expect(() =>
      parseAgentAction('{"tool":"file_read","path":"Documents/a.txt","startLine":0}'),
    ).toThrow()
  })
  it('recognizes Desktop writes without a programming language, but not explanations or script requests', () => {
    expect(desktopWriteRequested('can you try to write something in txt file in my desktop')).toBe(
      true,
    )
    expect(desktopWriteRequested('Save a text note on my Desktop')).toBe(true)
    expect(desktopWriteRequested('Why can you not write a txt file on Desktop?')).toBe(false)
    expect(desktopWriteRequested('Write a Python script to save a file on Desktop')).toBe(false)
  })
  it('routes a natural Desktop request to the native file action and refuses simulated JavaScript writes', async () => {
    const f = {
      ...fixture(),
      question: 'can you try to write something in txt file in my desktop',
      options: { maxSteps: 4, javascript: true, host: true },
    }
    f.plan
      .mockResolvedValueOnce(
        JSON.stringify({ tool: 'javascript', code: 'return "cannot write to desktop"' }),
      )
      .mockResolvedValue(
        JSON.stringify({ tool: 'desktop_write', filename: 'note.txt', content: 'Hello' }),
      )
    f.execute.mockResolvedValue({
      ok: true,
      output: JSON.stringify({
        verified: true,
        filename: 'note.txt',
        path: 'C:\\RedirectedDesktop\\note.txt',
        bytes: 5,
      }),
    })
    const result = await runAgent(f)
    expect(result.limited).toBe(false)
    expect(f.execute).toHaveBeenCalledTimes(1)
    expect(f.execute.mock.calls[0]?.[0].tool).toBe('desktop_write')
    expect(agentFailure(f.question, f.steps)).toBeNull()
    expect(desktopWriteCompletion(f.steps)).toContain('C:\\RedirectedDesktop\\note.txt')
    expect(f.plan.mock.calls[0]?.[0][0].content).toContain('native tool resolves the real Desktop')
  })
  it('never treats unrelated JavaScript success as successful Desktop file creation', () => {
    const steps: AgentStep[] = [
      {
        id: 'js',
        tool: 'javascript',
        status: 'done',
        input: 'return true',
        output: 'true',
        startedAt: 1,
      },
      {
        id: 'py',
        tool: 'python',
        status: 'error',
        input: 'write file',
        output: 'runtime blocked',
        startedAt: 1,
      },
    ]
    expect(agentFailure('Write a txt file on my Desktop', steps)).toContain('did not create')
    expect(desktopWriteCompletion(steps)).toBeNull()
    expect(
      desktopWriteCompletion([
        {
          ...steps[0]!,
          tool: 'desktop_write',
          output: JSON.stringify({
            verified: false,
            path: 'pretend.txt',
            filename: 'pretend.txt',
            bytes: 5,
          }),
        },
      ]),
    ).toBeNull()
  })
  it('stops after a cancelled Desktop preview and enforces the host-actions switch', async () => {
    const f = {
      ...fixture(),
      question: 'Write a txt file on my Desktop',
      options: { maxSteps: 4, javascript: true, host: true },
    }
    f.plan.mockResolvedValue(
      JSON.stringify({ tool: 'desktop_write', filename: 'note.txt', content: 'Hello' }),
    )
    f.execute.mockResolvedValue({
      ok: false,
      halt: true,
      output: 'File creation was cancelled. Nothing was written.',
    })
    await runAgent(f)
    expect(f.plan).toHaveBeenCalledTimes(1)
    expect(agentFailure(f.question, f.steps)).toContain('cancelled')
    const disabled = { ...fixture(), question: f.question }
    await runAgent(disabled)
    expect(disabled.execute).not.toHaveBeenCalled()
    expect(agentFailure(disabled.question, disabled.steps)).toContain('disabled')
  })
  it('stops repeating an identical failed action and keeps its actual error', async () => {
    const f = {
      ...fixture(),
      question: 'Write a txt file on my Desktop',
      options: { maxSteps: 4, javascript: true, host: true },
    }
    f.plan.mockResolvedValue(
      JSON.stringify({ tool: 'desktop_write', filename: 'note.txt', content: 'Hello' }),
    )
    f.execute.mockRejectedValue(new Error('note.txt already exists'))
    expect((await runAgent(f)).limited).toBe(false)
    expect(f.steps).toHaveLength(1)
    expect(f.execute).toHaveBeenCalledTimes(1)
    expect(agentFailure(f.question, f.steps)).toContain('already exists')
    expect(() =>
      parseAgentAction('{"tool":"desktop_write","filename":"a.txt","content":2}'),
    ).toThrow()
  })
  it('detects explicit runtime requests without treating explanations as executions', () => {
    expect(requestedRuntime('Use Rust and assert to compute 37 * 19.')).toBe('rust')
    expect(requestedRuntime('Please calculate 37 * 19 in Python.')).toBe('python')
    expect(requestedRuntime('Run Node.js to check it')).toBe('node')
    expect(requestedRuntime('Use C++ and assert')).toBe('c++')
    expect(requestedRuntime('Explain Rust ownership and Python imports.')).toBeNull()
    expect(requestedRuntime('Explain how to use Rust.')).toBeNull()
    expect(requestedRuntime('Can you use Python to validate 37 * 19?')).toBe('python')
    expect(requestedRuntime('Generate hash using python')).toBe('python')
    expect(requestedRuntime('Find projects using Python')).toBe('python')
    expect(requestedRuntime('Scan my entire PC for Rust projects')).toBeNull()
  })
  it('allows automatic Python selection for host automation without a language command', async () => {
    const f = {
      ...fixture(),
      question: 'Scan my entire PC and look for Rust projects',
      options: { maxSteps: 4, javascript: true, host: true },
      availableRuntimes: ['python', 'rust'],
    }
    f.plan
      .mockResolvedValueOnce(
        JSON.stringify({ tool: 'project_search', projectType: 'rust', path: 'pc' }),
      )
      .mockResolvedValue('{"tool":"finish"}')
    f.execute.mockResolvedValue({
      output: '{"matches":["D:/Work/app/Cargo.toml"],"partial":true}',
      ok: true,
    })
    await runAgent(f)
    expect(f.execute).toHaveBeenCalledTimes(1)
    expect(f.execute.mock.calls[0][0].tool).toBe('python')
    expect(agentFailure(f.question, f.steps)).toBeNull()
  })
  it('lets the model answer knowledge and personal recall directly without tool activity', async () => {
    for (const question of [
      'What is my name?',
      'Explain Rust borrowing',
      'Write a friendly greeting',
    ]) {
      const f = { ...fixture(), question }
      f.plan.mockResolvedValue('{"tool":"finish"}')
      await runAgent(f)
      expect(f.execute).not.toHaveBeenCalled()
      expect(f.steps).toHaveLength(0)
      expect(f.plan.mock.calls[0][0][0].content).toContain('Decide whether the user needs')
    }
  })
  it('routes direct answers and missing inputs before generating programs', async () => {
    const f = {
      ...fixture(),
      question: 'Convert a temperature',
      options: { maxSteps: 4, javascript: true, host: true },
      availableRuntimes: ['python'],
    }
    f.plan.mockResolvedValue('{"route":"clarify","question":"What text should I hash?"}')
    const result = await runAgent(f)
    expect(result.clarification).toBe('What text should I hash?')
    expect(f.steps).toHaveLength(0)
    expect(f.execute).not.toHaveBeenCalled()
    expect(agentFailure(f.question, f.steps)).toBeNull()
    f.plan.mockResolvedValue('{"route":"answer"}')
    await runAgent({ ...f, question: 'What is my name?' })
    expect(f.execute).not.toHaveBeenCalled()
  })
  it('does not let a generated hash program invent sample input', () => {
    expect(missingOperationInput('Generate hash using python')).toContain('What text or file')
    expect(missingOperationInput('Generate SHA256 hash of "orbit" using python')).toBeNull()
    expect(missingOperationInput('Generate hash using Python of "orbit"')).toBeNull()
    expect(missingOperationInput('Hash hello using Python')).toBeNull()
    expect(missingOperationInput('Explain Python hashing')).toBeNull()
    expect(missingOperationInput('Generate a random hash using Python')).toBeNull()
    expect(missingOperationInput('Hash it using Python', 'user: the text is orbit')).toBeNull()
  })
  it('requires actual local evidence for device discovery while leaving explanations to the model', () => {
    expect(needsLocalEvidence('Can you scan my entire PC and look for Rust projects?')).toBe(true)
    expect(needsLocalEvidence('Find Rust projects under D:/Workspace')).toBe(true)
    expect(needsLocalEvidence('How do I scan my entire PC?')).toBe(false)
    expect(needsLocalEvidence('What is my name?')).toBe(false)
  })
  it('rejects a substituted runtime before execution and runs the requested Rust', async () => {
    const f = {
      ...fixture(),
      question: 'Use Rust and assert to compute 37 * 19.',
      options: { maxSteps: 4, javascript: true, host: true },
      availableRuntimes: ['rust'],
    }
    f.plan
      .mockResolvedValueOnce('{"tool":"javascript","code":"return 703"}')
      .mockResolvedValueOnce(
        JSON.stringify({
          tool: 'rust',
          code: 'fn main(){let a=37;let b=19;let n=a*b;assert_eq!(n/b,a);println!("{n}");}',
        }),
      )
      .mockResolvedValue('{"tool":"finish"}')
    f.execute.mockResolvedValue({ output: 'rust run: exitCode 0, stdout 703', ok: true })
    await runAgent(f)
    expect(f.execute).toHaveBeenCalledTimes(1)
    expect(f.execute.mock.calls[0]?.[0].tool).toBe('rust')
    expect(f.steps[0]?.output).toContain('substituting javascript is forbidden')
    expect(agentFailure(f.question, f.steps)).toBeNull()
    expect(
      agentFailure(f.question, [{ ...f.steps[0]!, tool: 'javascript', status: 'done' }]),
    ).toContain('could not complete')
  })
  it.each(['python', 'node'])(
    'supports %s through the actual executor and stops on declined approval',
    async (runtime) => {
      const f = {
        ...fixture(),
        question: `Use ${runtime} to calculate 37 * 19`,
        options: { maxSteps: 4, javascript: true, host: true },
        availableRuntimes: [runtime],
      }
      f.plan.mockResolvedValue(
        JSON.stringify({ tool: runtime, code: 'source reviewed by the user' }),
      )
      f.execute.mockResolvedValue({
        output: 'Approval cancelled; code did not run',
        ok: false,
        halt: true,
      })
      const result = await runAgent(f)
      expect(f.execute).toHaveBeenCalledTimes(1)
      expect(f.plan).toHaveBeenCalledTimes(1)
      expect(result.limited).toBe(false)
      expect(f.steps[0]?.status).toBe('error')
    },
  )
  it('explains unavailable and unsupported languages without invoking a fallback', async () => {
    for (const language of ['Rust', 'Python', 'Go', 'C++']) {
      const f = { ...fixture(), question: `Use ${language} to calculate 37 * 19` }
      await runAgent(f)
      expect(f.plan).not.toHaveBeenCalled()
      expect(f.execute).not.toHaveBeenCalled()
      expect(agentFailure(f.question, f.steps)).toMatch(/unavailable|not supported/)
    }
  })
  it('finishes from real evidence when the planner repeats a successful program', async () => {
    const f = {
      ...fixture(),
      question: 'Use Rust to calculate 37 * 19',
      options: { maxSteps: 4, javascript: true, host: true },
      availableRuntimes: ['rust'],
    }
    f.plan.mockResolvedValue(
      JSON.stringify({ tool: 'rust', code: 'fn main(){println!("{}",37*19);}' }),
    )
    f.execute.mockResolvedValue({ output: 'exitCode 0, stdout 703', ok: true })
    expect((await runAgent(f)).limited).toBe(false)
    expect(f.steps).toHaveLength(1)
    expect(f.execute).toHaveBeenCalledTimes(1)
    expect(f.plan).toHaveBeenCalledTimes(2)
  })
  it('withholds claimed validation when the requested tool did not succeed', () => {
    const failed: AgentStep[] = [
      {
        id: 's',
        tool: 'javascript',
        status: 'error',
        input: 'assert(false)',
        output: 'failed',
        startedAt: 1,
      },
    ]
    expect(agentFailure('Use JavaScript and assert', failed)).toContain('could not complete')
    expect(agentFailure('Explain the history of JavaScript.', [])).toBeNull()
    expect(
      agentFailure('Use JavaScript and assert', [
        { ...failed[0]!, status: 'done', assertionsPassed: 1 },
      ]),
    ).toBeNull()
  })
  it('rejects unknown tools and malformed arguments', () => {
    expect(parseAgentAction('{"tool":"finish","content":{"answer":"from context"}}')).toEqual({
      tool: 'finish',
    })
    expect(() => parseAgentAction('{"tool":"shell","code":"whoami"}')).toThrow()
    expect(() => parseAgentAction('{"tool":"javascript"}')).toThrow()
    expect(readAgentOptions('{"maxSteps":100}').maxSteps).toBe(4)
  })
  it('never executes disabled tools or a saved location absent from the question', async () => {
    const f = fixture()
    f.plan
      .mockResolvedValueOnce('{"tool":"web_search"}')
      .mockResolvedValueOnce('{"tool":"weather","city":"Private city"}')
      .mockResolvedValue('{"tool":"finish"}')
    await runAgent(f)
    expect(f.execute).not.toHaveBeenCalled()
    expect(f.steps.every((s) => s.status === 'error')).toBe(true)
  })
  it('records failed code and a corrected check using actual executor results', async () => {
    const f = fixture()
    f.plan
      .mockResolvedValueOnce('{"tool":"javascript","code":"assert(false)"}')
      .mockResolvedValueOnce('{"tool":"javascript","code":"assert(2+3===5);return 5"}')
      .mockResolvedValue('{"tool":"finish"}')
    f.execute
      .mockResolvedValueOnce({ output: 'assertion failed', ok: false })
      .mockResolvedValueOnce({ output: 'result 5', ok: true, assertionsPassed: 1 })
    const result = await runAgent(f)
    expect(f.steps.map((s) => s.status)).toEqual(['error', 'done'])
    expect(f.steps[1]?.assertionsPassed).toBe(1)
    expect(result.limited).toBe(false)
    expect(result.evidence).toContain('result 5')
  })
  it('bounds repeated tool calls and stops before executing after cancellation', async () => {
    const f = fixture()
    f.options.maxSteps = 2
    f.plan.mockResolvedValue('{"tool":"clock"}')
    f.execute.mockResolvedValue({ output: 'now' })
    expect((await runAgent(f)).limited).toBe(true)
    expect(f.execute).toHaveBeenCalledTimes(1)
    const stopped = fixture()
    let cancel = false
    stopped.cancelled = () => cancel
    stopped.plan.mockImplementation(async () => {
      cancel = true
      return '{"tool":"host_info"}'
    })
    await runAgent(stopped)
    expect(stopped.execute).not.toHaveBeenCalled()
  })
})
describe('automatic topic titles', () => {
  const c: Conversation = {
    id: 'c',
    title: 'Long first question',
    createdAt: 1,
    messages: [
      { id: 'u', role: 'user', content: 'Plan an observatory.' },
      { id: 'a', role: 'assistant', content: 'A telescope and a dome.', state: 'complete' },
    ],
  }
  it('uses a topic title, refreshes later, and preserves manual names', () => {
    expect(titleDue(c)).toBe(true)
    expect(titleDue({ ...c, titleUserCount: 1 })).toBe(false)
    expect(titleDue({ ...c, titleOrigin: 'manual' })).toBe(false)
    expect(
      titleDue({
        ...c,
        titleUserCount: 1,
        messages: [
          ...c.messages,
          { id: 'u2', role: 'user', content: 'Now compare lenses' },
          { id: 'u3', role: 'user', content: 'What about mirrors?' },
        ],
      }),
    ).toBe(true)
    expect(titleMessages(c)[1]?.content).toContain('telescope')
  })
  it('accepts bounded JSON titles and rejects invalid or identifier-shaped output', () => {
    expect(parseTitle('{"title":"Planning a Home Observatory"}')).toBe(
      'Planning a Home Observatory',
    )
    expect(parseTitle('random prose')).toBeNull()
    expect(parseTitle('{"title":"New conversation"}')).toBeNull()
    expect(parseTitle(JSON.stringify({ title: 'a'.repeat(40) }))).toBeNull()
  })
})
