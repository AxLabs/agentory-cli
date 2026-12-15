import type { WizardAnswers } from "../wizard.js";
import { hasFeature, isSolanaChain } from "../wizard.js";
import { CHAINS, type X402Provider } from "../config.js";
import { SOLANA_CHAINS } from "../config-solana.js";

function getX402Network(answers: WizardAnswers): string {
    if (isSolanaChain(answers.chain)) {
        return SOLANA_CHAINS[answers.chain as keyof typeof SOLANA_CHAINS].x402Network;
    }
    return CHAINS[answers.chain as keyof typeof CHAINS].x402Network;
}

function getX402Provider(answers: WizardAnswers): X402Provider | null {
    if (isSolanaChain(answers.chain)) {
        return "payai";
    }
    const chainConfig = CHAINS[answers.chain as keyof typeof CHAINS];
    return (answers.x402Provider ?? chainConfig.x402DefaultProvider ?? chainConfig.x402Providers?.[0]) ?? null;
}

function getFacilitatorUrl(answers: WizardAnswers, provider: X402Provider | null): string {
    if (provider === "4mica") {
        return "https://x402.4mica.xyz";
    }
    if (isSolanaChain(answers.chain)) {
        // Solana uses PayAI facilitator
        return "https://facilitator.payai.network";
    }
    const chainConfig = CHAINS[answers.chain as keyof typeof CHAINS];
    return chainConfig.facilitatorUrl || "https://facilitator.payai.network";
}

interface UsdcConfig {
    address: string;
    name: string;
    version: string;
}

function getUsdcConfig(answers: WizardAnswers): UsdcConfig | null {
    if (isSolanaChain(answers.chain)) {
        return null; // Solana handles USDC differently
    }
    const chainConfig = CHAINS[answers.chain as keyof typeof CHAINS];
    if (!chainConfig.usdcAddress) return null;
    return {
        address: chainConfig.usdcAddress,
        name: (chainConfig as any).usdcName || "USD Coin",
        version: (chainConfig as any).usdcVersion || "2",
    };
}

