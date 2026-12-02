import { type Address, type Hex } from "viem";
/** Neo X T4 is the default network. Neo X mainnet writes need an explicit opt-in (see assertWritesAllowed). */
export declare const NEOX_T4_CHAIN_KEY: "neox-t4";
export declare const NEOX_MAINNET_CHAIN_KEY: "neox-mainnet";
export declare const NEOX_T4_CHAIN_ID = 12227332;
export declare const NEOX_T4_CHAIN_ID_HEX: Hex;
export declare const NEOX_MAINNET_CHAIN_ID = 47763;
export declare const NEOX_T4_IDENTITY_REGISTRY: Address;
export declare const NEOX_T4_RPC_URL = "https://neoxt4seed1.ngd.network";
export declare const NEOX_T4_EXPLORER_URL = "https://xt4scan.ngd.network";
export declare const NEOX_T4_FAUCET_URL = "https://neoxfaucet.ngd.network/";
/** Same address as the canonical ERC-8004 Identity Registry on other mainnets. */
export declare const NEOX_MAINNET_IDENTITY_REGISTRY: Address;
export declare const NEOX_MAINNET_RPC_URL = "https://mainnet-1.rpc.banelabs.org";
export declare const NEOX_MAINNET_EXPLORER_URL = "https://xexplorer.neo.org";
/** Official Neo N3 to Neo X GAS bridge. */
export declare const NEOX_BRIDGE_URL = "https://xbridge.neo.org/";
/** Must be set to exactly "yes" before any Neo X mainnet transaction is sent. */
export declare const NEOX_MAINNET_WRITES_ENV = "NEOX_MAINNET_WRITES";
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
export declare const MANAGED_METADATA_PATH = "/api/registration-metadata";
/** Public NeoFS REST read gateway. Not a write credential and not required configuration. */
export declare const DEFAULT_NEOFS_PUBLIC_READ_GATEWAY = "https://rest.fs.neo.org";
export declare const NEOX_T4_NATIVE_CURRENCY: {
    readonly name: "GAS";
    readonly symbol: "GAS";
    readonly decimals: 18;
};
/**
 * Neo X Policy requires a minimum priority fee (gas tip) of 20 gwei.
 * Always query the RPC as well; this is a floor, not a substitute for eth_maxPriorityFeePerGas.
 * @see https://xdocs.ngd.network/faq/transaction-underpriced-error
 */
