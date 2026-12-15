import inquirer from "inquirer";
import fs from "fs";
import path from "path";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";
import { CHAINS, TRUST_MODELS, type ChainKey, type TrustModel, type X402Provider } from "./config.js";
import { SOLANA_CHAINS, isSolanaChain, type SolanaChainKey } from "./config-solana.js";
import { isNeoxChain } from "./neox/constants.js";
import { validateRegistrationMetadataUri } from "./neox/metadata.js";
import {
    defaultA2aAgentCardEndpoint,
    PUBLIC_HOST_PLACEHOLDER,
    parseOasfTaxonomyInput,
    validateOptionalRegistrationServiceEndpoint,
    validateRegistrationServiceEndpoint,
} from "./neox/services.js";

function getAvailableDir(baseDir: string): string {
    if (baseDir === ".") return baseDir;

    const fullPath = path.resolve(process.cwd(), baseDir);
    if (!fs.existsSync(fullPath)) return baseDir;

    // Directory exists, find available name with suffix
    let index = 1;
    let newDir = `${baseDir}-${index}`;
    while (fs.existsSync(path.resolve(process.cwd(), newDir))) {
        index++;
        newDir = `${baseDir}-${index}`;
    }
    return newDir;
}

export interface WizardAnswers {
    projectDir: string;
    agentName: string;
    agentDescription: string;
    agentImage: string;
    features: ("a2a" | "mcp" | "x402")[];
    a2aStreaming: boolean;
    chain: ChainKey | SolanaChainKey;
    trustModels: TrustModel[];
    agentWallet: string;
    generatedPrivateKey?: string;
    x402Provider?: X402Provider;
    metadataStorage?: "managed" | "uri" | "inline" | "neofs";
    /** Exact registration URI when metadataStorage is "uri". */
    metadataUri?: string;
    // OASF taxonomy (optional) - https://github.com/8004-org/oasf
    skills?: string[];
    domains?: string[];
    /** Public agent-card URL for ERC-8004 A2A service metadata (Neo X). */
    a2aEndpoint?: string;
    /** Optional public HTTP(S) MCP endpoint for ERC-8004 discovery (Neo X; stdio-only if omitted). */
    mcpEndpoint?: string;
    /** Optional OASF service/resource endpoint for ERC-8004 metadata (Neo X). */
    oasfEndpoint?: string;
}

// Re-export for convenience
export { isSolanaChain } from "./config-solana.js";

// Helper getters for cleaner access
export const hasFeature = (answers: WizardAnswers, feature: "a2a" | "mcp" | "x402") =>
    answers.features.includes(feature);

// Raw answers from inquirer (before post-processing)
interface RawAnswers {
    projectDir: string;
    agentName: string;
    agentDescription: string;
    agentImage: string;
    agentWallet: string;
    features: ("a2a" | "mcp" | "x402")[];
    a2aStreaming?: boolean; // Optional because of 'when' condition
    chain: ChainKey | SolanaChainKey;
    trustModels: TrustModel[];
    x402Provider?: X402Provider;
    metadataStorage?: "managed" | "uri" | "inline" | "neofs";
    /** Exact registration URI when metadataStorage is "uri". */
    metadataUri?: string;
    a2aEndpoint?: string;
    mcpEndpoint?: string;
    oasfSkills?: string;
    oasfDomains?: string;
    oasfEndpoint?: string;
}

function getX402Providers(chainKey?: ChainKey | SolanaChainKey): X402Provider[] {
    if (!chainKey || isSolanaChain(chainKey)) return [];
    const chainConfig = CHAINS[chainKey as ChainKey];
    return chainConfig.x402Providers ?? [];
}

/** Normal wizard storage choices. Legacy inline and direct NeoFS stay available to config and tests. */
export const METADATA_STORAGE_CHOICES = [
    { name: "Managed by Agentory (recommended)", value: "managed" as const },
    { name: "Use my own URI", value: "uri" as const },
] as const;

export const DEFAULT_METADATA_STORAGE = "managed" as const;

/** Non-Neo X EVM chains keep their existing upload path unless the user chooses a URI. */
export const EVM_METADATA_STORAGE_CHOICES = [
    { name: "Upload with Pinata", value: "inline" as const },
    { name: "Use my own URI", value: "uri" as const },
] as const;

export const DEFAULT_EVM_METADATA_STORAGE = "inline" as const;

function getDefaultX402Provider(chainKey?: ChainKey | SolanaChainKey): X402Provider | undefined {
    if (!chainKey || isSolanaChain(chainKey)) return undefined;
    const chainConfig = CHAINS[chainKey as ChainKey];
    return chainConfig.x402DefaultProvider ?? chainConfig.x402Providers?.[0];
}

/**
 * Neo X metadata leaves `image` out when it is empty, so no placeholder is offered there.
 * Other targets keep their existing example default.
 */
export function defaultAgentImage(chain?: string): string {
    return isNeoxChain(chain ?? "") ? "" : "https://example.com/agent.png";
}

