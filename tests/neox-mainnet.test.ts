import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Address } from "viem";
import { CHAINS } from "../src/config.js";
import { resolveRuntimeConfig } from "../src/neox/config.js";
import {
    assertWritesAllowed,
    explorerTxUrl,
    isNeoxChain,
    NEOX_MAINNET_CHAIN_ID,
    NEOX_MAINNET_IDENTITY_REGISTRY,
    NEOX_MAINNET_RPC_URL,
    NEOX_T4_CHAIN_ID,
    NEOX_T4_IDENTITY_REGISTRY,
    NEOX_T4_RPC_URL,
    neoxNetworkByChainId,
} from "../src/neox/constants.js";
import { buildRegistrationMetadata, registrationRefMatches } from "../src/neox/metadata.js";
import { assertChainId, runPreflight } from "../src/neox/preflight.js";
import { registerOrResume } from "../src/neox/register.js";
import { emptyState, loadState, saveState } from "../src/neox/state.js";
import type { AgentProjectConfig } from "../src/neox/types.js";
import {
    generateNeoxAgentConfig,
    generateNeoxEnvExample,
    generateNeoxReadme,
} from "../src/templates/neox.js";
import type { WizardAnswers } from "../src/wizard.js";

const OWNER = "0x1111111111111111111111111111111111111111" as Address;

const CONFIG: AgentProjectConfig = {
    name: "Mainnet Fixture",
    description: "Fixture",
    image: "data:image/png;base64,aaa",
    projectId: "mainnet-fixture",
    chainId: NEOX_MAINNET_CHAIN_ID,
    registry: NEOX_MAINNET_IDENTITY_REGISTRY,
    metadataStorage: "inline",
};

function answers(overrides: Partial<WizardAnswers> = {}): WizardAnswers {
    return {
        projectDir: "mainnet-agent",
        agentName: "Mainnet Agent",
        agentDescription: "Registers on Neo X Mainnet.",
        agentImage: "https://example.com/agent.png",
        features: [],
        a2aStreaming: false,
        chain: "neox-mainnet",
        trustModels: [],
        agentWallet: "",
        metadataStorage: "managed",
        ...overrides,
    };
}

function mainnetClient(chainId = NEOX_MAINNET_CHAIN_ID) {
    return {
        getChainId: vi.fn().mockResolvedValue(chainId),
        getBytecode: vi.fn().mockResolvedValue("0x6001"),
        readContract: vi.fn().mockImplementation(({ functionName }: { functionName: string }) =>
            functionName === "name" ? "Identity Registry" : "2.0.0"
        ),
        getBalance: vi.fn().mockResolvedValue(10n ** 18n),
        getGasPrice: vi.fn().mockResolvedValue(20_000_000_000n),
        estimateMaxPriorityFeePerGas: vi.fn().mockResolvedValue(20_000_000_000n),
        getBlock: vi.fn().mockResolvedValue({ baseFeePerGas: 1n }),
        simulateContract: vi.fn().mockResolvedValue({}),
        estimateContractGas: vi.fn().mockResolvedValue(100_000n),
    };
}

afterEach(() => {
    vi.unstubAllEnvs();
});

describe("Neo X networks", () => {
    it("knows T4 and mainnet and nothing else", () => {
        expect(isNeoxChain("neox-t4")).toBe(true);
        expect(isNeoxChain("neox-mainnet")).toBe(true);
        expect(isNeoxChain("base-mainnet")).toBe(false);
        const mainnet = neoxNetworkByChainId(47763);
        expect(mainnet.identityRegistry).toBe("0x8004A169FB4a3325136EB29fA0ceB6D2e539a432");
        expect(mainnet.rpcUrl).toBe("https://mainnet-1.rpc.banelabs.org");
        expect(mainnet.testnet).toBe(false);
        expect(() => neoxNetworkByChainId(1)).toThrow(/not a supported Neo X network/);
        expect(CHAINS["neox-mainnet"].chainId).toBe(47763);
        expect(CHAINS["neox-mainnet"].x402Supported).toBe(false);
    });

    it("links transactions to the explorer of their own chain", () => {
        expect(explorerTxUrl("0xabc", NEOX_MAINNET_CHAIN_ID)).toBe("https://xexplorer.neo.org/tx/0xabc");
        expect(explorerTxUrl("0xabc")).toBe("https://xt4scan.ngd.network/tx/0xabc");
    });
});

