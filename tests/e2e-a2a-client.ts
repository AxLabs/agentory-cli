#!/usr/bin/env tsx
/**
 * E2E Test Suite for A2A Client Generation
 *
 * Tests the complete flow:
 * 1. Generate project with A2A enabled
 * 2. Verify generated files
 * 3. Install dependencies
 * 4. Start A2A server
 * 5. Test all client commands
 *
 * Run: yarn test:e2e
 */

import { generateProject } from "../dist/generator.js";
import { execSync, spawn, ChildProcess } from "child_process";
import { existsSync, rmSync, readFileSync, writeFileSync } from "fs";
import type { WizardAnswers } from "../dist/wizard.js";

const TEST_DIR = "/tmp/e2e-test-a2a-agent";
const PORT = 3099; // Use uncommon port to avoid conflicts
let server: ChildProcess | null = null;

// Test results
const results: { name: string; passed: boolean; error?: string }[] = [];

async function test(name: string, fn: () => void | Promise<void>) {
    try {
        await fn();
        results.push({ name, passed: true });
        console.log(`  ✅ ${name}`);
    } catch (e: unknown) {
        const error = e instanceof Error ? e.message : String(e);
        results.push({ name, passed: false, error });
        console.log(`  ❌ ${name}`);
        console.log(`     Error: ${error}`);
    }
}

async function cleanup() {
    if (server) {
        try {
            process.kill(-server.pid!, "SIGTERM");
        } catch {
            // Ignore
        }
    }
    try {
        execSync(`lsof -ti:${PORT} | xargs kill -9 2>/dev/null || true`, {
            stdio: "ignore",
        });
    } catch {
        // Ignore
    }
}

