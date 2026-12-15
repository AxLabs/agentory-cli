import { MANAGED_METADATA_PATH } from "../constants.js";
import type { FetchLike } from "./types.js";
import {
    type ManagedMetadataRequestProtection,
    type ManagedUploadProtectionContext,
    ManagedMetadataError,
    resolveAgentoryApiBaseUrl,
} from "./managed.js";

export const MANAGED_UPLOAD_AUTHORIZATION_SCHEME = "AgentoryUpload";
export const MANAGED_UPLOAD_AUTHORIZATION_VERSION = "v1";
export const MANAGED_UPLOAD_MESSAGE_TITLE = "Agentory managed registration metadata upload";
export const MANAGED_UPLOAD_MESSAGE_VERSION = "1";
/** Longest challenge lifetime the CLI will sign. Agentory issues five-minute challenges. */
export const MANAGED_UPLOAD_CHALLENGE_MAX_LIFETIME_MS = 15 * 60 * 1000;
/** Tolerated clock skew between this machine and Agentory. */
export const MANAGED_UPLOAD_CHALLENGE_CLOCK_SKEW_MS = 2 * 60 * 1000;

const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const EVM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;

export function formatManagedUploadAuthorizationHeader(args: {
    challengeId: string;
    signature: string;
}): string {
    return `${MANAGED_UPLOAD_AUTHORIZATION_SCHEME} ${MANAGED_UPLOAD_AUTHORIZATION_VERSION} challenge="${args.challengeId}" signature="${args.signature}"`;
}

interface ChallengeResponse {
    challengeId: string;
    message: string;
    expiresAt: string;
}

function malformedChallenge(): ManagedMetadataError {
    return new ManagedMetadataError({
        code: "challenge_malformed",
        message:
            "Agentory returned a managed upload challenge that does not match this registration. Nothing was signed. Check AGENTORY_API_BASE_URL.",
        failureClass: "security",
        retryable: false,
    });
}

function sameAddress(actual: string, expected: string): boolean {
    return EVM_ADDRESS.test(actual) && EVM_ADDRESS.test(expected) && actual.toLowerCase() === expected.toLowerCase();
}

function parseIsoTimestamp(value: string): number | undefined {
    if (!ISO_TIMESTAMP.test(value)) return undefined;
    const time = Date.parse(value);
    return Number.isFinite(time) ? time : undefined;
}

/**
 * Verify that a challenge message is exactly the Agentory upload statement for this
 * registration before the registration key signs it. Throws `challenge_malformed` otherwise.
 */
export function assertManagedUploadChallengeMessage(args: {
    message: string;
    challengeId: string;
    expiresAt?: unknown;
    signerAddress: string;
    chainId: string;
    agentRegistry: string;
    agentId: string;
    contentHash: string;
    now?: number;
}): void {
    const lines = args.message.split("\n");
    const labels = ["Version", "Challenge", "Signer", "Chain", "Registry", "Agent", "Content", "Issued", "Expires"];
    if (lines.length !== labels.length + 1 || lines[0] !== MANAGED_UPLOAD_MESSAGE_TITLE) {
        throw malformedChallenge();
    }
    const fields: Record<string, string> = {};
    for (const [index, label] of labels.entries()) {
        const prefix = `${label}: `;
        const line = lines[index + 1];
        if (!line.startsWith(prefix)) throw malformedChallenge();
        fields[label] = line.slice(prefix.length);
    }

    const issued = parseIsoTimestamp(fields.Issued);
    const expires = parseIsoTimestamp(fields.Expires);
    const now = args.now ?? Date.now();
    if (
        fields.Version !== MANAGED_UPLOAD_MESSAGE_VERSION ||
        fields.Challenge !== args.challengeId ||
        !sameAddress(fields.Signer, args.signerAddress) ||
        fields.Chain !== args.chainId ||
        !sameAddress(fields.Registry, args.agentRegistry) ||
        fields.Agent !== args.agentId ||
        fields.Content !== `sha256:${args.contentHash}` ||
        issued === undefined ||
        expires === undefined ||
        (args.expiresAt !== undefined && args.expiresAt !== fields.Expires) ||
        expires <= now ||
        expires <= issued ||
        expires - issued > MANAGED_UPLOAD_CHALLENGE_MAX_LIFETIME_MS ||
        issued > now + MANAGED_UPLOAD_CHALLENGE_CLOCK_SKEW_MS ||
        expires > now + MANAGED_UPLOAD_CHALLENGE_MAX_LIFETIME_MS + MANAGED_UPLOAD_CHALLENGE_CLOCK_SKEW_MS
    ) {
        throw malformedChallenge();
    }
}