describe("mainnet write guard", () => {
    it("always allows T4 writes", () => {
        expect(() => assertWritesAllowed(NEOX_T4_CHAIN_ID, {})).not.toThrow();
    });

    it("refuses mainnet writes unless NEOX_MAINNET_WRITES is exactly yes", () => {
        expect(() => assertWritesAllowed(NEOX_MAINNET_CHAIN_ID, {})).toThrow(/NEOX_MAINNET_WRITES=yes/);
        expect(() => assertWritesAllowed(NEOX_MAINNET_CHAIN_ID, { NEOX_MAINNET_WRITES: "true" })).toThrow(
            /real GAS/
        );
        expect(() => assertWritesAllowed(NEOX_MAINNET_CHAIN_ID, { NEOX_MAINNET_WRITES: "yes" })).not.toThrow();
    });

    it("refuses writes on any other chain", () => {
        expect(() => assertWritesAllowed(1, { NEOX_MAINNET_WRITES: "yes" })).toThrow(/not a supported Neo X network/);
    });

    it("refuses to mint on mainnet without the opt-in and sends nothing", async () => {
        const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "neox-mainnet-guard-"));
        const writeContract = vi.fn();
        const client = mainnetClient();
        await expect(
            registerOrResume(
                {
                    publicClient: client as never,
                    walletClient: { writeContract, chain: undefined, account: undefined } as never,
                    signer: OWNER,
                    registry: NEOX_MAINNET_IDENTITY_REGISTRY,
                    projectDir,
                    config: CONFIG,
                },
                emptyState(CONFIG.projectId, NEOX_MAINNET_IDENTITY_REGISTRY, NEOX_MAINNET_CHAIN_ID)
            )
        ).rejects.toThrow(/Nothing was sent/);
        expect(writeContract).not.toHaveBeenCalled();
        // Refused before preflight, upload or any RPC call.
        expect(client.getChainId).not.toHaveBeenCalled();
    });

    it("mints on mainnet once the opt-in is set", async () => {
        vi.stubEnv("NEOX_MAINNET_WRITES", "yes");
        const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "neox-mainnet-optin-"));
        const writeContract = vi.fn().mockRejectedValue(new Error("stop after the call"));
        await expect(
            registerOrResume(
                {
                    publicClient: mainnetClient() as never,
                    walletClient: { writeContract, chain: undefined, account: undefined } as never,
                    signer: OWNER,
                    registry: NEOX_MAINNET_IDENTITY_REGISTRY,
                    projectDir,
                    config: CONFIG,
                },
                emptyState(CONFIG.projectId, NEOX_MAINNET_IDENTITY_REGISTRY, NEOX_MAINNET_CHAIN_ID)
            )
        ).rejects.toThrow(/stop after the call/);
        expect(writeContract).toHaveBeenCalledWith(
            expect.objectContaining({ address: NEOX_MAINNET_IDENTITY_REGISTRY, functionName: "register" })
        );
    });
});

