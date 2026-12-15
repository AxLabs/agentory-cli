import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import {
    LOCAL_A2A_URL,
    generateA2AClient,
    generateA2AServer,
    generateAgentCard,
    resolveAgentCardUrl,
} from "../src/templates/a2a.js";
import { generateAgentTs } from "../src/templates/base.js";
import { generateAgentTs as generateSolanaAgentTs } from "../src/templates/solana.js";
import type { WizardAnswers } from "../src/wizard.js";

function answers(overrides: Partial<WizardAnswers> = {}): WizardAnswers {
    return {
        projectDir: "test-agent",
        agentName: "Helpful Agent",
        agentDescription: "Answers useful questions.",
        agentImage: "",
        features: ["a2a"],
        a2aStreaming: false,
        chain: "base-sepolia",
        trustModels: ["reputation"],
        agentWallet: "0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb0",
        ...overrides,
    };
}

describe("A2A agent card (v0.3)", () => {
    it("declares the protocol version and JSON-RPC transport", () => {
        const card = JSON.parse(generateAgentCard(answers()));

        expect(card.protocolVersion).toBe("0.3.0");
        expect(card.preferredTransport).toBe("JSONRPC");
        expect(card.url).toBe(LOCAL_A2A_URL);
        expect(card.defaultInputModes).toEqual(["text/plain"]);
        expect(card.defaultOutputModes).toEqual(["text/plain"]);
        for (const skill of card.skills) {
            expect(skill).toMatchObject({ id: expect.any(String), name: expect.any(String), tags: expect.any(Array) });
        }
    });

    it("points the card url at the registered A2A endpoint's origin", () => {
        const card = JSON.parse(
            generateAgentCard(
                answers({
                    a2aEndpoint: "https://agent.axlabs.io/.well-known/agent-card.json",
                })
            )
        );

        expect(card.url).toBe("https://agent.axlabs.io/a2a");
    });

    it("falls back to localhost for placeholder or invalid endpoints", () => {
        for (const endpoint of [
            undefined,
            "",
            "https://YOUR_PUBLIC_HOST/.well-known/agent-card.json",
            "https://my-agent.example.com/.well-known/agent-card.json",
            "not a url",
            "ftp://agent.axlabs.io/card.json",
        ]) {
            expect(resolveAgentCardUrl(endpoint)).toBe(LOCAL_A2A_URL);
        }
    });
});

describe("A2A server template (v0.3)", () => {
    for (const a2aStreaming of [false, true]) {
        describe(a2aStreaming ? "with streaming" : "without streaming", () => {
            const server = generateA2AServer(answers({ a2aStreaming }));

            it("reads text parts sent with kind or the older type field", () => {
                expect(server).toContain("p.kind === 'text' || p.type === 'text'");
                expect(server).not.toMatch(/filter\(\(p\) => p\.type === 'text'/);
            });

            it("answers with v0.3 Task and Message shapes", () => {
                expect(server).toContain("kind: 'task'");
                expect(server).toContain("kind: 'message'");
                expect(server).toContain("messageId: uuidv4()");
                expect(server).toContain("task.status = { state: 'completed', message: reply, timestamp: now() }");
                expect(server).toContain("artifacts = [{ artifactId, name: 'response'");
                expect(server).not.toMatch(/\bmessages: \[/);
            });

            it("uses v0.3 task params and error codes", () => {
                expect(server).toContain("params?.id ?? params?.taskId");
                expect(server).toContain("TaskNotFound: -32001");
                expect(server).toContain("TaskNotCancelable: -32002");
                expect(server).toContain("MethodNotFound: -32601");
            });

            it("lets PUBLIC_URL replace the served card url", () => {
                expect(server).toContain("process.env.PUBLIC_URL");
            });

            if (a2aStreaming) {
                it("streams message/stream as v0.3 status and artifact events", () => {
                    expect(server).toContain("method === 'message/stream'");
                    expect(server).toContain("kind: 'status-update'");
                    expect(server).toContain("kind: 'artifact-update'");
                    expect(server).toContain("lastChunk");
                    expect(server).not.toContain("[DONE]");
                });
            } else {
                it("does not advertise message/stream", () => {
                    expect(server).not.toContain("message/stream");
                });
            }
        });
    }

    it("has a client that sends v0.3 messages and reads Task replies", () => {
        const client = generateA2AClient();

        expect(client).toContain("kind: 'message'");
        expect(client).toContain("messageId: randomUUID()");
        expect(client).toContain("parts: [{ kind: 'text', text }]");
        expect(client).toContain("'message/stream'");
        expect(client).not.toContain("type: 'text'");
        expect(client).not.toContain(".messages.");
    });
});

describe("generated agent.ts without an LLM key", () => {
    const tempDirs: string[] = [];
    const savedKey = process.env.OPENAI_API_KEY;

    afterEach(() => {
        if (savedKey === undefined) delete process.env.OPENAI_API_KEY;
        else process.env.OPENAI_API_KEY = savedKey;
    });

    afterAll(() => {
        for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
    });

    /**
     * Load the generated agent.ts with a stub `openai` package that records
     * whether a client was ever constructed.
     */
    async function loadAgent(source: string) {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentory-agent-"));
        tempDirs.push(dir);
        const stubDir = path.join(dir, "node_modules", "openai");
        fs.mkdirSync(stubDir, { recursive: true });
        fs.writeFileSync(
            path.join(stubDir, "package.json"),
            JSON.stringify({ name: "openai", type: "module", main: "index.js" })
        );
        fs.writeFileSync(
            path.join(stubDir, "index.js"),
            "export default class OpenAI { constructor() { globalThis.__openaiConstructed = (globalThis.__openaiConstructed ?? 0) + 1; } }\n"
        );

        const js = ts.transpileModule(source, {
            compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
        }).outputText;
        const file = path.join(dir, "agent.mjs");
        fs.writeFileSync(file, js);
        return import(pathToFileURL(file).href);
    }

    for (const [label, source] of [
        ["EVM", generateAgentTs(answers({ a2aStreaming: true }))],
        ["Solana", generateSolanaAgentTs(answers({ chain: "solana-devnet", a2aStreaming: true }))],
    ] as const) {
        it(`${label}: replies without calling OpenAI when OPENAI_API_KEY is unset or a placeholder`, async () => {
            const agent = await loadAgent(source);
            (globalThis as any).__openaiConstructed = 0;

            for (const key of [undefined, "", "your_openai_api_key_here"]) {
                if (key === undefined) delete process.env.OPENAI_API_KEY;
                else process.env.OPENAI_API_KEY = key;

                expect(agent.isLlmConfigured()).toBe(false);
                expect(await agent.generateResponse("ping")).toMatch(/^LLM not configured: .*ping$/);

                const chunks: string[] = [];
                for await (const chunk of agent.streamResponse("ping")) chunks.push(chunk);
                expect(chunks.join("")).toMatch(/^LLM not configured: .*ping$/);
            }

            expect((globalThis as any).__openaiConstructed).toBe(0);
        });
    }

    it("creates the OpenAI client lazily, only once a key is set", async () => {
        const agent = await loadAgent(generateAgentTs(answers()));
        (globalThis as any).__openaiConstructed = 0;
        delete process.env.OPENAI_API_KEY;
        expect((globalThis as any).__openaiConstructed).toBe(0);

        process.env.OPENAI_API_KEY = "sk-test";
        expect(agent.isLlmConfigured()).toBe(true);
        // The stub has no chat API, so the call fails after constructing the client.
        await expect(agent.generateResponse("ping")).rejects.toThrow();
        expect((globalThis as any).__openaiConstructed).toBe(1);
    });
});