export function managedUploadAuthDisabled(): boolean {
    const raw =
        process.env.MANAGED_UPLOAD_AUTH_DISABLED ?? process.env.AGENTORY_MANAGED_UPLOAD_AUTH_DISABLED;
    return raw === "true" || raw === "1";
}

export function createWalletManagedMetadataProtection(args: {
    apiBaseUrl?: string;
    fetchImpl?: FetchLike;
    signerAddress: string;
    signMessage(message: string): Promise<string>;
}): ManagedMetadataRequestProtection {
    const apiBaseUrl = resolveAgentoryApiBaseUrl(args.apiBaseUrl);
    const fetchImpl = args.fetchImpl ?? fetch;
    return {
        async apply(headers, context: ManagedUploadProtectionContext) {
            const challengeUrl = `${apiBaseUrl}${MANAGED_METADATA_PATH}/challenge`;
            const challengeBody = {
                signerAddress: args.signerAddress,
                chainId: String(context.chainId),
                agentRegistry: context.registry,
                agentId: context.agentId.toString(10),
                contentHash: context.contentHash,
            };
            let response: Response;
            try {
                response = await fetchImpl(challengeUrl, {
                    method: "POST",
                    headers: {
                        accept: "application/json",
                        "content-type": "application/json",
                    },
                    body: JSON.stringify(challengeBody),
                });
            } catch (error) {
                const detail = error instanceof Error ? error.message : "network request failed";
                throw new ManagedMetadataError({
                    code: "storage_unavailable",
                    message: `Agentory managed upload challenge could not be reached (${detail}).`,
                    failureClass: "transport",
                    retryable: true,
                });
            }
            if (!response.ok) {
                throw new ManagedMetadataError({
                    code: "challenge_rejected",
                    message: `Agentory refused the managed upload challenge (HTTP ${response.status}).`,
                    failureClass: "security",
                    retryable: false,
                });
            }
            let challenge: ChallengeResponse;
            try {
                challenge = (await response.json()) as ChallengeResponse;
            } catch {
                throw new ManagedMetadataError({
                    code: "challenge_malformed",
                    message: "Agentory returned a malformed managed upload challenge response.",
                    failureClass: "security",
                    retryable: false,
                });
            }
            if (
                typeof challenge.challengeId !== "string" ||
                !challenge.challengeId.trim() ||
                typeof challenge.message !== "string" ||
                !challenge.message.trim()
            ) {
                throw new ManagedMetadataError({
                    code: "challenge_malformed",
                    message: "Agentory returned a malformed managed upload challenge response.",
                    failureClass: "security",
                    retryable: false,
                });
            }
            assertManagedUploadChallengeMessage({
                message: challenge.message,
                challengeId: challenge.challengeId,
                expiresAt: challenge.expiresAt,
                ...challengeBody,
            });
            let signature: string;
            try {
                signature = await args.signMessage(challenge.message);
            } catch {
                throw new ManagedMetadataError({
                    code: "signing_failed",
                    message: "Could not sign the managed upload challenge with the connected wallet.",
                    failureClass: "security",
                    retryable: false,
                });
            }
            headers.set(
                "authorization",
                formatManagedUploadAuthorizationHeader({
                    challengeId: challenge.challengeId,
                    signature,
                })
            );
        },
    };
}