export async function runWizard(): Promise<WizardAnswers> {
    console.log("\n");

    const answers = await inquirer.prompt<RawAnswers>([
        {
            type: "input",
            name: "projectDir",
            message: "Project directory (or . for current):",
            default: "my-agent",
        },
        {
            type: "input",
            name: "agentName",
            message: "Agent name:",
            default: "my agent",
        },
        {
            type: "input",
            name: "agentDescription",
            message: "Agent description:",
            default: "test agent created with Agentory",
        },
        {
            type: "list",
            name: "chain",
            message: "Web3 registration network:",
            choices: [
                new inquirer.Separator("── Mainnets ──"),
                ...Object.entries(CHAINS)
                    .filter(([_, chain]) => !chain.name.includes("Testnet"))
                    .map(([key, chain]) => {
                        const displayName = chain.name.replace(" Mainnet", "");
                        return {
                            name: chain.x402Supported ? `${displayName} (x402 supported)` : displayName,
                            value: key,
                        };
                    }),
                new inquirer.Separator("── Testnets ──"),
                ...Object.entries(CHAINS)
                    .filter(([_, chain]) => chain.name.includes("Testnet"))
                    .map(([key, chain]) => {
                        const displayName = chain.name.replace(" (Testnet)", "");
                        return {
                            name: chain.x402Supported ? `${displayName} (x402 supported)` : displayName,
                            value: key,
                        };
                    }),
            ],
        },
        {
            type: "input",
            name: "agentImage",
            message: (ans?: Partial<RawAnswers>) =>
                isNeoxChain(ans?.chain ?? "")
                    ? "Agent image URL (optional, press Enter to skip):"
                    : "Agent image URL:",
            default: (ans?: Partial<RawAnswers>) => defaultAgentImage(ans?.chain),
        },
        {
            type: "input",
            name: "agentWallet",
            message: (answers?: Partial<RawAnswers>) => {
                if (isNeoxChain(answers?.chain ?? "") || answers?.chain?.startsWith("monad-")) {
                    return "Wallet address (not recorded by this target; leave empty to generate the signing wallet):";
                }
                return "ERC-8004 agent wallet address (leave empty to generate one wallet for signing and association):";
            },
            validate: (input: string, answers?: Partial<RawAnswers>) => {
                if (input === "") return true;

                // Validate based on selected chain
                if (answers?.chain && isSolanaChain(answers.chain)) {
                    // Solana address validation (base58, 32-44 chars)
                    return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(input) || "Enter a valid Solana address or leave empty";
                }
                // EVM address validation
                return /^0x[a-fA-F0-9]{40}$/.test(input) || "Enter a valid Ethereum address or leave empty";
            },
        },
        {
            type: "list",
            name: "metadataStorage",
            message: "Registration metadata storage:",
            choices: [...METADATA_STORAGE_CHOICES],
            default: DEFAULT_METADATA_STORAGE,
            when: (ans: Partial<RawAnswers>) => isNeoxChain(ans.chain ?? ""),
        },
        {
            type: "list",
            name: "metadataStorage",
            message: "Registration metadata:",
            choices: [...EVM_METADATA_STORAGE_CHOICES],
            default: DEFAULT_EVM_METADATA_STORAGE,
            when: (ans: Partial<RawAnswers>) =>
                Boolean(ans.chain) && !isNeoxChain(ans.chain!) && !isSolanaChain(ans.chain!),
        },
        {
            type: "input",
            name: "metadataUri",
            message: "Registration metadata URI you already host:",
            when: (ans: Partial<RawAnswers>) => ans.metadataStorage === "uri",
            validate: (input: string) => {
                const result = validateRegistrationMetadataUri(input);
                return result.ok || result.message;
            },
        },
        {
            type: "checkbox",
            name: "features",
            message: "Select features to include:",
            choices: (ans: Partial<RawAnswers>) => {
                // Check if selected chain supports x402
                const selectedChain = ans.chain;
                const chainConfig = selectedChain && !isSolanaChain(selectedChain) 
                    ? CHAINS[selectedChain as ChainKey] 
                    : null;
                const x402Supported = chainConfig?.x402Supported ?? false;
                
                return [
                    { name: "A2A Server (agent-to-agent communication)", value: "a2a", checked: true },
                    { name: "MCP Server (Model Context Protocol tools)", value: "mcp", checked: false },
                    x402Supported
                        ? { name: "x402 Payments (USDC micropayments)", value: "x402", checked: false }
                        : { name: "x402 Payments", value: "x402", disabled: "Not available on selected chain" },
                ];
            },
        },
        {
            type: "list",
            name: "x402Provider",
            message: "x402 provider:",
            choices: (ans: Partial<RawAnswers>) => {
                const providers = getX402Providers(ans.chain);
                return providers.map((provider) => {
                    if (provider === "4mica") {
                        return {
                            name: "4mica (credit, Ethereum Sepolia / Polygon Amoy)",
                            value: "4mica",
                        };
                    }
                    return {
                        name: "PayAI (exact, Base / Polygon)",
                        value: "payai",
                    };
                });
            },
            when: (ans: Partial<RawAnswers>) => {
                const providers = getX402Providers(ans.chain);
                return (ans.features?.includes("x402") ?? false) && providers.length > 1;
            },
        },
        {
            type: "confirm",
            name: "a2aStreaming",
            message: "Enable A2A streaming responses? (SSE):",
            default: false,
            when: (ans: Partial<RawAnswers>) => ans.features?.includes("a2a") ?? false,
        },
        {
            type: "input",
            name: "a2aEndpoint",
            message: `Public A2A Agent Card URL for registration metadata (replace ${PUBLIC_HOST_PLACEHOLDER} later in src/agent-config.ts; register refuses until then):`,
            default: defaultA2aAgentCardEndpoint(),
            when: (ans: Partial<RawAnswers>) =>
                isNeoxChain(ans.chain ?? "") && (ans.features?.includes("a2a") ?? false),
            validate: (input: string) => {
                const result = validateRegistrationServiceEndpoint("A2A", input);
                return result.ok || result.message;
            },
        },
        {
            type: "input",
            name: "mcpEndpoint",
            message:
                "Public MCP HTTP endpoint for registration metadata (optional; leave blank for stdio-only MCP):",
            when: (ans: Partial<RawAnswers>) =>
                isNeoxChain(ans.chain ?? "") && (ans.features?.includes("mcp") ?? false),
            validate: (input: string) => {
                const result = validateOptionalRegistrationServiceEndpoint("MCP", input);
                return result.ok || result.message;
            },
        },
        {
            type: "input",
            name: "oasfSkills",
            message: "OASF skills for registration metadata (optional, comma/newline separated):",
            when: (ans: Partial<RawAnswers>) => isNeoxChain(ans.chain ?? ""),
        },
        {
            type: "input",
            name: "oasfDomains",
            message: "OASF domains for registration metadata (optional, comma/newline separated):",
            when: (ans: Partial<RawAnswers>) => isNeoxChain(ans.chain ?? ""),
        },
        {
            type: "input",
            name: "oasfEndpoint",
            message: "OASF service/resource endpoint for registration metadata (optional):",
            when: (ans: Partial<RawAnswers>) =>
                isNeoxChain(ans.chain ?? "") &&
                Boolean(ans.oasfSkills?.trim() || ans.oasfDomains?.trim()),
            validate: (input: string) => {
                const result = validateOptionalRegistrationServiceEndpoint("OASF", input);
                return result.ok || result.message;
            },
        },
        {
            type: "checkbox",
            name: "trustModels",
            message: "ERC-8004 trust declarations:",
            choices: TRUST_MODELS.map((model) => ({ name: model, value: model, checked: model === "reputation" })),
        },
    ]);

    // Check if directory exists and get available name
    let projectDir = answers.projectDir;
    const availableDir = getAvailableDir(projectDir);
    if (availableDir !== projectDir) {
        console.log(`\n📁 Directory "${projectDir}" exists, using "${availableDir}" instead`);
        projectDir = availableDir;
    }

    // Generate wallet if not provided
    let agentWallet = answers.agentWallet;
    let generatedPrivateKey: string | undefined;

    if (!agentWallet) {
        if (isSolanaChain(answers.chain)) {
            // Generate Solana keypair
            const keypair = Keypair.generate();
            generatedPrivateKey = bs58.encode(keypair.secretKey);
            agentWallet = keypair.publicKey.toBase58();
            console.log("\n🔑 Generated new Solana wallet:", agentWallet);
        } else {
            // Generate EVM wallet
            const privateKey = generatePrivateKey();
            generatedPrivateKey = privateKey;
            const account = privateKeyToAccount(privateKey);
            agentWallet = account.address;
            console.log("\n🔑 Generated new wallet:", agentWallet);
        }
    }

    let x402Provider: X402Provider | undefined = answers.x402Provider;
    if (answers.features.includes("x402")) {
        if (!x402Provider) {
            x402Provider = getDefaultX402Provider(answers.chain);
        }
    }

    let skills: string[] | undefined;
    let domains: string[] | undefined;
    if (isNeoxChain(answers.chain)) {
        try {
            const parsedSkills = parseOasfTaxonomyInput(answers.oasfSkills);
            const parsedDomains = parseOasfTaxonomyInput(answers.oasfDomains);
            skills = parsedSkills.length > 0 ? parsedSkills : undefined;
            domains = parsedDomains.length > 0 ? parsedDomains : undefined;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(message);
        }
    }

    return {
        ...answers,
        projectDir,
        agentWallet,
        generatedPrivateKey,
        x402Provider,
        metadataStorage: answers.metadataStorage ?? (isNeoxChain(answers.chain) ? DEFAULT_METADATA_STORAGE : "inline"),
        metadataUri: answers.metadataStorage === "uri" ? answers.metadataUri : undefined,
        // Default to false if A2A not selected (question was skipped)
        a2aStreaming: answers.a2aStreaming ?? false,
        a2aEndpoint: answers.a2aEndpoint,
        mcpEndpoint: answers.mcpEndpoint?.trim() || undefined,
        oasfEndpoint: answers.oasfEndpoint?.trim() || undefined,
        skills,
        domains,
    };
}