export function generateA2AServer(answers: WizardAnswers): string {
    const isSolana = isSolanaChain(answers.chain);
    const x402Network = hasFeature(answers, "x402") ? getX402Network(answers) : "";
    const x402Provider = hasFeature(answers, "x402") ? getX402Provider(answers) : null;
    const resolvedProvider = x402Provider ?? "payai";
    const facilitatorUrl = hasFeature(answers, "x402")
        ? getFacilitatorUrl(answers, x402Provider)
        : "";
    const usdcConfig =
        hasFeature(answers, "x402") && resolvedProvider === "payai" ? getUsdcConfig(answers) : null;

    // x402 v2 imports - @x402/evm for EVM chains, @x402/svm for Solana
    const x402SchemePackage = isSolana ? "@x402/svm" : "@x402/evm";
    const x402SchemeClass = isSolana ? "ExactSvmScheme" : "ExactEvmScheme";
    const x402Import = hasFeature(answers, "x402")
        ? resolvedProvider === "4mica"
            ? `import { paymentMiddlewareFromConfig } from '@4mica/x402/server/express';`
            : `import { paymentMiddleware, x402ResourceServer } from '@x402/express';
import { HTTPFacilitatorClient } from '@x402/core/server';
import { ${x402SchemeClass} } from '${x402SchemePackage}/exact/server';`
        : "";

    const streamingImport = answers.a2aStreaming
        ? `import { generateResponse, isLlmConfigured, streamResponse, type AgentMessage } from './agent.js';`
        : `import { generateResponse, isLlmConfigured, type AgentMessage } from './agent.js';`;

    // Determine which facilitator is being used for the comment
    const facilitatorComment =
        resolvedProvider === "4mica" ? "4mica facilitator" : "PayAI facilitator (Base, Polygon)";

    // Generate custom USDC parser if needed (for networks without SDK defaults)
    const customUsdcParser =
        resolvedProvider !== "payai"
            ? ""
            : usdcConfig
        ? `
// Custom USDC configuration for this network (not in SDK defaults)
const USDC_ADDRESS = '${usdcConfig.address}';
const USDC_NAME = '${usdcConfig.name}';
const USDC_VERSION = '${usdcConfig.version}';
const USDC_DECIMALS = 6;

// Create scheme with custom USDC parser including EIP-712 domain params
const evmScheme = new ${x402SchemeClass}();
evmScheme.registerMoneyParser(async (amount) => {
  // Convert dollar amount to USDC units (6 decimals)
  const units = Math.floor(amount * Math.pow(10, USDC_DECIMALS));
  return {
    amount: units.toString(),
    asset: USDC_ADDRESS,
    extra: {
      name: USDC_NAME,
      version: USDC_VERSION,
    },
  };
});
`
        : `
// Create scheme (using SDK default USDC address)
const evmScheme = new ${x402SchemeClass}();
`;

    const x402Setup = hasFeature(answers, "x402")
        ? resolvedProvider === "4mica"
            ? `
// x402 v2 payment middleware - protects the /a2a endpoint
// Facilitator: ${facilitatorComment}
const PAYEE_ADDRESS = process.env.X402_PAYEE_ADDRESS || '${answers.agentWallet}';
const X402_NETWORK = '${x402Network}'; // CAIP-2 EVM network
const X402_TAB_ENDPOINT =
  process.env.X402_TAB_ENDPOINT || \`http://localhost:\${process.env.PORT || 3000}/x402/tab\`;

app.use(
  paymentMiddlewareFromConfig(
    {
      'POST /a2a': {
        accepts: {
          scheme: '4mica-credit',
          price: process.env.X402_PRICE || '$0.001',
          network: X402_NETWORK,
          payTo: PAYEE_ADDRESS,
        },
        description: '${answers.agentDescription.replace(/'/g, "\\'")}',
        mimeType: 'application/json',
      },
    },
    {
      advertisedEndpoint: X402_TAB_ENDPOINT,
    },
  ),
);
`
            : `
// x402 v2 payment middleware - protects the /a2a endpoint
// Facilitator: ${facilitatorComment}
const PAYEE_ADDRESS = process.env.X402_PAYEE_ADDRESS || '${answers.agentWallet}';
const X402_NETWORK = '${x402Network}'; // CAIP-2 ${isSolana ? "Solana" : "EVM"} network

// Create facilitator client
const facilitatorClient = new HTTPFacilitatorClient({
  url: '${facilitatorUrl}',
});
${customUsdcParser}
// Register ${isSolana ? "SVM" : "EVM"} scheme for payment verification
const x402Server = new x402ResourceServer(facilitatorClient)
  .register(X402_NETWORK, evmScheme);

app.use(
  paymentMiddleware(
  {
    'POST /a2a': {
        accepts: [
          {
            scheme: 'exact',
      price: process.env.X402_PRICE || '$0.001',
            network: X402_NETWORK,
            payTo: PAYEE_ADDRESS,
          },
        ],
        description: '${answers.agentDescription.replace(/'/g, "\\'")}',
        mimeType: 'application/json',
    },
  },
    x402Server,
  ),
);
`
        : "";

    const llmStreamingCall = answers.a2aStreaming
        ? `
// ============================================================================
// message/stream (Server-Sent Events)
// ============================================================================

/**
 * Handle message/stream: run the agent and stream A2A v0.3 events over SSE.
 *
 * Each SSE \`data:\` line is a complete JSON-RPC response whose result is, in order:
 * 1. the Task (state 'submitted')
 * 2. a TaskStatusUpdateEvent (state 'working')
 * 3. TaskArtifactUpdateEvents carrying the reply text in chunks (append, lastChunk)
 * 4. a final TaskStatusUpdateEvent (state 'completed' or 'failed', final: true)
 */
async function handleMessageStream(params: unknown, id: JsonRpcId, res: Response) {
  // Validate before switching to SSE so bad params get a plain JSON-RPC error.
  const { contextId, taskId, userText, userMessage } = parseSendParams(params);
  const history = conversationHistory.get(contextId) || [];

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  let clientGone = false;
  res.on('close', () => {
    clientGone = true;
  });
  const send = (result: unknown) => {
    if (!clientGone) res.write(\`data: \${JSON.stringify({ jsonrpc: '2.0', id, result })}\\n\\n\`);
  };

  const task: Task = {
    kind: 'task',
    id: taskId,
    contextId,
    status: { state: 'submitted', timestamp: now() },
    history: [userMessage],
    artifacts: [],
  };
  tasks.set(taskId, task);
  send(task);

  task.status = { state: 'working', timestamp: now() };
  send(statusUpdate(task, false));

  const artifactId = uuidv4();
  let chunksSent = 0;
  const sendChunk = (text: string, lastChunk: boolean) => {
    send({
      kind: 'artifact-update',
      taskId,
      contextId,
      artifact: { artifactId, name: 'response', parts: [{ kind: 'text', text }] },
      append: chunksSent > 0,
      lastChunk,
    });
    chunksSent++;
  };

  try {
    let fullResponse = '';
    // Hold one chunk back so the last one can be marked lastChunk: true.
    let pending: string | null = null;
    for await (const chunk of streamResponse(userText, history)) {
      if (clientGone || isCanceled(task)) break;
      fullResponse += chunk;
      if (pending !== null) sendChunk(pending, false);
      pending = chunk;
    }

    if (!isCanceled(task)) {
      if (pending !== null) sendChunk(pending, true);
      rememberTurn(contextId, history, userText, fullResponse);
      completeTask(task, fullResponse, artifactId);
    }
  } catch (error) {
    failTask(task, error);
  }

  send(statusUpdate(task, true));
  res.end();
}

function statusUpdate(task: Task, final: boolean) {
  return {
    kind: 'status-update' as const,
    taskId: task.id,
    contextId: task.contextId,
    status: task.status,
    final,
  };
}
`
        : "";

    return `/**
 * A2A (Agent-to-Agent) Server
 *
 * Implements the JSON-RPC transport of the A2A protocol v0.3.
 * Spec: https://a2a-protocol.org/v0.3.0/specification/
 *
 * Endpoints:
 * - GET  /.well-known/agent-card.json  → Agent discovery card
 * - POST /a2a                          → JSON-RPC 2.0 endpoint
 *
 * Supported methods:
 * - message/send   → Send a message; returns a completed (or failed) Task${
     answers.a2aStreaming ? "\n * - message/stream → Send a message; streams Task updates as Server-Sent Events" : ""
 }
 * - tasks/get      → Get a previous task by id
 * - tasks/cancel   → Cancel a running task
 *
 * Set PUBLIC_URL (for example https://agent.example.org) when the server is
 * reachable at a public address: the served agent card then points there.
 */

import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'node:fs/promises';
import { v4 as uuidv4 } from 'uuid';
${streamingImport}
${x402Import}

const app = express();
app.use(express.json());

// Answer malformed JSON bodies with a JSON-RPC parse error instead of an HTML page.
app.use((err: any, _req: Request, res: Response, next: NextFunction) => {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  next(err);
});

// Resolve agent card path once for reliability across runtimes.
const agentCardUrl = new URL('../.well-known/agent-card.json', import.meta.url);

const PORT = process.env.PORT || 3000;

// ============================================================================
// A2A v0.3 Types
// https://a2a-protocol.org/v0.3.0/specification/
// ============================================================================

type TaskState =
  | 'submitted'
  | 'working'
  | 'input-required'
  | 'completed'
  | 'canceled'
  | 'failed'
  | 'rejected'
  | 'auth-required'
  | 'unknown';

interface TextPart {
  kind: 'text';
  text: string;
  metadata?: Record<string, unknown>;
}

type Part =
  | TextPart
  | { kind: 'file'; file: Record<string, unknown>; metadata?: Record<string, unknown> }
  | { kind: 'data'; data: Record<string, unknown>; metadata?: Record<string, unknown> };

interface Message {
  kind: 'message';
  messageId: string;
  role: 'user' | 'agent';
  parts: Part[];
  contextId?: string;
  taskId?: string;
  referenceTaskIds?: string[];
  metadata?: Record<string, unknown>;
}

interface TaskStatus {
  state: TaskState;
  message?: Message;
  timestamp?: string;
}

interface Artifact {
  artifactId: string;
  name?: string;
  description?: string;
  parts: Part[];
}

interface Task {
  kind: 'task';
  id: string;
  contextId: string;
  status: TaskStatus;
  history?: Message[];
  artifacts?: Artifact[];
  metadata?: Record<string, unknown>;
}

type JsonRpcId = string | number | null;

/** JSON-RPC error codes used by A2A v0.3 */
const ErrorCode = {
  InvalidRequest: -32600,
  MethodNotFound: -32601,
  InvalidParams: -32602,
  Internal: -32603,
  TaskNotFound: -32001,
  TaskNotCancelable: -32002,
} as const;

class A2AError extends Error {
  constructor(public code: number, message: string) {
    super(message);
  }
}

// ============================================================================
// In-Memory Storage
// In production, replace with a database (Redis, PostgreSQL, etc.)
// ============================================================================

/** Task storage: every message/send creates one task */
const tasks = new Map<string, Task>();

/**
 * Conversation history storage - maintains context across messages
 * Messages that share a contextId share conversation history
 */
const conversationHistory = new Map<string, AgentMessage[]>();

const TERMINAL_STATES: TaskState[] = ['completed', 'canceled', 'failed', 'rejected'];

// ============================================================================
// Helpers
// ============================================================================

function now(): string {
  return new Date().toISOString();
}

/**
 * Read the text out of incoming message parts.
 * A2A v0.3 marks parts with \`kind: 'text'\`; older clients send \`type: 'text'\`.
 */
function extractText(parts: unknown): string {
  if (!Array.isArray(parts)) return '';
  return parts
    .filter((p: any) => p && (p.kind === 'text' || p.type === 'text') && typeof p.text === 'string' && p.text)
    .map((p: any) => p.text as string)
    .join('\\n');
}

function agentMessage(text: string, contextId: string, taskId: string): Message {
  return {
    kind: 'message',
    messageId: uuidv4(),
    role: 'agent',
    parts: [{ kind: 'text', text }],
    contextId,
    taskId,
  };
}

/**
 * Validate message/send params and normalize the incoming message to v0.3.
 * The contextId comes from the message (v0.3); older clients sent it in configuration.
 */
function parseSendParams(params: any) {
  const message = params?.message;
  if (!message || typeof message !== 'object' || !Array.isArray(message.parts)) {
    throw new A2AError(ErrorCode.InvalidParams, 'params.message with a parts array is required');
  }

  const userText = extractText(message.parts);
  if (!userText) {
    throw new A2AError(ErrorCode.InvalidParams, 'The message has no text parts');
  }

  const contextId: string = message.contextId || params.configuration?.contextId || uuidv4();
  const taskId = uuidv4();
  const userMessage: Message = {
    kind: 'message',
    messageId: typeof message.messageId === 'string' && message.messageId ? message.messageId : uuidv4(),
    role: 'user',
    parts: [{ kind: 'text', text: userText }],
    contextId,
    taskId,
  };

  return { contextId, taskId, userText, userMessage };
}

function rememberTurn(contextId: string, history: AgentMessage[], userText: string, responseText: string) {
  history.push({ role: 'user', content: userText });
  history.push({ role: 'assistant', content: responseText });
  conversationHistory.set(contextId, history);
}

function completeTask(task: Task, responseText: string, artifactId: string = uuidv4()) {
  const reply = agentMessage(responseText, task.contextId, task.id);
  task.history = [...(task.history ?? []), reply];
  task.artifacts = [{ artifactId, name: 'response', parts: [{ kind: 'text', text: responseText }] }];
  task.status = { state: 'completed', message: reply, timestamp: now() };
}

function failTask(task: Task, error: unknown) {
  const reason = error instanceof Error ? error.message : String(error);
  const reply = agentMessage(\`The agent could not answer: \${reason}\`, task.contextId, task.id);
  task.history = [...(task.history ?? []), reply];
  task.status = { state: 'failed', message: reply, timestamp: now() };
}

function isCanceled(task: Task): boolean {
  return task.status.state === 'canceled';
}

function requireTaskId(params: any): string {
  // v0.3 uses params.id; params.taskId is accepted from older clients.
  const id = params?.id ?? params?.taskId;
  if (typeof id !== 'string' || !id) {
    throw new A2AError(ErrorCode.InvalidParams, 'params.id is required');
  }
  return id;
}

function toRpcError(error: unknown) {
  if (error instanceof A2AError) return { code: error.code, message: error.message };
  return {
    code: ErrorCode.Internal,
    message: error instanceof Error && error.message ? error.message : 'Internal error',
  };
}

// ============================================================================
// Middleware & Routes
// ============================================================================
${x402Setup}
/**
 * Agent Card endpoint - required for A2A discovery
 * Other agents use this to learn about your agent's capabilities.
 * PUBLIC_URL, when set, replaces the card's url so it points at this deployment.
 */
app.get('/.well-known/agent-card.json', async (_req: Request, res: Response) => {
  try {
    const card = JSON.parse(await fs.readFile(agentCardUrl, 'utf-8'));
    const publicUrl = process.env.PUBLIC_URL?.trim().replace(/\\/+$/, '');
    if (publicUrl) {
      card.url = \`\${publicUrl}/a2a\`;
    } else if (typeof card.url === 'string' && card.url.startsWith('http://localhost')) {
      card.url = \`http://localhost:\${PORT}/a2a\`;
    }
    res.json(card);
  } catch {
    res.status(500).json({ error: 'Failed to load agent card' });
  }
});

/**
 * Main JSON-RPC 2.0 endpoint
 * All A2A protocol methods are called through this single endpoint
 */
app.post('/a2a', async (req: Request, res: Response) => {
  const { jsonrpc, method, params, id = null } = req.body ?? {};

  if (jsonrpc !== '2.0' || typeof method !== 'string') {
    return res.json({ jsonrpc: '2.0', id, error: { code: ErrorCode.InvalidRequest, message: 'Invalid Request' } });
  }

  try {${
      answers.a2aStreaming
          ? `
    if (method === 'message/stream') {
      return await handleMessageStream(params, id, res);
    }`
          : ""
  }
    const result = await handleMethod(method, params);
    res.json({ jsonrpc: '2.0', id, result });
  } catch (error) {
    const rpcError = toRpcError(error);
    if (res.headersSent) {
      // Streaming already started: report the error as a final SSE event.
      res.write(\`data: \${JSON.stringify({ jsonrpc: '2.0', id, error: rpcError })}\\n\\n\`);
      res.end();
    } else {
      res.json({ jsonrpc: '2.0', id, error: rpcError });
    }
  }
});

// ============================================================================
// Method Handlers
// ============================================================================

/**
 * Route JSON-RPC methods to their handlers
 * Add new methods here as needed
 */
async function handleMethod(method: string, params: unknown): Promise<Task> {
  switch (method) {
    case 'message/send':
      return handleMessageSend(params);
    case 'tasks/get':
      return handleTasksGet(params);
    case 'tasks/cancel':
      return handleTasksCancel(params);
    default:
      throw new A2AError(ErrorCode.MethodNotFound, \`Method not found: \${method}\`);
  }
}

/**
 * Handle message/send - the main method for chatting with the agent
 *
 * @param params.message - A2A v0.3 Message (kind, messageId, role, parts, optional contextId)
 * @returns A Task whose status.message and artifacts hold the agent's reply
 */
async function handleMessageSend(params: unknown): Promise<Task> {
  const { contextId, taskId, userText, userMessage } = parseSendParams(params);

  // Get conversation history for context-aware responses
  const history = conversationHistory.get(contextId) || [];

  const task: Task = {
    kind: 'task',
    id: taskId,
    contextId,
    status: { state: 'working', timestamp: now() },
    history: [userMessage],
    artifacts: [],
  };
  tasks.set(taskId, task);

  try {
    // Generate response using the agent (see agent.ts)
    const responseText = await generateResponse(userText, history);
    rememberTurn(contextId, history, userText, responseText);
    completeTask(task, responseText);
  } catch (error) {
    failTask(task, error);
  }

  return task;
}

/**
 * Handle tasks/get - retrieve a task by id
 * Accepts historyLength to limit how many history messages are returned
 */
async function handleTasksGet(params: any): Promise<Task> {
  const task = tasks.get(requireTaskId(params));
  if (!task) {
    throw new A2AError(ErrorCode.TaskNotFound, 'Task not found');
  }
  const historyLength = params?.historyLength;
  if (typeof historyLength === 'number' && historyLength >= 0) {
    return { ...task, history: historyLength > 0 ? (task.history ?? []).slice(-historyLength) : [] };
  }
  return task;
}

/**
 * Handle tasks/cancel - cancel a running task
 * Tasks that already finished cannot be canceled
 */
async function handleTasksCancel(params: any): Promise<Task> {
  const task = tasks.get(requireTaskId(params));
  if (!task) {
    throw new A2AError(ErrorCode.TaskNotFound, 'Task not found');
  }
  if (TERMINAL_STATES.includes(task.status.state)) {
    throw new A2AError(ErrorCode.TaskNotCancelable, 'Task cannot be canceled');
  }
  task.status = { state: 'canceled', timestamp: now() };
  return task;
}
${llmStreamingCall}
// ============================================================================
// Start Server
// ============================================================================

app.listen(PORT, () => {
  console.log(\`🤖 A2A Server running on http://localhost:\${PORT}\`);
  console.log(\`📋 Agent Card: http://localhost:\${PORT}/.well-known/agent-card.json\`);
  console.log(\`🔗 JSON-RPC endpoint: http://localhost:\${PORT}/a2a\`);
  if (!isLlmConfigured()) {
    console.log('⚠️  OPENAI_API_KEY is not set: replies echo the message instead of calling an LLM.');
  }
});
`;
}

