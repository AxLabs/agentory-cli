import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Address, Hex } from "viem";
import { NEOX_T4_CHAIN_ID, NEOX_T4_IDENTITY_REGISTRY } from "../src/neox/constants.js";
import { formatPreflight, runPreflight } from "../src/neox/preflight.js";
import { registerOrResume } from "../src/neox/register.js";
import {
    PUBLIC_HOST_PLACEHOLDER,
    defaultA2aAgentCardEndpoint,
    findPlaceholderServices,
} from "../src/neox/services.js";
import { emptyState } from "../src/neox/state.js";
import type { AgentProjectConfig } from "../src/neox/types.js";
import { buildNeoxRegistrationServices } from "../src/neox-registration-services.js";
import type { WizardAnswers } from "../src/wizard.js";

const REGISTRY = NEOX_T4_IDENTITY_REGISTRY;
const SIGNER = "0x1111111111111111111111111111111111111111" as Address;
const REAL_ENDPOINT = "https://agent.example/.well-known/agent-card.json";

function configWith(endpoint: string): AgentProjectConfig {
    return {
        name: "Placeholder Fixture",
        description: "Fixture",
        projectId: "placeholder-fixture",
        chainId: NEOX_T4_CHAIN_ID,
        metadataStorage: "inline",
        services: [{ name: "A2A", endpoint }],
    };
}

function readOnlyClient() {
    return {
        getChainId: vi.fn(async () => NEOX_T4_CHAIN_ID),
        getBytecode: vi.fn(async () => "0x60016000" as Hex),
        readContract: vi.fn(async ({ functionName }: { functionName: string }) =>
            functionName === "name" ? "IdentityRegistry" : "1.0.0"
        ),
        getBalance: vi.fn(async () => 10n ** 18n),
        getGasPrice: vi.fn(async () => 20_000_000_000n),
        estimateMaxPriorityFeePerGas: vi.fn(async () => 20_000_000_000n),
        getBlock: vi.fn(async () => ({ baseFeePerGas: 0n })),
        simulateContract: vi.fn(async () => ({})),
        estimateContractGas: vi.fn(async () => 100_000n),
    };
}

describe("public host placeholder", () => {
    it("is the A2A fallback when no endpoint is given", () => {
        expect(defaultA2aAgentCardEndpoint()).toContain(PUBLIC_HOST_PLACEHOLDER);
        const services = buildNeoxRegistrationServices({
            features: ["a2a"],
        } as unknown as WizardAnswers);
        expect(findPlaceholderServices(services)).toHaveLength(1);
    });

    it("preflight reports a placeholder endpoint without failing or writing", async () => {
        const client = readOnlyClient();
        const report = await runPreflight({
            client: client as never,
            registry: REGISTRY,
            signer: SIGNER,
            state: emptyState("placeholder-fixture"),
            services: configWith(defaultA2aAgentCardEndpoint()).services,
        });

        expect(report.placeholderServices).toEqual([
            { name: "A2A", endpoint: defaultA2aAgentCardEndpoint() },
        ]);
        const output = formatPreflight(report);
        expect(output).toContain(`Warning: Service endpoint still uses the ${PUBLIC_HOST_PLACEHOLDER} placeholder`);
        expect(output).toContain("src/agent-config.ts");
        expect(output).toContain("npm run register refuses");
    });

    it("register refuses before any upload or transaction", async () => {
        const writeContract = vi.fn();
        const publish = vi.fn();
        const client = readOnlyClient();
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neox-placeholder-"));

        await expect(
            registerOrResume(
                {
                    publicClient: client as never,
                    walletClient: { writeContract, chain: undefined, account: undefined } as never,
                    signer: SIGNER,
                    registry: REGISTRY,
                    projectDir: dir,
                    config: configWith(defaultA2aAgentCardEndpoint()),
                    storage: { backend: "inline", publish } as never,
                },
                emptyState("placeholder-fixture")
            )
        ).rejects.toThrow(/YOUR_PUBLIC_HOST placeholder.*src\/agent-config\.ts.*nothing was sent/);

        expect(writeContract).not.toHaveBeenCalled();
        expect(publish).not.toHaveBeenCalled();
        expect(client.simulateContract).not.toHaveBeenCalled();
        expect(fs.existsSync(path.join(dir, ".registration-state.json"))).toBe(false);
    });

    it("refuses a resumed setAgentURI while the placeholder remains", async () => {
        const writeContract = vi.fn();
        await expect(
            registerOrResume(
                {
                    publicClient: readOnlyClient() as never,
                    walletClient: { writeContract, chain: undefined, account: undefined } as never,
                    signer: SIGNER,
                    registry: REGISTRY,
                    projectDir: fs.mkdtempSync(path.join(os.tmpdir(), "neox-placeholder-")),
                    config: configWith(defaultA2aAgentCardEndpoint()),
                },
                { ...emptyState("placeholder-fixture"), stage: "minted", agentId: "3", owner: SIGNER }
            )
        ).rejects.toThrow(/placeholder/);
        expect(writeContract).not.toHaveBeenCalled();
    });

    it("a real endpoint passes preflight without a warning and reaches register()", async () => {
        const client = readOnlyClient();
        const report = await runPreflight({
            client: client as never,
            registry: REGISTRY,
            signer: SIGNER,
            state: emptyState("placeholder-fixture"),
            services: configWith(REAL_ENDPOINT).services,
        });
        expect(report.placeholderServices).toBeUndefined();
        expect(formatPreflight(report)).not.toContain(PUBLIC_HOST_PLACEHOLDER);

        // Stop at the first broadcast: reaching writeContract shows the guard let it through.
        const writeContract = vi.fn(async () => {
            throw new Error("stop after guard");
        });
        await expect(
            registerOrResume(
                {
                    publicClient: client as never,
                    walletClient: { writeContract, chain: undefined, account: undefined } as never,
                    signer: SIGNER,
                    registry: REGISTRY,
                    projectDir: fs.mkdtempSync(path.join(os.tmpdir(), "neox-placeholder-")),
                    config: configWith(REAL_ENDPOINT),
                },
                emptyState("placeholder-fixture")
            )
        ).rejects.toThrow(/stop after guard/);
        expect(writeContract).toHaveBeenCalledTimes(1);
    });
});