export declare const NEOX_MIN_PRIORITY_FEE_WEI: bigint;
export declare const REGISTRATION_V1_TYPE = "https://eips.ethereum.org/EIPS/eip-8004#registration-v1";
/** 1x1 PNG so fixtures do not depend on a hosted image URL. */
export declare const DEFAULT_FIXTURE_IMAGE_URI = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
export declare const STATE_FILE_NAME = ".registration-state.json";
export declare const RESULT_FILE_NAME = "registration-result.json";
export declare const NEOX_NETWORKS: Readonly<Record<NeoxChainKey, NeoxNetwork>>;
export declare function isNeoxChain(chain: string): chain is NeoxChainKey;
export declare function neoxNetworkByKey(key: string): NeoxNetwork;
export declare function neoxNetworkByChainId(chainId: number): NeoxNetwork;
export declare function agentRegistryCaip(registry: string, chainId?: number): string;
export declare function explorerTxUrl(txHash: string, chainId?: number): string;
export declare function explorerAddressUrl(address: string, chainId?: number): string;
export declare function defineNeoxChain(network: NeoxNetwork, rpcUrl?: string): {
    blockExplorers: {
        readonly default: {
            readonly name: `${string} Explorer`;
            readonly url: string;
        };
    };
    blockTime?: number | undefined | undefined;
    contracts?: {
        [x: string]: import("viem").ChainContract | {
            [sourceId: number]: import("viem").ChainContract | undefined;
        } | undefined;
        ensRegistry?: import("viem").ChainContract | undefined;
        ensUniversalResolver?: import("viem").ChainContract | undefined;
        multicall3?: import("viem").ChainContract | undefined;
        erc6492Verifier?: import("viem").ChainContract | undefined;
    } | undefined;
    ensTlds?: readonly string[] | undefined;
    id: number;
    name: string;
    nativeCurrency: {
        readonly name: "GAS";
        readonly symbol: "GAS";
        readonly decimals: 18;
    };
    experimental_preconfirmationTime?: number | undefined | undefined;
    rpcUrls: {
        readonly default: {
            readonly http: readonly [string];
        };
    };
    sourceId?: number | undefined | undefined;
    testnet: boolean;
    custom?: Record<string, unknown> | undefined;
    extendSchema?: Record<string, unknown> | undefined;
    fees?: import("viem").ChainFees<undefined> | undefined;
    formatters?: undefined;
    prepareTransactionRequest?: ((args: import("viem").PrepareTransactionRequestParameters, options: {
        phase: "beforeFillTransaction" | "beforeFillParameters" | "afterFillParameters";
    }) => Promise<import("viem").PrepareTransactionRequestParameters>) | [fn: ((args: import("viem").PrepareTransactionRequestParameters, options: {
        phase: "beforeFillTransaction" | "beforeFillParameters" | "afterFillParameters";
    }) => Promise<import("viem").PrepareTransactionRequestParameters>) | undefined, options: {
        runAt: readonly ("beforeFillTransaction" | "beforeFillParameters" | "afterFillParameters")[];
    }] | undefined;
    serializers?: import("viem").ChainSerializers<undefined, import("viem").TransactionSerializable> | undefined;
    verifyHash?: ((client: import("viem").Client, parameters: import("viem").VerifyHashActionParameters) => Promise<import("viem").VerifyHashActionReturnType>) | undefined;
};
export declare function defineNeoxT4(rpcUrl?: string): {
    blockExplorers: {
        readonly default: {
            readonly name: `${string} Explorer`;
            readonly url: string;
        };
    };
    blockTime?: number | undefined | undefined;
    contracts?: {
        [x: string]: import("viem").ChainContract | {
            [sourceId: number]: import("viem").ChainContract | undefined;
        } | undefined;
        ensRegistry?: import("viem").ChainContract | undefined;
        ensUniversalResolver?: import("viem").ChainContract | undefined;
        multicall3?: import("viem").ChainContract | undefined;
        erc6492Verifier?: import("viem").ChainContract | undefined;
    } | undefined;
    ensTlds?: readonly string[] | undefined;
    id: number;
    name: string;
    nativeCurrency: {
        readonly name: "GAS";
        readonly symbol: "GAS";
        readonly decimals: 18;
    };
    experimental_preconfirmationTime?: number | undefined | undefined;
    rpcUrls: {
        readonly default: {
            readonly http: readonly [string];
        };
    };
    sourceId?: number | undefined | undefined;
    testnet: boolean;
    custom?: Record<string, unknown> | undefined;
    extendSchema?: Record<string, unknown> | undefined;
    fees?: import("viem").ChainFees<undefined> | undefined;
    formatters?: undefined;
    prepareTransactionRequest?: ((args: import("viem").PrepareTransactionRequestParameters, options: {
        phase: "beforeFillTransaction" | "beforeFillParameters" | "afterFillParameters";
    }) => Promise<import("viem").PrepareTransactionRequestParameters>) | [fn: ((args: import("viem").PrepareTransactionRequestParameters, options: {
        phase: "beforeFillTransaction" | "beforeFillParameters" | "afterFillParameters";
    }) => Promise<import("viem").PrepareTransactionRequestParameters>) | undefined, options: {
        runAt: readonly ("beforeFillTransaction" | "beforeFillParameters" | "afterFillParameters")[];
    }] | undefined;
    serializers?: import("viem").ChainSerializers<undefined, import("viem").TransactionSerializable> | undefined;
    verifyHash?: ((client: import("viem").Client, parameters: import("viem").VerifyHashActionParameters) => Promise<import("viem").VerifyHashActionReturnType>) | undefined;
};
/**
 * Guards every transaction. Neo X T4 is always allowed. Neo X mainnet spends real GAS,
 * so it also needs NEOX_MAINNET_WRITES=yes. Any other chain is refused.
 */
export declare function assertWritesAllowed(chainId: number, env?: Record<string, string | undefined>): void;
