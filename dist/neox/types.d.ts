import type { Address, Hex } from "viem";
export type RegistrationStage = "not-started" | "register-broadcast" | "minted" | "set-uri-broadcast" | "uri-set" | "verified";
/** ERC-8004 registration-v1 service declaration (A2A, MCP, OASF, or custom). */
export interface AgentService {
    name: string;
    endpoint: string;
    version?: string;
    skills?: string[];
    domains?: string[];
}
export interface AgentProjectConfig {
    name: string;
    description: string;
    /** Optional image URL. Omitted from metadata when not set. */
    image?: string;
    projectId: string;
    /**
     * ERC-8004 `active` flag written into registration metadata. Defaults to true.
     * Set false while the agent's declared services are not serving yet.
     */
    active?: boolean;
    chainId?: number;
    registry?: Address;
    rpcUrl?: string;
    metadataStorage?: MetadataStorageBackend;
    /** Exact user-supplied registration URI when `metadataStorage` is `"uri"`. */
    metadataUri?: string;
    services?: AgentService[];
}
export type MetadataStorageBackend = "managed" | "uri" | "inline" | "neofs";
export interface PublishedMetadata {
    uri: string;
    backend: MetadataStorageBackend;
    containerId?: string;
    objectId?: string;
    /** SHA-256 of the canonical registration JSON stored for this URI. */
    contentHash?: string;
}
export interface RegistrationRecord {
    agentId: number | string;
    agentRegistry: string;
}
export interface AgentRegistrationMetadata {
    type: string;
    name: string;
    description: string;
    image?: string;
    services: AgentService[];
    active: boolean;
    x402Support: false;
    supportedTrust: [];
    registrations: RegistrationRecord[];
}
export interface RegistrationState {
    chainId: number;
    registry: Address;
    projectId: string;
    stage: RegistrationStage;
    signer?: Address;
    /** Decimal string. Agent ID 0 is valid. */
    agentId?: string;
    owner?: Address;
    agentWallet?: Address;
    agentURI?: string;
    registerTxHash?: Hex;
    registerBlockNumber?: string;
    registerBlockHash?: Hex;
    setUriTxHash?: Hex;
    setUriBlockNumber?: string;
    setUriBlockHash?: Hex;
    pendingTxHash?: Hex;
    pendingKind?: "register" | "setAgentURI";
    metadata?: AgentRegistrationMetadata;
    metadataStorage?: PublishedMetadata;
    verifiedAt?: string;
}
export interface FeeQuote {
    gasPrice: bigint;
    baseFee: bigint;
    maxPriorityFeePerGas: bigint;
    maxFeePerGas: bigint;
    gasEstimate?: bigint;
    estimatedFeeWei?: bigint;
}
export interface PreflightReport {
    chainId: number;
    registry: Address;
    signer: Address;
    balanceWei: bigint;
    registryName: string;
    registryVersion: string;
    bytecodeLength: number;
    fees: FeeQuote;
    nextAction: "register" | "setAgentURI" | "already-complete";
    agentId?: string;
    estimatedFeeWei: bigint;
    /** Configured services whose endpoint still contains the scaffolded host placeholder. */
    placeholderServices?: AgentService[];
}
export interface VerificationResult {
    agentId: string;
    owner: Address;
    agentWallet: Address;
    tokenURI: string;
    /** Absent when verification checks the user-supplied URI without fetching its contents. */
    decodedMetadata?: AgentRegistrationMetadata;
    metadataMatches?: boolean;
    registrationRefMatches?: boolean;
    metadataStorage: PublishedMetadata;
    servicesMatch?: boolean;
    expectedServices: AgentService[];
}
export interface SecretFreeRegistrationResult {
    chainId: number;
    registry: Address;
    agentId: string;
    owner: Address;
    agentWallet: Address;
    finalURI: string;
    agentURI: string;
    metadataStorage: PublishedMetadata;
    decodedMetadata?: AgentRegistrationMetadata;
    transactionHashes: {
        register?: Hex;
        setAgentURI?: Hex;
    };
    receipts: {
        register?: {
            blockNumber: string;
            blockHash: Hex;
        };
        setAgentURI?: {
            blockNumber: string;
            blockHash: Hex;
        };
    };
    verification: VerificationResult;
    explorer: {
        registerTx?: string;
        setAgentURITx?: string;
        registry?: string;
    };
}
