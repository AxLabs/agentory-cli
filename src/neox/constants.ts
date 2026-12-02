import { defineChain, type Address, type Hex } from "viem";

/** Neo X T4 is the default network. Neo X mainnet writes need an explicit opt-in (see assertWritesAllowed). */
export const NEOX_T4_CHAIN_KEY = "neox-t4" as const;
export const NEOX_MAINNET_CHAIN_KEY = "neox-mainnet" as const;
export const NEOX_T4_CHAIN_ID = 12227332;
export const NEOX_T4_CHAIN_ID_HEX = "0xba9304" as Hex;
export const NEOX_MAINNET_CHAIN_ID = 47763;

export const NEOX_T4_IDENTITY_REGISTRY =
    "0x8004A818BFB912233c491871b3d84c89A494BD9e" as Address;

export const NEOX_T4_RPC_URL = "https://neoxt4seed1.ngd.network";
export const NEOX_T4_EXPLORER_URL = "https://xt4scan.ngd.network";
export const NEOX_T4_FAUCET_URL = "https://neoxfaucet.ngd.network/";

/** Same address as the canonical ERC-8004 Identity Registry on other mainnets. */
export const NEOX_MAINNET_IDENTITY_REGISTRY =
    "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" as Address;
export const NEOX_MAINNET_RPC_URL = "https://mainnet-1.rpc.banelabs.org";
export const NEOX_MAINNET_EXPLORER_URL = "https://xexplorer.neo.org";
/** Official Neo N3 to Neo X GAS bridge. */
export const NEOX_BRIDGE_URL = "https://xbridge.neo.org/";

/** Must be set to exactly "yes" before any Neo X mainnet transaction is sent. */
export const NEOX_MAINNET_WRITES_ENV = "NEOX_MAINNET_WRITES";

export type NeoxChainKey = typeof NEOX_T4_CHAIN_KEY | typeof NEOX_MAINNET_CHAIN_KEY;

export interface NeoxNetwork {
    key: NeoxChainKey;
    name: string;
    chainId: number;
    rpcUrl: string;
    explorerUrl: string;
    identityRegistry: Address;
    testnet: boolean;
    /** Where to get GAS for the signer. */
    fundingUrl: string;
}

/** Path appended to the configured Agentory API origin. The origin is not inferred. */
export const MANAGED_METADATA_PATH = "/api/registration-metadata";

/** Public NeoFS REST read gateway. Not a write credential and not required configuration. */
export const DEFAULT_NEOFS_PUBLIC_READ_GATEWAY = "https://rest.fs.neo.org";

export const NEOX_T4_NATIVE_CURRENCY = {
    name: "GAS",
    symbol: "GAS",
    decimals: 18,
} as const;

/**
 * Neo X Policy requires a minimum priority fee (gas tip) of 20 gwei.
 * Always query the RPC as well; this is a floor, not a substitute for eth_maxPriorityFeePerGas.
 * @see https://xdocs.ngd.network/faq/transaction-underpriced-error
 */
export const NEOX_MIN_PRIORITY_FEE_WEI = 20n * 1_000_000_000n;

export const REGISTRATION_V1_TYPE =
    "https://eips.ethereum.org/EIPS/eip-8004#registration-v1";

/** 1x1 PNG so fixtures do not depend on a hosted image URL. */
export const DEFAULT_FIXTURE_IMAGE_URI =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

export const STATE_FILE_NAME = ".registration-state.json";
export const RESULT_FILE_NAME = "registration-result.json";

export const NEOX_NETWORKS: Readonly<Record<NeoxChainKey, NeoxNetwork>> = {
    [NEOX_T4_CHAIN_KEY]: {
        key: NEOX_T4_CHAIN_KEY,
        name: "Neo X T4",
        chainId: NEOX_T4_CHAIN_ID,
        rpcUrl: NEOX_T4_RPC_URL,
        explorerUrl: NEOX_T4_EXPLORER_URL,
        identityRegistry: NEOX_T4_IDENTITY_REGISTRY,
        testnet: true,
        fundingUrl: NEOX_T4_FAUCET_URL,
    },
    [NEOX_MAINNET_CHAIN_KEY]: {
        key: NEOX_MAINNET_CHAIN_KEY,
        name: "Neo X Mainnet",
        chainId: NEOX_MAINNET_CHAIN_ID,
        rpcUrl: NEOX_MAINNET_RPC_URL,
        explorerUrl: NEOX_MAINNET_EXPLORER_URL,
        identityRegistry: NEOX_MAINNET_IDENTITY_REGISTRY,
        testnet: false,
        fundingUrl: NEOX_BRIDGE_URL,
    },
};

export function isNeoxChain(chain: string): chain is NeoxChainKey {
    return Object.prototype.hasOwnProperty.call(NEOX_NETWORKS, chain);
}

export function neoxNetworkByKey(key: string): NeoxNetwork {
    if (!isNeoxChain(key)) {
        throw new Error(`Unknown Neo X network "${key}".`);
    }
    return NEOX_NETWORKS[key];
}

export function neoxNetworkByChainId(chainId: number): NeoxNetwork {
    const network = Object.values(NEOX_NETWORKS).find((candidate) => candidate.chainId === chainId);
    if (!network) {
        throw new Error(
            `Chain ID ${chainId} is not a supported Neo X network. Use Neo X T4 (${NEOX_T4_CHAIN_ID}) or Neo X Mainnet (${NEOX_MAINNET_CHAIN_ID}).`
        );
    }
    return network;
}

export function agentRegistryCaip(registry: string, chainId = NEOX_T4_CHAIN_ID): string {
    return `eip155:${chainId}:${registry}`;
}

export function explorerTxUrl(txHash: string, chainId = NEOX_T4_CHAIN_ID): string {
    return `${neoxNetworkByChainId(chainId).explorerUrl}/tx/${txHash}`;
}

export function explorerAddressUrl(address: string, chainId = NEOX_T4_CHAIN_ID): string {
    return `${neoxNetworkByChainId(chainId).explorerUrl}/address/${address}`;
}

export function defineNeoxChain(network: NeoxNetwork, rpcUrl = network.rpcUrl) {
    return defineChain({
        id: network.chainId,
        name: network.name,
        nativeCurrency: { ...NEOX_T4_NATIVE_CURRENCY },
        rpcUrls: {
            default: { http: [rpcUrl] },
        },
        blockExplorers: {
            default: {
                name: `${network.name} Explorer`,
                url: network.explorerUrl,
            },
        },
        testnet: network.testnet,
    });
}

export function defineNeoxT4(rpcUrl = NEOX_T4_RPC_URL) {
    return defineNeoxChain(NEOX_NETWORKS[NEOX_T4_CHAIN_KEY], rpcUrl);
}

/**
 * Guards every transaction. Neo X T4 is always allowed. Neo X mainnet spends real GAS,
 * so it also needs NEOX_MAINNET_WRITES=yes. Any other chain is refused.
 */
export function assertWritesAllowed(
    chainId: number,
    env: Record<string, string | undefined> = process.env
): void {
    const network = neoxNetworkByChainId(chainId);
    if (network.testnet) {
        return;
    }
    if (env[NEOX_MAINNET_WRITES_ENV]?.trim() !== "yes") {
        throw new Error(
            `${network.name} transactions spend real GAS. Set ${NEOX_MAINNET_WRITES_ENV}=yes to register on mainnet. Nothing was sent.`
        );
    }
}
