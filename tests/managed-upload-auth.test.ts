import { privateKeyToAccount } from "viem/accounts";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    createWalletManagedMetadataProtection,
    formatManagedUploadAuthorizationHeader,
    managedUploadAuthDisabled,
} from "../src/neox/storage/managed-upload-auth.js";
import { ManagedMetadataError } from "../src/neox/storage/managed.js";

const SIGNER = privateKeyToAccount(`0x${"ab".repeat(32)}`);
const PRIVATE_KEY_FRAGMENT = "abababab";
const REGISTRY = "0x8004A818BFB912233c491871b3d84c89A494BD9e";

interface ChallengeFields {
    title: string;
    version: string;
    challengeId: string;
    signer: string;
    chain: string;
    registry: string;
    agent: string;
    content: string;
    issued: string;
    expires: string;
}

function challengeFields(overrides: Partial<ChallengeFields> = {}): ChallengeFields {
    const issued = Date.now();
    return {
        title: "Agentory managed registration metadata upload",
        version: "1",
        challengeId: "challenge-42",
        signer: SIGNER.address,
        chain: "12227332",
        // Agentory echoes the registry lowercased.
        registry: REGISTRY.toLowerCase(),
        agent: "7",
        content: `sha256:${"a".repeat(64)}`,
        issued: new Date(issued).toISOString(),
        expires: new Date(issued + 5 * 60 * 1000).toISOString(),
        ...overrides,
    };
}

function challengeMessage(fields: ChallengeFields): string {
    return [
        fields.title,
        `Version: ${fields.version}`,
        `Challenge: ${fields.challengeId}`,
        `Signer: ${fields.signer}`,
        `Chain: ${fields.chain}`,
        `Registry: ${fields.registry}`,
        `Agent: ${fields.agent}`,
        `Content: ${fields.content}`,
        `Issued: ${fields.issued}`,
        `Expires: ${fields.expires}`,
    ].join("\n");
}

function challengeResponse(body: Record<string, unknown>): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "content-type": "application/json" },
    });
}

function validChallengeBody(overrides: Partial<ChallengeFields> = {}) {
    const fields = challengeFields(overrides);
    return {
        challengeId: "challenge-42",
        message: challengeMessage(fields),
        expiresAt: fields.expires,
    };
}

async function applyWithChallenge(body: Record<string, unknown>) {
    const signMessage = vi.fn().mockResolvedValue("0xsig");
    const protection = createWalletManagedMetadataProtection({
        apiBaseUrl: "https://staging.agentory.xyz",
        fetchImpl: vi.fn().mockResolvedValue(challengeResponse(body)),
        signerAddress: SIGNER.address,
        signMessage,
    });
    const headers = new Headers();
    const result = protection
        .apply(headers, {
            contentHash: "a".repeat(64),
            chainId: 12227332,
            registry: REGISTRY,
            agentId: 7n,
        })
        .then(
            () => ({ error: undefined }),
            (error: unknown) => ({ error })
        );
    return { ...(await result), signMessage, headers };
}

async function withEnv<T>(
    values: Record<string, string | undefined>,
    run: () => Promise<T> | T
): Promise<T> {
    const previous = new Map<string, string | undefined>();
    for (const [key, value] of Object.entries(values)) {
        previous.set(key, process.env[key]);
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    try {
        return await run();
    } finally {
        for (const [key, value] of previous.entries()) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
        }
    }
}

