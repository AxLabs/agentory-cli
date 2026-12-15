import type { FetchLike } from "./types.js";
import { type ManagedMetadataRequestProtection } from "./managed.js";
export declare const MANAGED_UPLOAD_AUTHORIZATION_SCHEME = "AgentoryUpload";
export declare const MANAGED_UPLOAD_AUTHORIZATION_VERSION = "v1";
export declare const MANAGED_UPLOAD_MESSAGE_TITLE = "Agentory managed registration metadata upload";
export declare const MANAGED_UPLOAD_MESSAGE_VERSION = "1";
/** Longest challenge lifetime the CLI will sign. Agentory issues five-minute challenges. */
export declare const MANAGED_UPLOAD_CHALLENGE_MAX_LIFETIME_MS: number;
/** Tolerated clock skew between this machine and Agentory. */
export declare const MANAGED_UPLOAD_CHALLENGE_CLOCK_SKEW_MS: number;
export declare function formatManagedUploadAuthorizationHeader(args: {
    challengeId: string;
    signature: string;
}): string;
/**
 * Verify that a challenge message is exactly the Agentory upload statement for this
 * registration before the registration key signs it. Throws `challenge_malformed` otherwise.
 */
export declare function assertManagedUploadChallengeMessage(args: {
    message: string;
    challengeId: string;
    expiresAt?: unknown;
    signerAddress: string;
    chainId: string;
    agentRegistry: string;
    agentId: string;
    contentHash: string;
    now?: number;
}): void;
export declare function managedUploadAuthDisabled(): boolean;
export declare function createWalletManagedMetadataProtection(args: {
    apiBaseUrl?: string;
    fetchImpl?: FetchLike;
    signerAddress: string;
    signMessage(message: string): Promise<string>;
}): ManagedMetadataRequestProtection;
