import { type Account, type Address, type Hex, type PublicClient, type WalletClient } from "viem";
export interface NeoxRuntimeConfig {
    rpcUrl: string;
    registry: Address;
    chainId: number;
    privateKey?: Hex;
}
export declare function normalizePrivateKey(value: string): Hex;
export declare function loadPrivateKeyFromEnv(): Hex;
/**
 * The project's configured chain decides the network. CHAIN_ID may repeat it but never switch it,
 * so an environment variable cannot move a T4 project onto mainnet or the reverse.
 */
export declare function resolveRuntimeConfig(overrides?: Partial<NeoxRuntimeConfig>, env?: Record<string, string | undefined>): NeoxRuntimeConfig;
export declare function createNeoxPublicClient(rpcUrl: string, chainId?: number): PublicClient;
export declare function createNeoxWalletClient(rpcUrl: string, account: Account, chainId?: number): WalletClient;
export declare function accountFromPrivateKey(privateKey: Hex): Account;
