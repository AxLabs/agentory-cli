import {
    createPublicClient,
    createWalletClient,
    http,
    type Account,
    type Address,
    type Hex,
    type PublicClient,
    type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import fs from "node:fs";
import {
    defineNeoxChain,
    NEOX_T4_CHAIN_ID,
    neoxNetworkByChainId,
} from "./constants.js";

export interface NeoxRuntimeConfig {
    rpcUrl: string;
    registry: Address;
    chainId: number;
    privateKey?: Hex;
}

export function normalizePrivateKey(value: string): Hex {
    const trimmed = value.trim();
    const hex = trimmed.startsWith("0x") ? trimmed : `0x${trimmed}`;
    if (!/^0x[0-9a-fA-F]{64}$/.test(hex)) {
        throw new Error("Private key must be 32 bytes of hex");
    }
    return hex as Hex;
}

export function loadPrivateKeyFromEnv(): Hex {
    const inline = process.env.PRIVATE_KEY || process.env.NEO_X_T4_PRIVATE_KEY;
    if (inline) {
        return normalizePrivateKey(inline);
    }
    const keyFile = process.env.PRIVATE_KEY_FILE;
    if (keyFile) {
        if (!fs.existsSync(keyFile)) {
            throw new Error(`PRIVATE_KEY_FILE not found: ${keyFile}`);
        }
        return normalizePrivateKey(fs.readFileSync(keyFile, "utf8"));
    }
    throw new Error(
        "No signing key configured. Set PRIVATE_KEY, NEO_X_T4_PRIVATE_KEY, or PRIVATE_KEY_FILE."
    );
}

/**
 * The project's configured chain decides the network. CHAIN_ID may repeat it but never switch it,
 * so an environment variable cannot move a T4 project onto mainnet or the reverse.
 */
export function resolveRuntimeConfig(
    overrides: Partial<NeoxRuntimeConfig> = {},
    env: Record<string, string | undefined> = process.env
): NeoxRuntimeConfig {
    const envChainId = env.CHAIN_ID?.trim() ? Number(env.CHAIN_ID) : undefined;
    if (overrides.chainId !== undefined && envChainId !== undefined && envChainId !== overrides.chainId) {
        throw new Error(
            `CHAIN_ID ${env.CHAIN_ID} does not match this project's chain ${overrides.chainId}. Remove CHAIN_ID or generate a project for that network.`
        );
    }
    const chainId = overrides.chainId ?? envChainId ?? NEOX_T4_CHAIN_ID;
    const network = neoxNetworkByChainId(chainId);
    const rpcUrl =
        overrides.rpcUrl ||
        env.RPC_URL ||
        (network.testnet ? env.NEO_X_T4_RPC_URL : undefined) ||
        network.rpcUrl;
    const registry = (overrides.registry || env.IDENTITY_REGISTRY || network.identityRegistry) as Address;
    return { rpcUrl, registry, chainId };
}

export function createNeoxPublicClient(rpcUrl: string, chainId = NEOX_T4_CHAIN_ID): PublicClient {
    const chain = defineNeoxChain(neoxNetworkByChainId(chainId), rpcUrl);
    return createPublicClient({
        chain,
        transport: http(rpcUrl),
    });
}

export function createNeoxWalletClient(
    rpcUrl: string,
    account: Account,
    chainId = NEOX_T4_CHAIN_ID
): WalletClient {
    const chain = defineNeoxChain(neoxNetworkByChainId(chainId), rpcUrl);
    return createWalletClient({
        account,
        chain,
        transport: http(rpcUrl),
    });
}

export function accountFromPrivateKey(privateKey: Hex): Account {
    return privateKeyToAccount(privateKey);
}