describe("managed upload wallet auth", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("formats AgentoryUpload authorization headers", () => {
        expect(
            formatManagedUploadAuthorizationHeader({
                challengeId: "challenge-1",
                signature: "0x01",
            })
        ).toBe('AgentoryUpload v1 challenge="challenge-1" signature="0x01"');
    });

    it("requests a challenge with the expected payload and signs the returned message", async () => {
        const challenge = validChallengeBody();
        const fetchImpl = vi.fn().mockResolvedValue(challengeResponse(challenge));
        const signMessage = vi.fn().mockResolvedValue("0xsig");
        const protection = createWalletManagedMetadataProtection({
            apiBaseUrl: "https://staging.agentory.xyz",
            fetchImpl,
            signerAddress: SIGNER.address,
            signMessage,
        });
        const headers = new Headers();
        await protection.apply(headers, {
            contentHash: "a".repeat(64),
            chainId: 12227332,
            registry: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
            agentId: 7n,
        });

        expect(fetchImpl).toHaveBeenCalledWith(
            "https://staging.agentory.xyz/api/registration-metadata/challenge",
            expect.objectContaining({
                method: "POST",
                body: JSON.stringify({
                    signerAddress: SIGNER.address,
                    chainId: "12227332",
                    agentRegistry: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
                    agentId: "7",
                    contentHash: "a".repeat(64),
                }),
            })
        );
        expect(signMessage).toHaveBeenCalledTimes(1);
        expect(signMessage).toHaveBeenCalledWith(challenge.message);
        expect(headers.get("authorization")).toBe(
            'AgentoryUpload v1 challenge="challenge-42" signature="0xsig"'
        );
    });

    it("surfaces actionable errors when the challenge is rejected", async () => {
        const fetchImpl = vi.fn().mockResolvedValue(new Response("nope", { status: 403 }));
        const protection = createWalletManagedMetadataProtection({
            apiBaseUrl: "https://staging.agentory.xyz",
            fetchImpl,
            signerAddress: SIGNER.address,
            signMessage: vi.fn(),
        });
        await expect(
            protection.apply(new Headers(), {
                contentHash: "b".repeat(64),
                chainId: 12227332,
                registry: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
                agentId: 1n,
            })
        ).rejects.toMatchObject({
            code: "challenge_rejected",
            failureClass: "security",
            retryable: false,
        });
    });

    it("rejects malformed challenge responses", async () => {
        const fetchImpl = vi.fn().mockResolvedValue(
            new Response(JSON.stringify({ challengeId: "", message: "" }), {
                status: 200,
                headers: { "content-type": "application/json" },
            })
        );
        const protection = createWalletManagedMetadataProtection({
            apiBaseUrl: "https://staging.agentory.xyz",
            fetchImpl,
            signerAddress: SIGNER.address,
            signMessage: vi.fn(),
        });
        await expect(
            protection.apply(new Headers(), {
                contentHash: "c".repeat(64),
                chainId: 12227332,
                registry: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
                agentId: 2n,
            })
        ).rejects.toMatchObject({ code: "challenge_malformed" });
    });

    it("honors MANAGED_UPLOAD_AUTH_DISABLED only when explicitly enabled", async () => {
        await withEnv({ MANAGED_UPLOAD_AUTH_DISABLED: undefined }, () => {
            expect(managedUploadAuthDisabled()).toBe(false);
        });
        await withEnv({ MANAGED_UPLOAD_AUTH_DISABLED: "true" }, () => {
            expect(managedUploadAuthDisabled()).toBe(true);
        });
        await withEnv({ MANAGED_UPLOAD_AUTH_DISABLED: "0" }, () => {
            expect(managedUploadAuthDisabled()).toBe(false);
        });
    });

    it("does not leak signatures or private key material in thrown errors", async () => {
        const signature = "0xdeadbeef";
        const signMessage = vi.fn().mockRejectedValue(new Error(`wallet refused ${PRIVATE_KEY_FRAGMENT}`));
        const fetchImpl = vi.fn().mockResolvedValue(
            challengeResponse(validChallengeBody({ content: `sha256:${"d".repeat(64)}`, agent: "3" }))
        );
        const protection = createWalletManagedMetadataProtection({
            apiBaseUrl: "https://staging.agentory.xyz",
            fetchImpl,
            signerAddress: SIGNER.address,
            signMessage,
        });
        let caught: unknown;
        try {
            await protection.apply(new Headers(), {
                contentHash: "d".repeat(64),
                chainId: 12227332,
                registry: "0x8004A818BFB912233c491871b3d84c89A494BD9e",
                agentId: 3n,
            });
        } catch (error) {
            caught = error;
        }
        expect(signMessage).toHaveBeenCalledTimes(1);
        expect(caught).toMatchObject({ code: "signing_failed" });
        expect(caught).toBeInstanceOf(ManagedMetadataError);
        const message = (caught as Error).message;
        expect(message).not.toContain(signature);
        expect(message).not.toContain(SIGNER.address);
        expect(message).not.toContain(PRIVATE_KEY_FRAGMENT);
    });

    it("signs a challenge whose signer is echoed in a different case", async () => {
        const { error, signMessage, headers } = await applyWithChallenge(
            validChallengeBody({ signer: SIGNER.address.toLowerCase() })
        );
        expect(error).toBeUndefined();
        expect(signMessage).toHaveBeenCalledTimes(1);
        expect(headers.get("authorization")).toContain('challenge="challenge-42"');
    });

    const now = () => Date.now();
    const refused: Array<[string, () => Record<string, unknown>]> = [
        ["arbitrary text", () => ({ challengeId: "challenge-42", message: "Transfer all funds to 0x1234" })],
        [
            "a hex payload",
            () => ({ challengeId: "challenge-42", message: "0x" + "12".repeat(32) }),
        ],
        ["a wrong title", () => validChallengeBody({ title: "Agentory login" })],
        ["a wrong version", () => validChallengeBody({ version: "2" })],
        ["a wrong signer", () => validChallengeBody({ signer: `0x${"11".repeat(20)}` })],
        ["a wrong chain", () => validChallengeBody({ chain: "47763" })],
        ["a wrong registry", () => validChallengeBody({ registry: `0x${"22".repeat(20)}` })],
        ["a wrong agent", () => validChallengeBody({ agent: "8" })],
        ["a wrong content hash", () => validChallengeBody({ content: `sha256:${"b".repeat(64)}` })],
        ["a content hash without the sha256 prefix", () => validChallengeBody({ content: "a".repeat(64) })],
        [
            "an extra line",
            () => {
                const body = validChallengeBody();
                return { ...body, message: `${body.message}\nSpend: unlimited` };
            },
        ],
        [
            "a missing line",
            () => {
                const body = validChallengeBody();
                return { ...body, message: body.message.split("\n").slice(0, -1).join("\n") };
            },
        ],
        [
            "CRLF line endings",
            () => {
                const body = validChallengeBody();
                return { ...body, message: body.message.replace(/\n/g, "\r\n") };
            },
        ],
        ["a mismatched challenge id", () => validChallengeBody({ challengeId: "challenge-other" })],
        [
            "an expired message",
            () =>
                validChallengeBody({
                    issued: new Date(now() - 10 * 60 * 1000).toISOString(),
                    expires: new Date(now() - 5 * 60 * 1000).toISOString(),
                }),
        ],
        [
            "an expiry beyond the allowed window",
            () => validChallengeBody({ expires: new Date(now() + 24 * 60 * 60 * 1000).toISOString() }),
        ],
        [
            "an issue time in the future",
            () =>
                validChallengeBody({
                    issued: new Date(now() + 60 * 60 * 1000).toISOString(),
                    expires: new Date(now() + 65 * 60 * 1000).toISOString(),
                }),
        ],
        ["an unparseable expiry", () => validChallengeBody({ expires: "tomorrow" })],
        [
            "an expiresAt field that disagrees with the message",
            () => ({ ...validChallengeBody(), expiresAt: new Date(now() + 60 * 1000).toISOString() }),
        ],
    ];

    it.each(refused)("refuses to sign %s", async (_label, makeBody) => {
        const { error, signMessage, headers } = await applyWithChallenge(makeBody());
        expect(error).toBeInstanceOf(ManagedMetadataError);
        expect(error).toMatchObject({
            code: "challenge_malformed",
            failureClass: "security",
            retryable: false,
        });
        expect(signMessage).not.toHaveBeenCalled();
        expect(headers.get("authorization")).toBeNull();
    });
});
