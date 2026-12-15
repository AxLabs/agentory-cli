import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import dotenv from "dotenv";
import bs58 from "bs58";
import { Keypair } from "@solana/web3.js";
import { privateKeyToAccount } from "viem/accounts";
import { wizardAnswersFromConfig } from "../src/generate-from-config.js";
import { generateProject } from "../src/generator.js";
import { loadPrivateKeyFromEnv } from "../src/neox/config.js";
import { GENERATED_KEY_FILE } from "../src/wallet.js";
import type { ChainKey } from "../src/config.js";
import type { SolanaChainKey } from "../src/config-solana.js";

const posix = process.platform !== "win32";
const tempDirs: string[] = [];

function tempProjectDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agentory-key-"));
    tempDirs.push(dir);
    return path.join(dir, "project");
}

function answersFor(chain: ChainKey | SolanaChainKey, projectDir: string, agentWallet?: string) {
    return wizardAnswersFromConfig({
        projectDir,
        agentName: "Key Test Agent",
        agentDescription: "Checks generated key handling",
        chain,
        agentWallet,
    });
}

function mode(file: string): number {
    return fs.statSync(file).mode & 0o777;
}

function listFiles(dir: string): string[] {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? listFiles(full) : [full];
    });
}

afterEach(() => {
    vi.unstubAllEnvs();
    for (const dir of tempDirs.splice(0)) {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

describe("--config with an empty wallet", () => {
    it("generates an EVM key whose address matches, like the wizard", () => {
        const answers = answersFor("neox-t4", "demo");
        expect(answers.generatedPrivateKey).toMatch(/^0x[0-9a-f]{64}$/);
        expect(answers.agentWallet).toBe(privateKeyToAccount(answers.generatedPrivateKey as `0x${string}`).address);
    });

    it("generates a Solana keypair for Solana chains", () => {
        const answers = answersFor("solana-devnet", "demo");
        const keypair = Keypair.fromSecretKey(bs58.decode(answers.generatedPrivateKey!));
        expect(answers.agentWallet).toBe(keypair.publicKey.toBase58());
    });

    it("does not generate a key when a wallet is supplied", () => {
        const wallet = "0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb0";
        const answers = answersFor("neox-t4", "demo", wallet);
        expect(answers.agentWallet).toBe(wallet);
        expect(answers.generatedPrivateKey).toBeUndefined();
    });
});

describe("Neo X generated key", () => {
    it("saves the key to a 0600 gitignored file and points PRIVATE_KEY_FILE at it", async () => {
        const projectDir = tempProjectDir();
        const answers = answersFor("neox-t4", projectDir);
        const key = answers.generatedPrivateKey!;
        await generateProject(answers);

        const keyFile = path.join(projectDir, GENERATED_KEY_FILE);
        expect(fs.readFileSync(keyFile, "utf8").trim()).toBe(key);
        if (posix) {
            expect(mode(keyFile)).toBe(0o600);
            expect(mode(path.join(projectDir, ".env"))).toBe(0o600);
        }

        const gitignore = fs.readFileSync(path.join(projectDir, ".gitignore"), "utf8").split("\n");
        expect(gitignore).toContain(GENERATED_KEY_FILE);
        expect(gitignore).toContain(".env");

        const env = dotenv.parse(fs.readFileSync(path.join(projectDir, ".env")));
        expect(env.PRIVATE_KEY_FILE).toBe(GENERATED_KEY_FILE);
        expect(env.PRIVATE_KEY).toBeUndefined();
        const example = dotenv.parse(fs.readFileSync(path.join(projectDir, ".env.example")));
        expect(example.PRIVATE_KEY_FILE).toBe(GENERATED_KEY_FILE);
        expect(example.PRIVATE_KEY).toBe("");

        // The generated runtime resolves the configured file to the same key.
        vi.stubEnv("PRIVATE_KEY", "");
        vi.stubEnv("NEO_X_T4_PRIVATE_KEY", "");
        vi.stubEnv("PRIVATE_KEY_FILE", path.join(projectDir, env.PRIVATE_KEY_FILE));
        expect(loadPrivateKeyFromEnv()).toBe(key);

        // The key appears in no other generated file.
        const bare = key.slice(2);
        const leaks = listFiles(projectDir)
            .filter((file) => file !== keyFile)
            .filter((file) => fs.readFileSync(file, "utf8").includes(bare));
        expect(leaks).toEqual([]);

        const readme = fs.readFileSync(path.join(projectDir, "README.md"), "utf8");
        expect(readme).toContain(GENERATED_KEY_FILE);
        expect(readme).toContain(answers.agentWallet);
    });

    it("refuses to overwrite an existing key file", async () => {
        const projectDir = tempProjectDir();
        fs.mkdirSync(projectDir, { recursive: true });
        const keyFile = path.join(projectDir, GENERATED_KEY_FILE);
        fs.writeFileSync(keyFile, "existing-key\n");
        await expect(generateProject(answersFor("neox-t4", projectDir))).rejects.toThrow(/already exists/);
        expect(fs.readFileSync(keyFile, "utf8")).toBe("existing-key\n");
    });

    it("writes no key file or .env when a wallet is supplied", async () => {
        const projectDir = tempProjectDir();
        await generateProject(answersFor("neox-t4", projectDir, "0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb0"));
        expect(fs.existsSync(path.join(projectDir, GENERATED_KEY_FILE))).toBe(false);
        expect(fs.existsSync(path.join(projectDir, ".env"))).toBe(false);
        expect(dotenv.parse(fs.readFileSync(path.join(projectDir, ".env.example"))).PRIVATE_KEY_FILE).toBe("");
    });
});

describe.each([
    ["base-sepolia", "PRIVATE_KEY"],
    ["monad-testnet", "PRIVATE_KEY"],
    ["solana-devnet", "SOLANA_PRIVATE_KEY"],
] as const)("%s .env with a generated key", (chain, variable) => {
    it("is gitignored and written with mode 0600", async () => {
        const projectDir = tempProjectDir();
        const answers = answersFor(chain, projectDir);
        await generateProject(answers);

        const envFile = path.join(projectDir, ".env");
        expect(dotenv.parse(fs.readFileSync(envFile))[variable]).toBe(answers.generatedPrivateKey);
        if (posix) expect(mode(envFile)).toBe(0o600);
        expect(fs.readFileSync(path.join(projectDir, ".gitignore"), "utf8").split("\n")).toContain(".env");
    });
});