describe("mainnet runtime configuration", () => {
    it("uses the mainnet RPC and registry for a mainnet project", () => {
        expect(resolveRuntimeConfig({ chainId: NEOX_MAINNET_CHAIN_ID }, {})).toEqual({
            chainId: NEOX_MAINNET_CHAIN_ID,
            rpcUrl: NEOX_MAINNET_RPC_URL,
            registry: NEOX_MAINNET_IDENTITY_REGISTRY,
        });
    });

    it("keeps T4 as the default", () => {
        expect(resolveRuntimeConfig({}, {})).toEqual({
            chainId: NEOX_T4_CHAIN_ID,
            rpcUrl: NEOX_T4_RPC_URL,
            registry: NEOX_T4_IDENTITY_REGISTRY,
        });
    });

    it("does not let CHAIN_ID switch a project's network", () => {
        expect(() =>
            resolveRuntimeConfig({ chainId: NEOX_T4_CHAIN_ID }, { CHAIN_ID: String(NEOX_MAINNET_CHAIN_ID) })
        ).toThrow(/does not match this project's chain/);
        expect(() =>
            resolveRuntimeConfig({ chainId: NEOX_MAINNET_CHAIN_ID }, { CHAIN_ID: String(NEOX_MAINNET_CHAIN_ID) })
        ).not.toThrow();
    });

    it("ignores the T4-only RPC variable on mainnet", () => {
        const runtime = resolveRuntimeConfig(
            { chainId: NEOX_MAINNET_CHAIN_ID },
            { NEO_X_T4_RPC_URL: "https://t4.example" }
        );
        expect(runtime.rpcUrl).toBe(NEOX_MAINNET_RPC_URL);
    });
});

describe("mainnet preflight and state", () => {
    it("checks eth_chainId against the project's network", async () => {
        expect(() => assertChainId(NEOX_MAINNET_CHAIN_ID, NEOX_MAINNET_CHAIN_ID)).not.toThrow();
        await expect(
            runPreflight({
                client: mainnetClient(NEOX_T4_CHAIN_ID) as never,
                registry: NEOX_MAINNET_IDENTITY_REGISTRY,
                signer: OWNER,
                state: emptyState(CONFIG.projectId, NEOX_MAINNET_IDENTITY_REGISTRY, NEOX_MAINNET_CHAIN_ID),
            })
        ).rejects.toThrow(/expected Neo X Mainnet 47763/);
    });

    it("runs read-only preflight on mainnet without the opt-in", async () => {
        const report = await runPreflight({
            client: mainnetClient() as never,
            registry: NEOX_MAINNET_IDENTITY_REGISTRY,
            signer: OWNER,
            state: emptyState(CONFIG.projectId, NEOX_MAINNET_IDENTITY_REGISTRY, NEOX_MAINNET_CHAIN_ID),
        });
        expect(report.chainId).toBe(NEOX_MAINNET_CHAIN_ID);
        expect(report.nextAction).toBe("register");
    });

    it("refuses to resume T4 state in a mainnet project", () => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), "neox-mainnet-state-"));
        saveState(dir, emptyState(CONFIG.projectId, NEOX_MAINNET_IDENTITY_REGISTRY));
        expect(() =>
            loadState(dir, CONFIG.projectId, NEOX_MAINNET_IDENTITY_REGISTRY, NEOX_MAINNET_CHAIN_ID)
        ).toThrow(/does not match Neo X Mainnet 47763/);
    });

    it("references the mainnet registry in registration metadata", () => {
        const metadata = buildRegistrationMetadata(CONFIG, 7n, NEOX_MAINNET_IDENTITY_REGISTRY, NEOX_MAINNET_CHAIN_ID);
        expect(metadata.registrations[0].agentRegistry).toBe(
            "eip155:47763:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"
        );
        expect(registrationRefMatches(metadata, 7n, NEOX_MAINNET_IDENTITY_REGISTRY, NEOX_MAINNET_CHAIN_ID)).toBe(true);
        expect(registrationRefMatches(metadata, 7n, NEOX_MAINNET_IDENTITY_REGISTRY)).toBe(false);
    });
});

describe("generated mainnet project", () => {
    it("pins the project to mainnet", () => {
        const config = generateNeoxAgentConfig(answers());
        expect(config).toContain("chainId: 47763");
        expect(config).toContain("registry: NEOX_MAINNET_IDENTITY_REGISTRY");
        expect(config).toContain('import { NEOX_MAINNET_IDENTITY_REGISTRY } from "./neox/constants.js";');

        const t4 = generateNeoxAgentConfig(answers({ chain: "neox-t4" }));
        expect(t4).toContain("chainId: 12227332");
        expect(t4).toContain("registry: NEOX_T4_IDENTITY_REGISTRY");
    });

    it("adds the mainnet opt-in to .env.example only for mainnet", () => {
        const env = generateNeoxEnvExample(answers(), CHAINS["neox-mainnet"]);
        expect(env).toContain("NEOX_MAINNET_WRITES=\n");
        expect(env).toContain(`IDENTITY_REGISTRY=${NEOX_MAINNET_IDENTITY_REGISTRY}`);
        expect(env).toContain(`RPC_URL=${NEOX_MAINNET_RPC_URL}`);
        expect(env).toContain("CHAIN_ID=47763");
        expect(env).toMatch(/AGENTORY_API_BASE_URL=\n/);

        const t4 = generateNeoxEnvExample(answers({ chain: "neox-t4" }), CHAINS["neox-t4"]);
        expect(t4).not.toContain("NEOX_MAINNET_WRITES");
        expect(t4).toContain(`IDENTITY_REGISTRY=${NEOX_T4_IDENTITY_REGISTRY}`);
    });

    it("documents real GAS, the bridge, the opt-in and production Agentory", () => {
        const readme = generateNeoxReadme(answers(), CHAINS["neox-mainnet"]);
        expect(readme).toContain("**Mainnet spends real GAS.**");
        expect(readme).toContain("https://xbridge.neo.org/");
        expect(readme).toContain("NEOX_MAINNET_WRITES=yes npm run register");
        expect(readme).toContain("AGENTORY_API_BASE_URL=https://agentory.xyz");
        expect(readme).toContain("[Agentory](https://agentory.xyz)");
        expect(readme).toContain("https://xexplorer.neo.org");
        expect(readme).not.toContain("xt4scan");
        expect(readme).not.toContain("faucet");
        expect(readme).not.toContain("staging.agentory.xyz");
    });
});