/** Local development endpoint, used when no public A2A endpoint is configured. */
export const LOCAL_A2A_URL = "http://localhost:3000/a2a";

/**
 * The JSON-RPC URL advertised in the agent card.
 * Derived from the registered A2A endpoint's origin when it is a real public URL;
 * placeholders fall back to the local development server. The generated server
 * replaces it at runtime when PUBLIC_URL is set.
 */
export function resolveAgentCardUrl(a2aEndpoint: string | undefined): string {
    const raw = a2aEndpoint?.trim();
    if (!raw) return LOCAL_A2A_URL;
    let parsed: URL;
    try {
        parsed = new URL(raw);
    } catch {
        return LOCAL_A2A_URL;
    }
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return LOCAL_A2A_URL;
    const host = parsed.hostname.toLowerCase();
    if (host.includes("your_public_host") || /(^|\.)example\.(com|org|net)$/.test(host)) {
        return LOCAL_A2A_URL;
    }
    return `${parsed.origin}/a2a`;
}

export function generateAgentCard(answers: WizardAnswers): string {
    const skills = [
        {
            id: "chat",
            name: "Chat",
            description: "General conversation and question answering",
            tags: ["conversation", "qa"],
            examples: ["Hello, how are you?", "What can you help me with?"],
        },
    ];

    // A2A v0.3 AgentCard: https://a2a-protocol.org/v0.3.0/specification/
    const agentCard = {
        protocolVersion: "0.3.0",
        name: answers.agentName,
        description: answers.agentDescription,
        url: resolveAgentCardUrl(answers.a2aEndpoint),
        preferredTransport: "JSONRPC",
        version: "1.0.0",
        capabilities: {
            streaming: answers.a2aStreaming,
            pushNotifications: false,
            stateTransitionHistory: false,
        },
        authentication: hasFeature(answers, "x402")
            ? {
                  schemes: ["x402"],
                  credentials: null,
              }
            : null,
        defaultInputModes: ["text/plain"],
        defaultOutputModes: ["text/plain"],
        skills,
    };

    return JSON.stringify(agentCard, null, 2);
}