async function main() {
    console.log("\n🧪 E2E Test Suite: A2A Client\n");
    console.log("=".repeat(50));

    // Cleanup previous test
    await cleanup();
    if (existsSync(TEST_DIR)) {
        rmSync(TEST_DIR, { recursive: true });
    }

    // =========================================================================
    // PHASE 1: Project Generation
    // =========================================================================
    console.log("\n📁 Phase 1: Project Generation\n");

    await test("Generate project with A2A enabled", async () => {
        const answers: WizardAnswers = {
            projectDir: TEST_DIR,
            agentName: "Test Agent",
            agentDescription: "A test agent for E2E testing",
            agentImage: "https://example.com/agent.png",
            features: ["a2a"],
            a2aStreaming: true,
            chain: "eth-sepolia",
            trustModels: ["tee-attestation"],
            agentWallet: "0x1234567890123456789012345678901234567890",
        };
        await generateProject(answers);
    });

    await test("a2a-client.ts exists", () => {
        if (!existsSync(`${TEST_DIR}/src/a2a-client.ts`)) {
            throw new Error("File not found");
        }
    });

    await test("a2a-server.ts exists", () => {
        if (!existsSync(`${TEST_DIR}/src/a2a-server.ts`)) {
            throw new Error("File not found");
        }
    });

    await test("package.json has a2a scripts", () => {
        const pkg = JSON.parse(readFileSync(`${TEST_DIR}/package.json`, "utf-8"));
        const requiredScripts = ["start:a2a", "a2a:discover", "a2a:chat", "a2a:test"];
        for (const script of requiredScripts) {
            if (!pkg.scripts[script]) {
                throw new Error(`Missing script: ${script}`);
            }
        }
    });

    await test("a2a-client.ts has verbose mode", () => {
        const content = readFileSync(`${TEST_DIR}/src/a2a-client.ts`, "utf-8");
        if (!content.includes("VERBOSE")) {
            throw new Error("VERBOSE not found in client");
        }
    });

    await test("a2a-client.ts has streaming test", () => {
        const content = readFileSync(`${TEST_DIR}/src/a2a-client.ts`, "utf-8");
        if (!content.includes("Streaming Response")) {
            throw new Error("Streaming test not found");
        }
    });

    await test("a2a-client.ts exports classes", () => {
        const content = readFileSync(`${TEST_DIR}/src/a2a-client.ts`, "utf-8");
        if (!content.includes("export { A2AClient")) {
            throw new Error("Export not found");
        }
    });

    // =========================================================================
    // PHASE 2: Install Dependencies
    // =========================================================================
    console.log("\n📦 Phase 2: Install Dependencies\n");

    await test("Install dependencies", () => {
        execSync("yarn install --ignore-engines --silent 2>/dev/null", {
            cwd: TEST_DIR,
            stdio: "pipe",
            timeout: 120000,
        });
    });

    // =========================================================================
    // PHASE 3: Server Setup
    // =========================================================================
    console.log("\n🖥️  Phase 3: Server Setup\n");

    // Create .env file. OPENAI_API_KEY is left unset on purpose: the agent
    // must answer with its "LLM not configured" reply instead of calling OpenAI.
    writeFileSync(
        `${TEST_DIR}/.env`,
        `
PRIVATE_KEY=0x0000000000000000000000000000000000000000000000000000000000000001
PORT=${PORT}
A2A_SERVER_URL=http://localhost:${PORT}
`
    );

    await test("Start A2A server", async () => {
        server = spawn("npx", ["tsx", "src/a2a-server.ts"], {
            cwd: TEST_DIR,
            stdio: ["ignore", "pipe", "pipe"],
            detached: true,
            env: { ...process.env, PORT: String(PORT), OPENAI_API_KEY: "" },
        });

        await new Promise<void>((resolve, reject) => {
            const timeout = setTimeout(
                () => reject(new Error("Server start timeout")),
                15000
            );

            server!.stdout?.on("data", (data) => {
                if (data.toString().includes("A2A Server running")) {
                    clearTimeout(timeout);
                    resolve();
                }
            });

            server!.stderr?.on("data", (data) => {
                const err = data.toString();
                if (err.includes("Error") && !err.includes("ExperimentalWarning")) {
                    clearTimeout(timeout);
                    reject(new Error(err));
                }
            });
        });
    });

    // =========================================================================
    // PHASE 4: Client Commands
    // =========================================================================
    console.log("\n🔧 Phase 4: Client Commands\n");

    await test("a2a:discover shows agent card", () => {
        const output = execSync("npx tsx src/a2a-client.ts --discover", {
            cwd: TEST_DIR,
            encoding: "utf-8",
            timeout: 15000,
            env: { ...process.env, A2A_SERVER_URL: `http://localhost:${PORT}` },
        });
        if (!output.includes("Test Agent")) {
            throw new Error("Agent name not found in output");
        }
        if (!output.includes("Streaming: true")) {
            throw new Error("Streaming capability not shown");
        }
    });

    await test("a2a:discover with verbose mode (-v)", () => {
        const output = execSync("npx tsx src/a2a-client.ts --discover -v", {
            cwd: TEST_DIR,
            encoding: "utf-8",
            timeout: 15000,
            env: { ...process.env, A2A_SERVER_URL: `http://localhost:${PORT}` },
        });
        if (!output.includes("Test Agent")) {
            throw new Error("Agent name not found");
        }
    });

    await test("a2a:test passes every check without an LLM key", () => {
        const output = execSync("npx tsx src/a2a-client.ts --test 2>&1 || true", {
            cwd: TEST_DIR,
            encoding: "utf-8",
            timeout: 30000,
            env: { ...process.env, A2A_SERVER_URL: `http://localhost:${PORT}` },
        });
        if (!output.includes("[PASS] Agent Discovery")) {
            throw new Error("Discovery test did not pass");
        }
        if (!output.includes("5/5 tests passed")) {
            throw new Error(`Not every client test passed:\n${output}`);
        }
    });

    await test("agent card declares A2A v0.3", async () => {
        const card = await (await fetch(`http://localhost:${PORT}/.well-known/agent-card.json`)).json();
        if (card.protocolVersion !== "0.3.0") throw new Error(`protocolVersion: ${card.protocolVersion}`);
        if (card.preferredTransport !== "JSONRPC") throw new Error(`preferredTransport: ${card.preferredTransport}`);
        if (card.url !== `http://localhost:${PORT}/a2a`) throw new Error(`url: ${card.url}`);
    });

    await test("message/send accepts a v0.3 message and returns a v0.3 Task", async () => {
        const response = await fetch(`http://localhost:${PORT}/a2a`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                jsonrpc: "2.0",
                id: "v03",
                method: "message/send",
                params: {
                    message: {
                        kind: "message",
                        messageId: "msg-v03",
                        role: "user",
                        parts: [{ kind: "text", text: "ping-v03" }],
                    },
                },
            }),
        });
        const body = await response.json();
        const task = body.result;
        if (!task || task.kind !== "task") throw new Error(`Expected a Task: ${JSON.stringify(body)}`);
        if (task.status?.state !== "completed") throw new Error(`state: ${task.status?.state}`);
        if (!task.status.timestamp) throw new Error("status.timestamp missing");
        const reply = task.status.message;
        if (reply?.kind !== "message" || reply.role !== "agent" || !reply.messageId) {
            throw new Error(`Bad status.message: ${JSON.stringify(reply)}`);
        }
        if (!reply.parts?.[0]?.text?.includes("ping-v03")) {
            throw new Error(`Reply did not see the v0.3 text part: ${JSON.stringify(reply)}`);
        }
        if (task.history?.[0]?.messageId !== "msg-v03") throw new Error("history does not hold the user message");
        if (task.artifacts?.[0]?.parts?.[0]?.kind !== "text") throw new Error("artifact text part missing");

        const fetched = await (
            await fetch(`http://localhost:${PORT}/a2a`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tasks/get", params: { id: task.id } }),
            })
        ).json();
        if (fetched.result?.id !== task.id) throw new Error(`tasks/get failed: ${JSON.stringify(fetched)}`);
    });

    await test("message/send still accepts the older type: text parts", async () => {
        const body = await (
            await fetch(`http://localhost:${PORT}/a2a`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    jsonrpc: "2.0",
                    id: 3,
                    method: "message/send",
                    params: { message: { role: "user", parts: [{ type: "text", text: "ping-legacy" }] } },
                }),
            })
        ).json();
        if (!body.result?.status?.message?.parts?.[0]?.text?.includes("ping-legacy")) {
            throw new Error(`Legacy text was not read: ${JSON.stringify(body)}`);
        }
    });

    await test("Demo mode runs without errors", () => {
        const output = execSync("npx tsx src/a2a-client.ts 2>&1 || true", {
            cwd: TEST_DIR,
            encoding: "utf-8",
            timeout: 30000,
            env: { ...process.env, A2A_SERVER_URL: `http://localhost:${PORT}` },
        });
        if (!output.includes("A2A Client Demo") && !output.includes("Discovering agent")) {
            throw new Error("Demo mode did not start");
        }
    });

    // =========================================================================
    // PHASE 5: Cleanup & Summary
    // =========================================================================
    console.log("\n🧹 Phase 5: Cleanup\n");

    await cleanup();
    console.log("  ✅ Server stopped");

    // Cleanup test directory
    if (existsSync(TEST_DIR)) {
        rmSync(TEST_DIR, { recursive: true });
    }
    console.log("  ✅ Test directory cleaned");

    // Summary
    console.log("\n" + "=".repeat(50));
    console.log("📊 Test Summary\n");

    const passed = results.filter((r) => r.passed).length;
    const failed = results.filter((r) => !r.passed).length;

    console.log(`  Passed: ${passed}`);
    console.log(`  Failed: ${failed}`);
    console.log(`  Total:  ${results.length}`);

    if (failed > 0) {
        console.log("\n❌ Failed tests:");
        results
            .filter((r) => !r.passed)
            .forEach((r) => {
                console.log(`  - ${r.name}: ${r.error}`);
            });
        process.exit(1);
    }

    console.log("\n✅ All tests passed!\n");
}

main().catch(async (err) => {
    console.error("\n❌ Test suite failed:", err.message);
    await cleanup();
    process.exit(1);
});