/**
 * Generate A2A Client for testing the agent
 */
export function generateA2AClient(): string {
    return `/**
 * A2A Client for Testing
 *
 * A simple client to interact with your A2A server.
 * Demonstrates the A2A protocol flow:
 *
 * 1. Discovery: Fetch agent card to learn capabilities
 * 2. Messages: Send messages with contextId for multi-turn conversations
 * 3. Streaming: Receive real-time responses via SSE
 *
 * Usage:
 *   npx tsx src/a2a-client.ts              # Run demo
 *   npx tsx src/a2a-client.ts -i           # Interactive mode
 *   npx tsx src/a2a-client.ts -d           # Show agent card only
 *   npx tsx src/a2a-client.ts -t           # Run test suite
 *   npx tsx src/a2a-client.ts -v           # Verbose mode (show JSON-RPC payloads)
 */

import 'dotenv/config';
import { randomUUID } from 'node:crypto';

// ============================================================================
// Configuration
// ============================================================================

const VERBOSE = process.argv.includes('--verbose') || process.argv.includes('-v');

function log(message: string, data?: unknown) {
  if (VERBOSE) {
    console.log(\`[DEBUG] \${message}\`);
    if (data) console.log(JSON.stringify(data, null, 2));
  }
}

// ============================================================================
// Types (A2A v0.3: https://a2a-protocol.org/v0.3.0/specification/)
// ============================================================================

interface AgentCard {
  protocolVersion?: string;
  name: string;
  description: string;
  url: string;
  preferredTransport?: string;
  version: string;
  capabilities: {
    streaming?: boolean;
    pushNotifications?: boolean;
  };
  skills: Array<{
    id: string;
    name: string;
    description: string;
    tags: string[];
    examples?: string[];
  }>;
  authentication?: {
    schemes: string[];
  } | null;
}

type TaskState =
  | 'submitted'
  | 'working'
  | 'input-required'
  | 'completed'
  | 'canceled'
  | 'failed'
  | 'rejected'
  | 'auth-required'
  | 'unknown';

interface TextPart {
  kind: 'text';
  text: string;
}

type Part = TextPart | { kind: 'file' | 'data'; [key: string]: unknown };

interface Message {
  kind: 'message';
  messageId: string;
  role: 'user' | 'agent';
  parts: Part[];
  contextId?: string;
  taskId?: string;
}

interface TaskStatus {
  state: TaskState;
  message?: Message;
  timestamp?: string;
}

interface Artifact {
  artifactId: string;
  name?: string;
  parts: Part[];
}

interface Task {
  kind: 'task';
  id: string;
  contextId: string;
  status: TaskStatus;
  history?: Message[];
  artifacts?: Artifact[];
}

interface TaskStatusUpdateEvent {
  kind: 'status-update';
  taskId: string;
  contextId: string;
  status: TaskStatus;
  final: boolean;
}

interface TaskArtifactUpdateEvent {
  kind: 'artifact-update';
  taskId: string;
  contextId: string;
  artifact: Artifact;
  append?: boolean;
  lastChunk?: boolean;
}

/** What message/send returns */
type SendResult = Task | Message;

/** What each message/stream SSE event carries */
type StreamEvent = Task | Message | TaskStatusUpdateEvent | TaskArtifactUpdateEvent;

interface JsonRpcResponse<T = SendResult> {
  jsonrpc: '2.0';
  result?: T;
  error?: { code: number; message: string };
  id: number | string | null;
}

/** Join the text parts of a message or artifact */
function partsText(parts: Part[] = []): string {
  return parts
    .filter((p): p is TextPart => p.kind === 'text')
    .map((p) => p.text)
    .join('\\n');
}

/** The agent's reply text from a Task or Message */
function replyText(result: SendResult): string {
  if (result.kind === 'message') return partsText(result.parts);
  if (result.status.message) return partsText(result.status.message.parts);
  const reply = [...(result.history ?? [])].reverse().find((m) => m.role === 'agent');
  if (reply) return partsText(reply.parts);
  return (result.artifacts ?? []).map((a) => partsText(a.parts)).join('\\n');
}

/** The task state of a result; a direct Message reply counts as completed */
function resultState(result: SendResult): TaskState {
  return result.kind === 'task' ? result.status.state : 'completed';
}

// ============================================================================
// A2A Client Class
// ============================================================================

class A2AClient {
  private baseUrl: string;
  private rpcUrl: string;
  private currentContextId?: string;
  private requestId = 0;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\\/+$/, '');
    this.rpcUrl = \`\${this.baseUrl}/a2a\`;
  }

  /**
   * Discover agent capabilities via Agent Card
   * This endpoint is always free (no payment required)
   */
  async discover(): Promise<AgentCard> {
    const response = await fetch(\`\${this.baseUrl}/.well-known/agent-card.json\`);
    if (!response.ok) {
      throw new Error(\`Failed to fetch agent card: \${response.status}\`);
    }
    return response.json();
  }

  /** Build a JSON-RPC request carrying an A2A v0.3 user message */
  private buildRequest(method: 'message/send' | 'message/stream', text: string, contextId?: string) {
    return {
      jsonrpc: '2.0',
      method,
      params: {
        message: {
          kind: 'message',
          messageId: randomUUID(),
          role: 'user',
          parts: [{ kind: 'text', text }],
          ...(contextId && { contextId }),
        },
      },
      id: ++this.requestId,
    };
  }

  /**
   * Send a message to the agent
   * Returns the Task (or Message) the agent replied with
   */
  async send(text: string, options?: {
    contextId?: string;
    streaming?: boolean;
  }): Promise<SendResult> {
    const contextId = options?.contextId || this.currentContextId;

    if (options?.streaming) {
      return this.sendStreaming(text, contextId);
    }

    const payload = this.buildRequest('message/send', text, contextId);
    log('Sending request', payload);

    const response = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });

    if (response.status === 402) {
      const paymentInfo = await response.json();
      log('Payment required (402)', paymentInfo);
      throw new PaymentRequiredError(paymentInfo);
    }

    const result: JsonRpcResponse = await response.json();
    log('Received response', result);

    if (result.error) {
      throw new Error(\`RPC Error: \${result.error.message}\`);
    }

    const reply = result.result!;
    this.currentContextId = reply.contextId ?? contextId;
    return reply;
  }

  /**
   * Call message/stream and yield each A2A event from the SSE stream
   */
  async *events(text: string, contextId?: string): AsyncGenerator<StreamEvent> {
    const payload = this.buildRequest('message/stream', text, contextId);
    log('Sending streaming request', payload);

    const response = await fetch(this.rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify(payload),
    });

    if (response.status === 402) {
      throw new PaymentRequiredError(await response.json());
    }

    // Errors raised before streaming starts come back as plain JSON-RPC
    if (!response.headers.get('content-type')?.includes('text/event-stream')) {
      const result: JsonRpcResponse = await response.json();
      throw new Error(\`RPC Error: \${result.error?.message ?? 'expected an event stream'}\`);
    }

    const reader = response.body?.getReader();
    if (!reader) throw new Error('No response body');

    const decoder = new TextDecoder();
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue;

        let parsed: JsonRpcResponse<StreamEvent>;
        try {
          parsed = JSON.parse(line.slice(6));
        } catch {
          continue; // Ignore lines that are not JSON
        }

        log('Received event', parsed);
        if (parsed.error) {
          throw new Error(\`RPC Error: \${parsed.error.message}\`);
        }
        if (parsed.result) {
          if (parsed.result.contextId) this.currentContextId = parsed.result.contextId;
          yield parsed.result;
        }
      }
    }
  }

  /**
   * Stream the agent's reply as text chunks
   */
  async *stream(text: string): AsyncGenerator<string> {
    for await (const event of this.events(text, this.currentContextId)) {
      if (event.kind === 'artifact-update') {
        yield partsText(event.artifact.parts);
      } else if (event.kind === 'message') {
        yield partsText(event.parts);
      } else if (event.kind === 'status-update' && event.final && event.status.state === 'failed') {
        throw new Error(event.status.message ? partsText(event.status.message.parts) : 'Task failed');
      }
    }
  }

  /**
   * Call message/stream and assemble the final Task from its events
   */
  private async sendStreaming(text: string, contextId?: string): Promise<SendResult> {
    let task: Task | null = null;

    for await (const event of this.events(text, contextId)) {
      if (event.kind === 'message') return event;
      if (event.kind === 'task') {
        task = { ...event, artifacts: [...(event.artifacts ?? [])] };
      } else if (task && event.kind === 'status-update') {
        task.status = event.status;
      } else if (task && event.kind === 'artifact-update') {
        const artifacts = task.artifacts ?? (task.artifacts = []);
        const existing = artifacts.find((a) => a.artifactId === event.artifact.artifactId);
        if (existing && event.append) {
          for (const part of event.artifact.parts) {
            const last = existing.parts[existing.parts.length - 1];
            if (last?.kind === 'text' && part.kind === 'text') {
              existing.parts[existing.parts.length - 1] = { kind: 'text', text: last.text + part.text };
            } else {
              existing.parts.push(part);
            }
          }
        } else if (existing) {
          existing.parts = [...event.artifact.parts];
        } else {
          artifacts.push({ ...event.artifact, parts: [...event.artifact.parts] });
        }
      }
    }

    if (!task) throw new Error('No task received');
    return task;
  }

  /**
   * Continue conversation using existing context
   */
  continue(text: string, streaming = false): Promise<SendResult> {
    if (!this.currentContextId) {
      throw new Error('No active conversation. Call send() first.');
    }
    return this.send(text, { contextId: this.currentContextId, streaming });
  }

  /**
   * Start a new conversation (clears context)
   */
  newConversation(): void {
    this.currentContextId = undefined;
  }

  /**
   * Get current context ID
   */
  getContextId(): string | undefined {
    return this.currentContextId;
  }
}

/**
 * Error thrown when payment is required (402)
 */
class PaymentRequiredError extends Error {
  public paymentInfo: unknown;

  constructor(paymentInfo: unknown) {
    super('Payment required');
    this.name = 'PaymentRequiredError';
    this.paymentInfo = paymentInfo;
  }
}

// ============================================================================
// CLI Commands
// ============================================================================

async function discoverCommand(client: A2AClient) {
  console.log('\\n--- Agent Discovery ---\\n');

  const card = await client.discover();

  console.log(\`Name: \${card.name}\`);
  console.log(\`Description: \${card.description}\`);
  console.log(\`Version: \${card.version}\`);
  if (card.protocolVersion) console.log(\`A2A protocol: \${card.protocolVersion}\`);
  console.log(\`Endpoint: \${card.url}\`);
  console.log(\`\\nCapabilities:\`);
  console.log(\`  Streaming: \${card.capabilities.streaming}\`);
  console.log(\`\\nSkills:\`);
  card.skills.forEach(skill => {
    console.log(\`  - \${skill.name}\`);
    console.log(\`    \${skill.description}\`);
    if (skill.examples?.length) {
      console.log(\`    Examples: \${skill.examples.join(', ')}\`);
    }
  });
  console.log(\`\\nAuthentication: \${card.authentication?.schemes?.join(', ') || 'none'}\`);
}

async function chatCommand(client: A2AClient) {
  const readline = await import('readline');

  const card = await client.discover();
  console.log(\`\\nConnected to: \${card.name}\`);
  console.log(\`Skills: \${card.skills.map(s => s.id).join(', ')}\`);
  const showHelp = () => {
    console.log(\`\\nCommands:\`);
    console.log(\`  /help     Show this help message\`);
    console.log(\`  /new      Start new conversation\`);
    console.log(\`  /stream   Toggle streaming mode\`);
    console.log(\`  /context  Show current context ID\`);
    console.log(\`  /exit     Exit\\n\`);
  };

  showHelp();

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  let streaming = false;

  const prompt = () => {
    rl.question('You: ', async (input) => {
      const text = input.trim();
      if (!text) return prompt();

      if (text === '/exit') {
        console.log('Bye!');
        return rl.close();
      }

      if (text === '/help') {
        showHelp();
        return prompt();
      }

      if (text === '/new') {
        client.newConversation();
        console.log('Started new conversation.\\n');
        return prompt();
      }

      if (text === '/stream') {
        streaming = !streaming;
        console.log(\`Streaming: \${streaming ? 'ON' : 'OFF'}\\n\`);
        return prompt();
      }

      if (text === '/context') {
        console.log(\`Context ID: \${client.getContextId() || '(none)'}\\n\`);
        return prompt();
      }

      try {
        if (streaming) {
          process.stdout.write('Agent: ');
          for await (const chunk of client.stream(text)) {
            process.stdout.write(chunk);
          }
          console.log('\\n');
        } else {
          const reply = await client.send(text);
          console.log(\`Agent: \${replyText(reply) || '(no response)'}\\n\`);
        }
      } catch (error: unknown) {
        if (error instanceof PaymentRequiredError) {
          console.log(\`[402] Payment required\\n\`);
        } else if (error instanceof Error) {
          console.log(\`Error: \${error.message}\\n\`);
        }
      }

      prompt();
    });
  };

  prompt();
}

async function testCommand(client: A2AClient) {
  console.log(\`\\nA2A Test Suite\\n\`);
  console.log('-'.repeat(50));

  const tests = [
    {
      name: 'Agent Discovery',
      fn: async () => {
        const card = await client.discover();
        if (!card.name) throw new Error('Missing name');
        if (!card.skills?.length) throw new Error('No skills defined');
      },
    },
    {
      name: 'Simple Message',
      fn: async () => {
        client.newConversation();
        const reply = await client.send('Hello');
        if (resultState(reply) !== 'completed') throw new Error(\`Status: \${resultState(reply)}\`);
        if (!replyText(reply)) throw new Error('No response');
      },
    },
    {
      name: 'Multi-turn Conversation',
      fn: async () => {
        client.newConversation();
        const task1 = await client.send('My name is TestUser');
        const contextId = task1.contextId;
        if (!contextId) throw new Error('No contextId returned');

        const task2 = await client.continue('What is my name?');
        if (task2.contextId !== contextId) throw new Error('Context ID changed');
      },
    },
    {
      name: 'Context Isolation',
      fn: async () => {
        client.newConversation();
        await client.send('Remember: secret=42');
        const ctx1 = client.getContextId();

        client.newConversation();
        const task = await client.send('What is the secret?');

        if (task.contextId === ctx1) throw new Error('Context not isolated');
      },
    },
    {
      name: 'Streaming Response',
      fn: async () => {
        // Check if agent supports streaming
        const card = await client.discover();
        if (!card.capabilities.streaming) {
          // Skip test if streaming not supported (not a failure)
          console.log('       (skipped - streaming not enabled)');
          return;
        }

        client.newConversation();
        let chunks = 0;
        for await (const chunk of client.stream('Say hello')) {
          chunks++;
          if (chunks > 100) break; // Safety limit
        }
        if (chunks === 0) throw new Error('No streaming chunks received');
      },
    },
  ];

  let passed = 0;

  for (const test of tests) {
    const start = Date.now();
    try {
      await test.fn();
      console.log(\`[PASS] \${test.name} (\${Date.now() - start}ms)\`);
      passed++;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.log(\`[FAIL] \${test.name}\`);
      console.log(\`       \${message}\`);
    }
  }

  console.log('-'.repeat(50));
  console.log(\`\\n\${passed}/\${tests.length} tests passed\`);

  if (passed < tests.length) {
    process.exit(1);
  }
}

async function demoCommand(client: A2AClient) {
  console.log('\\n=== A2A Client Demo ===\\n');

  // 1. Discovery
  console.log('1. Discovering agent...');
  const card = await client.discover();
  console.log(\`   Found: \${card.name}\\n\`);

  // 2. Simple message
  console.log('2. Sending simple message...');
  client.newConversation();
  const task1 = await client.send('Hello! What can you do?');
  console.log(\`   Agent: \${replyText(task1).substring(0, 100)}...\\n\`);

  // 3. Multi-turn
  console.log('3. Testing multi-turn conversation...');
  const task2 = await client.continue('Tell me more about your first skill.');
  console.log(\`   Agent: \${replyText(task2).substring(0, 100)}...\\n\`);

  console.log('=== Demo Complete ===\\n');
}

// ============================================================================
// Main
// ============================================================================

async function main() {
  const serverUrl = process.env.A2A_SERVER_URL || 'http://localhost:3000';
  const client = new A2AClient(serverUrl);

  console.log(\`A2A Client - Target: \${serverUrl}\`);

  const args = process.argv.slice(2);

  try {
    if (args.includes('--discover') || args.includes('-d')) {
      await discoverCommand(client);
    } else if (args.includes('--interactive') || args.includes('-i')) {
      await chatCommand(client);
    } else if (args.includes('--test') || args.includes('-t')) {
      await testCommand(client);
    } else {
      await demoCommand(client);
    }
  } catch (error: unknown) {
    if (error instanceof PaymentRequiredError) {
      console.error('\\nError: Payment required (402)');
      console.error('The A2A endpoint requires x402 payment.');
    } else if (error instanceof Error) {
      console.error(\`\\nError: \${error.message}\`);
    }
    process.exit(1);
  }
}

main();

// ============================================================================
// Exports (for programmatic use)
// ============================================================================

export { A2AClient, PaymentRequiredError };
export type { AgentCard, Task, Message, SendResult, StreamEvent, JsonRpcResponse };
`;
}
